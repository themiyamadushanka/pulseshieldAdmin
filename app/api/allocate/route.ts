import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';

interface FreeAmbulanceInput {
  ambulanceId: string;
  unitNumber: string;
  driverName: string;
  gps: { lat: number; lng: number };
  distanceKm: number;
}

interface AllocateRequestBody {
  emergencyGps?: { lat?: unknown; lng?: unknown };
  medicalProfile?: {
    name?: unknown;
    bloodType?: unknown;
    allergies?: unknown;
    conditions?: unknown;
    emergencyContact?: unknown;
  };
  triageBrief?: unknown;
  freeAmbulances?: unknown;
}

function isValidCoord(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

export async function POST(req: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length === 0) {
    return NextResponse.json(
      { error: 'GEMINI_API_KEY is not configured on the server.' },
      { status: 503 }
    );
  }

  let body: AllocateRequestBody;
  try {
    body = (await req.json()) as AllocateRequestBody;
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  if (
    !body.emergencyGps ||
    !isValidCoord(body.emergencyGps.lat, body.emergencyGps.lng)
  ) {
    return NextResponse.json(
      { error: 'Valid emergencyGps { lat, lng } is required.' },
      { status: 400 }
    );
  }

  if (!Array.isArray(body.freeAmbulances) || body.freeAmbulances.length === 0) {
    return NextResponse.json(
      { error: 'At least one FREE ambulance is required.' },
      { status: 400 }
    );
  }

  const sanitizedUnits: FreeAmbulanceInput[] = [];
  for (const item of body.freeAmbulances.slice(0, 25)) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const gps = raw.gps as Record<string, unknown> | undefined;
    if (
      typeof raw.ambulanceId !== 'string' ||
      typeof raw.unitNumber !== 'string' ||
      !gps ||
      !isValidCoord(gps.lat, gps.lng)
    ) {
      continue;
    }
    const distanceKm = Number(raw.distanceKm);
    sanitizedUnits.push({
      ambulanceId: raw.ambulanceId.slice(0, 128),
      unitNumber: raw.unitNumber.slice(0, 48),
      driverName:
        typeof raw.driverName === 'string'
          ? raw.driverName.slice(0, 100)
          : '1990 Driver',
      gps: { lat: Number(gps.lat), lng: Number(gps.lng) },
      distanceKm:
        Number.isFinite(distanceKm) && distanceKm >= 0
          ? Math.round(distanceKm * 10) / 10
          : 0,
    });
  }

  if (sanitizedUnits.length === 0) {
    return NextResponse.json(
      { error: 'No valid FREE ambulance entries provided.' },
      { status: 400 }
    );
  }

  const emergencyGps = {
    lat: Number(body.emergencyGps.lat),
    lng: Number(body.emergencyGps.lng),
  };

  const medicalProfile = {
    name:
      typeof body.medicalProfile?.name === 'string'
        ? body.medicalProfile.name.slice(0, 100)
        : 'Unknown',
    bloodType:
      typeof body.medicalProfile?.bloodType === 'string'
        ? body.medicalProfile.bloodType.slice(0, 10)
        : 'Unknown',
    allergies:
      typeof body.medicalProfile?.allergies === 'string'
        ? body.medicalProfile.allergies.slice(0, 200)
        : 'None',
    conditions:
      typeof body.medicalProfile?.conditions === 'string'
        ? body.medicalProfile.conditions.slice(0, 200)
        : 'None',
  };

  const triageBrief =
    typeof body.triageBrief === 'string' ? body.triageBrief.slice(0, 400) : '';

  const prompt = [
    'You are a 1990 Suwa Seriya emergency dispatcher. Given the critical patient GPS and the list of FREE ambulances with distances, return strict JSON: { "recommendedAmbulanceId": string, "unitNumber": string, "estimatedEta": string (e.g. "6 min", max 40 chars), "reason": string (max 10 words) }. Pick the fastest/nearest unit.',
    '',
    'Input Data:',
    JSON.stringify({
      patientGps: emergencyGps,
      medicalProfile,
      triageBrief,
      freeAmbulances: sanitizedUnits,
    }),
  ].join('\n');

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            recommendedAmbulanceId: { type: Type.STRING },
            unitNumber: { type: Type.STRING },
            estimatedEta: { type: Type.STRING },
            reason: { type: Type.STRING },
          },
          required: [
            'recommendedAmbulanceId',
            'unitNumber',
            'estimatedEta',
            'reason',
          ],
        },
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });

    const rawText = response.text?.trim();
    if (!rawText) {
      return NextResponse.json(
        { error: 'Empty response from Gemini.' },
        { status: 502 }
      );
    }

    const parsed = JSON.parse(rawText) as {
      recommendedAmbulanceId?: string;
      unitNumber?: string;
      estimatedEta?: string;
      reason?: string;
    };

    const matched =
      sanitizedUnits.find(
        (u) => u.ambulanceId === parsed.recommendedAmbulanceId
      ) ||
      sanitizedUnits.find(
        (u) =>
          u.unitNumber.toLowerCase() ===
          String(parsed.unitNumber ?? '').trim().toLowerCase()
      );

    if (!matched) {
      return NextResponse.json(
        { error: 'Gemini returned an ambulance not in the FREE fleet list.' },
        { status: 502 }
      );
    }

    const estimatedEta =
      typeof parsed.estimatedEta === 'string' &&
      parsed.estimatedEta.trim().length > 0
        ? parsed.estimatedEta.trim().slice(0, 40)
        : `${Math.max(3, Math.round(matched.distanceKm * 2.5))} min`;

    const reason =
      typeof parsed.reason === 'string' && parsed.reason.trim().length > 0
        ? parsed.reason.trim().slice(0, 96)
        : 'Nearest available 1990 unit for rapid response';

    return NextResponse.json({
      recommendedAmbulanceId: matched.ambulanceId,
      unitNumber: matched.unitNumber,
      estimatedEta,
      reason,
      distanceKm: matched.distanceKm,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Gemini dispatch request failed';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
