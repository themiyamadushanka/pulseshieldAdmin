import type { AmbulanceDoc, EmergencyIncident } from './types';
import {
  estimateFallbackEta,
  rankFreeAmbulancesByDistance,
  type RankedAmbulance,
} from './fleetUtils';

export const AUTO_DISPATCH_COUNTDOWN_SEC = 120;

export type AutoDispatchPhase =
  | 'COUNTING_DOWN'
  | 'HUMAN_HANDLING'
  | 'VERIFYING_IMAGE'
  | 'WAITING_FOR_AMBULANCE'
  | 'DISPATCHING'
  | 'AUTO_DISPATCHED'
  | 'HOLD_FOR_REVIEW'
  | 'ERROR';

export interface GeminiImageVerificationResult {
  verifiedEmergency: boolean;
  severity: 'CRITICAL' | 'HIGH' | 'MODERATE' | 'FALSE_ALARM';
  confidence: number;
  visualFindings: string;
  recommendedAction: 'AUTO_DISPATCH' | 'HOLD_FOR_REVIEW';
  recommendedAmbulanceId: string | null;
  estimatedEta: string | null;
  reason: string;
  imageAnalyzed: boolean;
  checkedAtMs: number;
}

export interface AutoDispatchIncidentState {
  phase: AutoDispatchPhase;
  countdownStartMs: number;
  verification: GeminiImageVerificationResult | null;
  dispatchedUnitNumber: string | null;
  dispatchedEta: string | null;
  errorMessage: string | null;
}

export interface ParsedDataUrlImage {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  data: string;
}

const DATA_URL_IMAGE_RE =
  /^data:(image\/(?:jpeg|jpg|png|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/i;

/**
 * Safely parses a base64 image data URL into the MIME type and raw base64 payload
 * expected by Gemini multimodal inlineData parts.
 */
export function parseDataUrlImage(
  raw: string | null | undefined
): ParsedDataUrlImage | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 400_000) return null;

  const match = DATA_URL_IMAGE_RE.exec(trimmed);
  if (!match) return null;

  const rawMime = match[1].toLowerCase();
  const mimeType: ParsedDataUrlImage['mimeType'] =
    rawMime === 'image/jpg'
      ? 'image/jpeg'
      : (rawMime as ParsedDataUrlImage['mimeType']);
  const data = match[2].replace(/\s+/g, '');
  if (data.length < 16) return null;

  return { mimeType, data };
}

/**
 * Determines the countdown anchor timestamp when the console first sees a CRITICAL incident.
 * - Freshly arrived emergencies (< durationSec old) count down from their true arrival timestamp.
 * - Pre-existing emergencies already older than durationSec when the console opens start a fresh
 *   countdown from detectedAtMs so operators get the full 120s window to intervene manually.
 */
export function getInitialCountdownStartMs(
  incidentTimestampMs: number,
  detectedAtMs: number,
  durationSec = AUTO_DISPATCH_COUNTDOWN_SEC
): number {
  const safeDetected = Number.isFinite(detectedAtMs) && detectedAtMs > 0 ? detectedAtMs : Date.now();
  if (!Number.isFinite(incidentTimestampMs) || incidentTimestampMs <= 0) {
    return safeDetected;
  }
  const ageMs = safeDetected - incidentTimestampMs;
  const windowMs = durationSec * 1000;
  if (ageMs >= 0 && ageMs < windowMs) {
    return incidentTimestampMs;
  }
  return safeDetected;
}

/**
 * Computes remaining seconds (durationSec -> 0) for the unattended auto-dispatch countdown.
 */
export function computeAutoDispatchRemainingSec(
  countdownStartMs: number,
  nowMs: number,
  durationSec = AUTO_DISPATCH_COUNTDOWN_SEC
): number {
  if (!Number.isFinite(nowMs) || nowMs <= 0) {
    return durationSec;
  }
  if (!Number.isFinite(countdownStartMs) || countdownStartMs <= 0) {
    return durationSec;
  }
  const elapsedSec = Math.max(0, Math.floor((nowMs - countdownStartMs) / 1000));
  return Math.max(0, durationSec - elapsedSec);
}

/**
 * Formats remaining countdown seconds as MM:SS (e.g. 120 -> "02:00", 5 -> "00:05").
 */
