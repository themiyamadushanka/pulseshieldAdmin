import type {
  AllocationRecommendation,
  AmbulanceDoc,
  EmergencyIncident,
} from './types';
import {
  estimateFallbackEta,
  rankFreeAmbulancesByDistance,
} from './fleetUtils';

/**
 * Computes the fastest/nearest FREE 1990 ambulance using the server-side Gemini AI
 * dispatch route (/api/allocate), with instant Haversine fallback if offline or
 * when the AI service is unavailable.
 */
export async function recommendNearestAmbulance(
  incident: EmergencyIncident,
  ambulances: AmbulanceDoc[],
  externalSignal?: AbortSignal
): Promise<AllocationRecommendation | null> {
  const ranked = rankFreeAmbulancesByDistance(
    incident.lat,
    incident.lng,
    ambulances
  );

  if (ranked.length === 0) {
    return null;
  }

  const nearest = ranked[0];
  const fallback: AllocationRecommendation = {
    recommendedAmbulanceId: nearest.ambulance.ambulanceId,
    unitNumber: nearest.ambulance.unitNumber,
    estimatedEta: estimateFallbackEta(nearest.distanceKm),
    reason: `Nearest free unit (${nearest.distanceKm.toFixed(1)} km straight-line)`,
    distanceKm: nearest.distanceKm,
    source: 'fallback',
  };

  const controller = new AbortController();
  const timeoutId =
    typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 6500)
      : setTimeout(() => controller.abort(), 6500);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timeoutId);
      return fallback;
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    const res = await fetch('/api/allocate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        emergencyGps: { lat: incident.lat, lng: incident.lng },
        medicalProfile: {
          name: incident.driverName,
          bloodType: incident.bloodType,
          allergies: incident.allergies,
          conditions: incident.conditions,
          emergencyContact: incident.emergencyContact,
        },
        triageBrief: incident.triageBrief,
        freeAmbulances: ranked.map((r) => ({
          ambulanceId: r.ambulance.ambulanceId,
          unitNumber: r.ambulance.unitNumber,
          driverName: r.ambulance.driverName,
          gps: r.ambulance.gps,
          distanceKm: r.distanceKm,
        })),
      }),
    });

    if (!res.ok) {
      return fallback;
    }

    const data = (await res.json()) as {
      recommendedAmbulanceId?: string;
      unitNumber?: string;
      estimatedEta?: string;
      reason?: string;
      distanceKm?: number;
    };

    const matched = ranked.find(
      (r) => r.ambulance.ambulanceId === data.recommendedAmbulanceId
    );
    if (!matched) {
      return fallback;
    }

    return {
      recommendedAmbulanceId: matched.ambulance.ambulanceId,
      unitNumber: matched.ambulance.unitNumber,
      estimatedEta:
        typeof data.estimatedEta === 'string' &&
        data.estimatedEta.trim().length > 0
          ? data.estimatedEta.trim().slice(0, 40)
          : matched.estimatedEta,
      reason:
        typeof data.reason === 'string' && data.reason.trim().length > 0
          ? data.reason.trim().slice(0, 96)
          : fallback.reason,
      distanceKm: matched.distanceKm,
      source: 'gemini',
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}
