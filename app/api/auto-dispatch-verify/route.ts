import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { parseDataUrlImage } from '@/lib/autoDispatch';

interface FreeAmbulanceInput {
  ambulanceId: string;
  unitNumber: string;
  driverName: string;
  gps: { lat: number; lng: number };
  distanceKm: number;
}

interface AutoDispatchVerifyBody {
  incidentId?: unknown;
  driverName?: unknown;
  snapshotBase64?: unknown;
  triageBrief?: unknown;
  emergencyGps?: { lat?: unknown; lng?: unknown };
  medicalProfile?: {
    name?: unknown;
    bloodType?: unknown;
    allergies?: unknown;
    conditions?: unknown;
    emergencyContact?: unknown;
  };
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
      {
        error:
          'GEMINI_API_KEY is not configured. Check your API key in Settings > Secrets.',
      },
      { status: 503 }
    );
  }

  let body: AutoDispatchVerifyBody;
  try {
    body = (await req.json()) as AutoDispatchVerifyBody;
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

  const sanitizedUnits: FreeAmbulanceInput[] = [];
  if (Array.isArray(body.freeAmbulances)) {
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
  }

  const parsedImage = parseDataUrlImage(
    typeof body.snapshotBase64 === 'string' ? body.snapshotBase64 : ''
  );

  const driverName =
    typeof body.driverName === 'string' && body.driverName.trim().length > 0
      ? body.driverName.trim().slice(0, 100)
      : 'Unknown Patient';

  const triageBrief =
    typeof body.triageBrief === 'string'
      ? body.triageBrief.trim().slice(0, 800)
      : '';

  const medicalProfile = {
    name:
      typeof body.medicalProfile?.name === 'string'
        ? body.medicalProfile.name.slice(0, 100)
        : driverName,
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

  const emergencyGps = {
    lat: Number(body.emergencyGps.lat),
    lng: Number(body.emergencyGps.lng),
  };

  const promptText = [
    'You are the PulseShield ER 1990 Suwa Seriya autonomous failsafe triage AI.',
    'An incoming CRITICAL emergency SOS has remained unattended by a human dispatcher for 120 seconds.',
    parsedImage
      ? 'Carefully inspect the attached emergency snapshot image of the person/scene along with the triage telemetry.'
      : 'No camera snapshot image was attached; evaluate the emergency triage telemetry conservatively.',
    'Safety-first dispatch policy:',
    '- Return verifiedEmergency=true and recommendedAction="AUTO_DISPATCH" if the image shows ANY sign of injury, crash, unconscious/slumped/distressed person, hazard, darkness/blur/obstruction where safety cannot be ruled out, OR if no image was provided for a CRITICAL SOS.',
    '- Only return verifiedEmergency=false and recommendedAction="HOLD_FOR_REVIEW" (severity="FALSE_ALARM") if the image unmistakably shows a completely calm, healthy, clearly safe non-emergency setting (e.g. accidental test press in a normal office/room with zero distress).',
    sanitizedUnits.length > 0
      ? 'If recommending AUTO_DISPATCH, also pick the fastest/nearest ambulanceId from freeAmbulances and give a concise estimatedEta (e.g. "6 min", max 40 chars).'
      : 'No FREE ambulances are online right now; set recommendedAmbulanceId to "" and estimatedEta to "" so the console queues this verified emergency for the first ambulance that comes online.',
    '',
    'Incident Data:',
    JSON.stringify({
      driverName,
      emergencyGps,
      medicalProfile,
      triageBrief,
      hasSnapshotImage: Boolean(parsedImage),
      freeAmbulances: sanitizedUnits,
    }),
  ].join('\n');

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const contents = parsedImage
      ? {
          parts: [
            {
              inlineData: {
                mimeType: parsedImage.mimeType,
                data: parsedImage.data,
              },
            },
            { text: promptText },
          ],
        }
      : promptText;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            verifiedEmergency: { type: Type.BOOLEAN },
            severity: {
              type: Type.STRING,
              description:
                'One of CRITICAL, HIGH, MODERATE, or FALSE_ALARM.',
            },
            confidence: {
              type: Type.INTEGER,
              description: 'Confidence score from 0 to 100.',
            },
            visualFindings: {
              type: Type.STRING,
              description:
                'Concise 1-sentence observation of what is visible in the person snapshot image (or triage summary if no image).',
            },
            recommendedAction: {
              type: Type.STRING,
              description: 'Either AUTO_DISPATCH or HOLD_FOR_REVIEW.',
            },
            recommendedAmbulanceId: {
              type: Type.STRING,
              description:
                'Selected ambulanceId from freeAmbulances, or empty string if none online.',
            },
            estimatedEta: {
              type: Type.STRING,
              description: 'Concise ETA like "6 min" or empty string.',
            },
            reason: {
              type: Type.STRING,
              description: 'Short rationale under 20 words.',
            },
          },
          required: [
            'verifiedEmergency',
            'severity',
            'confidence',
            'visualFindings',
            'recommendedAction',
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
        { error: 'Empty response from Gemini AI vision verification.' },
        { status: 502 }
      );
    }

    const parsed = JSON.parse(rawText) as {
      verifiedEmergency?: boolean;
      severity?: string;
      confidence?: number;
      visualFindings?: string;
      recommendedAction?: string;
      recommendedAmbulanceId?: string;
      estimatedEta?: string;
      reason?: string;
    };

    const verifiedEmergency = parsed.verifiedEmergency !== false;
    const rawAction = String(parsed.recommendedAction ?? '').toUpperCase();
    const recommendedAction: 'AUTO_DISPATCH' | 'HOLD_FOR_REVIEW' =
      !verifiedEmergency || rawAction === 'HOLD_FOR_REVIEW'
        ? 'HOLD_FOR_REVIEW'
        : 'AUTO_DISPATCH';

    const matchedUnit =
      sanitizedUnits.length > 0 && parsed.recommendedAmbulanceId
        ? sanitizedUnits.find(
            (u) => u.ambulanceId === parsed.recommendedAmbulanceId
          ) || sanitizedUnits[0]
        : sanitizedUnits[0] ?? null;

    const estimatedEta =
      matchedUnit &&
      typeof parsed.estimatedEta === 'string' &&
      parsed.estimatedEta.trim().length > 0
        ? parsed.estimatedEta.trim().slice(0, 40)
        : matchedUnit
          ? `${Math.max(3, Math.round(matchedUnit.distanceKm * 2.5))} min`
          : '';

    const severityUpper = String(parsed.severity ?? 'CRITICAL').toUpperCase();
    const severity =
      severityUpper === 'FALSE_ALARM' ||
      severityUpper === 'MODERATE' ||
      severityUpper === 'HIGH' ||
      severityUpper === 'CRITICAL'
        ? severityUpper
        : verifiedEmergency
          ? 'CRITICAL'
          : 'FALSE_ALARM';

    return NextResponse.json({
      verifiedEmergency,
      severity,
      confidence:
        typeof parsed.confidence === 'number' &&
        Number.isFinite(parsed.confidence)
          ? Math.max(0, Math.min(100, Math.round(parsed.confidence)))
          : 85,
      visualFindings:
        typeof parsed.visualFindings === 'string' &&
        parsed.visualFindings.trim().length > 0
          ? parsed.visualFindings.trim().slice(0, 260)
          : parsedImage
            ? 'Snapshot image analyzed by Gemini AI.'
            : 'Critical emergency telemetry verified (no camera snapshot attached).',
      recommendedAction,
      recommendedAmbulanceId: matchedUnit ? matchedUnit.ambulanceId : '',
      estimatedEta,
      reason:
        typeof parsed.reason === 'string' && parsed.reason.trim().length > 0
          ? parsed.reason.trim().slice(0, 160)
          : verifiedEmergency
            ? 'Unattended critical emergency verified for immediate ambulance dispatch.'
            : 'Snapshot appears safe; holding for human confirmation.',
      imageAnalyzed: Boolean(parsedImage),
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Gemini image verification failed';
    const status = message.includes('403') || message.includes('PERMISSION_DENIED')
      ? 403
      : message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
        ? 429
        : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