export function formatCountdownMmSs(remainingSec: number): string {
  const clamped = Math.max(0, Math.floor(Number.isFinite(remainingSec) ? remainingSec : 0));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface AutoDispatchTargetSelection {
  ambulance: AmbulanceDoc;
  distanceKm: number;
  estimatedEta: string;
}

/**
 * Picks the best FREE ambulance for auto-dispatch, skipping any unit currently
 * locked by an in-flight dispatch to prevent double-allocating the same crew.
 */
export function selectAutoDispatchTarget(
  incident: EmergencyIncident,
  ambulances: AmbulanceDoc[],
  inFlightAmbulanceIds?: ReadonlySet<string>,
  preferredAmbulanceId?: string | null,
  preferredEta?: string | null
): AutoDispatchTargetSelection | null {
  const eligible = ambulances.filter(
    (unit) =>
      unit.status === 'FREE' &&
      (!inFlightAmbulanceIds || !inFlightAmbulanceIds.has(unit.ambulanceId))
  );

  const ranked: RankedAmbulance[] = rankFreeAmbulancesByDistance(
    incident.lat,
    incident.lng,
    eligible
  );
  if (ranked.length === 0) {
    return null;
  }

  const preferred = preferredAmbulanceId
    ? ranked.find((r) => r.ambulance.ambulanceId === preferredAmbulanceId)
    : undefined;
  const chosen = preferred ?? ranked[0];

  const cleanPreferredEta =
    preferred && typeof preferredEta === 'string' && preferredEta.trim().length > 0
      ? preferredEta.trim().slice(0, 40)
      : null;

  return {
    ambulance: chosen.ambulance,
    distanceKm: chosen.distanceKm,
    estimatedEta: cleanPreferredEta ?? estimateFallbackEta(chosen.distanceKm),
  };
}

/**
 * When ambulances come online (status === 'FREE'), finds the oldest CRITICAL incident
 * currently in WAITING_FOR_AMBULANCE state and pairs it with the nearest available unit.
 */
export function pickNextWaitingIncidentForAmbulance(
  incidents: ReadonlyArray<EmergencyIncident>,
  states: Readonly<Record<string, AutoDispatchIncidentState>>,
  ambulances: AmbulanceDoc[],
  inFlightIncidentIds?: ReadonlySet<string>,
  inFlightAmbulanceIds?: ReadonlySet<string>
): { incident: EmergencyIncident; target: AutoDispatchTargetSelection } | null {
  const waitingIncidents = incidents
    .filter((inc) => {
      if (inc.status !== 'CRITICAL') return false;
      if (inFlightIncidentIds?.has(inc.id)) return false;
      return states[inc.id]?.phase === 'WAITING_FOR_AMBULANCE';
    })
    .sort((a, b) => (a.timestampMs || 0) - (b.timestampMs || 0));

  for (const incident of waitingIncidents) {
    const verification = states[incident.id]?.verification;
    const target = selectAutoDispatchTarget(
      incident,
      ambulances,
      inFlightAmbulanceIds,
      verification?.recommendedAmbulanceId,
      verification?.estimatedEta
    );
    if (target) {
      return { incident, target };
    }
  }

  return null;
}

/**
 * Calls the server-side Gemini multimodal verification endpoint (/api/auto-dispatch-verify)
 * to inspect the person's emergency snapshot image and confirm auto-dispatch eligibility.
 */
export async function verifyIncidentImageWithGemini(
  incident: EmergencyIncident,
  ambulances: AmbulanceDoc[],
  externalSignal?: AbortSignal
): Promise<GeminiImageVerificationResult> {
  const ranked = rankFreeAmbulancesByDistance(
    incident.lat,
    incident.lng,
    ambulances
  );

  const controller = new AbortController();
  const timeoutId =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 25_000)
      : setTimeout(() => controller.abort(), 25_000);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      throw new Error('Verification aborted.');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch('/api/auto-dispatch-verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        incidentId: incident.id,
        driverName: incident.driverName,
        snapshotBase64: incident.snapshotBase64,
        triageBrief: incident.triageBrief,
        emergencyGps: { lat: incident.lat, lng: incident.lng },
        medicalProfile: {
          name: incident.driverName,
          bloodType: incident.bloodType,
          allergies: incident.allergies,
          conditions: incident.conditions,
          emergencyContact: incident.emergencyContact,
        },
        freeAmbulances: ranked.map((r) => ({
          ambulanceId: r.ambulance.ambulanceId,
          unitNumber: r.ambulance.unitNumber,
          driverName: r.ambulance.driverName,
          gps: r.ambulance.gps,
          distanceKm: r.distanceKm,
        })),
      }),
    });

    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg =
        typeof data.error === 'string' && data.error.trim().length > 0
          ? data.error.trim()
          : `Gemini verification failed (HTTP ${res.status})`;
      throw new Error(msg);
    }

    const severityRaw = String(data.severity ?? 'CRITICAL').toUpperCase();
    const severity: GeminiImageVerificationResult['severity'] =
      severityRaw === 'FALSE_ALARM' ||
      severityRaw === 'MODERATE' ||
      severityRaw === 'HIGH' ||
      severityRaw === 'CRITICAL'
        ? severityRaw
        : 'CRITICAL';

    const recommendedAction: GeminiImageVerificationResult['recommendedAction'] =
      data.recommendedAction === 'HOLD_FOR_REVIEW'
        ? 'HOLD_FOR_REVIEW'
        : 'AUTO_DISPATCH';

    const confidenceNum = Number(data.confidence);
    const confidence = Number.isFinite(confidenceNum)
      ? Math.max(0, Math.min(100, Math.round(confidenceNum)))
      : 85;

    return {
      verifiedEmergency: data.verifiedEmergency !== false,
      severity,
      confidence,
      visualFindings:
        typeof data.visualFindings === 'string' &&
        data.visualFindings.trim().length > 0
          ? data.visualFindings.trim().slice(0, 260)
          : 'Emergency triage confirmed by Gemini AI.',
      recommendedAction,
      recommendedAmbulanceId:
        typeof data.recommendedAmbulanceId === 'string' &&
        data.recommendedAmbulanceId.trim().length > 0
          ? data.recommendedAmbulanceId.trim()
          : null,
      estimatedEta:
        typeof data.estimatedEta === 'string' &&
        data.estimatedEta.trim().length > 0
          ? data.estimatedEta.trim().slice(0, 40)
          : null,
      reason:
        typeof data.reason === 'string' && data.reason.trim().length > 0
          ? data.reason.trim().slice(0, 160)
          : 'Unattended critical SOS verified for autonomous dispatch.',
      imageAnalyzed: data.imageAnalyzed === true,
      checkedAtMs: Date.now(),
    };
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
