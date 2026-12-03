import type {
  AmbulanceDoc,
  BloodType,
  EmergencyIncident,
  EmergencyStatus,
  HospitalFacility,
  StatusFilter,
} from './types';

const VALID_BLOOD_TYPES: ReadonlySet<string> = new Set([
  'A+',
  'A-',
  'B+',
  'B-',
  'AB+',
  'AB-',
  'O+',
  'O-',
  'Unknown',
]);

const VALID_STATUSES: ReadonlySet<string> = new Set([
  'CRITICAL',
  'DISPATCHED',
  'RESOLVED',
]);

const SAFE_IMAGE_DATA_URI = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\s]+$/i;

export const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidDocumentId(id: string): boolean {
  return SAFE_ID_REGEX.test(id);
}

/**
 * Great-circle Haversine distance in kilometers between two GPS points.
 */
export function calculateDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Estimates 1990 Suwa Seriya emergency ambulance ETA in minutes (avg 48 km/h urban siren speed).
 */
export function estimateEtaMinutes(distanceKm: number): number {
  if (distanceKm <= 0) return 2;
  const raw = Math.ceil((distanceKm / 48) * 60) + 1;
  return Math.max(2, Math.min(raw, 180));
}

/**
 * Formats and clamps hospitalEta to satisfy Module 1 firestore.rules (string 1..40 chars).
 */
export function formatHospitalEta(input: string | number): string {
  if (typeof input === 'number' && Number.isFinite(input) && input > 0) {
    const mins = Math.max(1, Math.min(300, Math.round(input)));
    return `${mins} ${mins === 1 ? 'min' : 'mins'}`;
  }
  const cleaned = String(input ?? '').trim().slice(0, 40);
  return cleaned.length > 0 ? cleaned : '5 mins';
}

/**
 * Extracts numeric minutes from a Module 1 hospitalEta string (e.g., "4 mins" -> 4).
 */
export function parseEtaMinutes(hospitalEta: string | null | undefined): number {
  if (!hospitalEta) return 0;
  const match = hospitalEta.match(/(\d+(?:\.\d+)?)/);
  if (!match) return 0;
  const val = Number(match[1]);
  return Number.isFinite(val) && val > 0 ? Math.min(300, val) : 0;
}

/**
 * Recommends the closest available 1990 Suwa Seriya unit for a given crash coordinate.
 */
export function findNearestAvailableAmbulance(
  lat: number,
  lng: number,
  ambulances: AmbulanceDoc[]
): { unit: AmbulanceDoc; distanceKm: number; etaMinutes: number } | null {
  const available = ambulances.filter((u) => u.status === 'FREE');
  if (available.length === 0) return null;

  let best = available[0];
  let bestDist = calculateDistanceKm(lat, lng, best.gps.lat, best.gps.lng);

  for (let i = 1; i < available.length; i++) {
    const candidate = available[i];
    const dist = calculateDistanceKm(
      lat,
      lng,
      candidate.gps.lat,
      candidate.gps.lng
    );
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }

  return {
    unit: best,
    distanceKm: bestDist,
    etaMinutes: estimateEtaMinutes(bestDist),
  };
}

/**
 * Recommends the closest public hospital with at least one open trauma bay.
 */
export function findRecommendedHospital(
  lat: number,
  lng: number,
  hospitals: HospitalFacility[]
): { hospital: HospitalFacility; distanceKm: number } | null {
  if (hospitals.length === 0) return null;
  const withBays = hospitals.filter((h) => h.traumaBaysAvailable > 0);
  const pool = withBays.length > 0 ? withBays : hospitals;

  let best = pool[0];
  let bestDist = calculateDistanceKm(lat, lng, best.lat, best.lng);

  for (let i = 1; i < pool.length; i++) {
    const candidate = pool[i];
    const dist = calculateDistanceKm(lat, lng, candidate.lat, candidate.lng);
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }

  return { hospital: best, distanceKm: bestDist };
}

/**
 * Validates allowed incident lifecycle transitions matching Module 1's 3-state pipeline.
 */
export function canTransitionStatus(
  current: EmergencyStatus,
  next: EmergencyStatus,
  isAdminOverride = false
): boolean {
  if (current === next) return false;
  if (current === 'RESOLVED') {
    return isAdminOverride && next === 'CRITICAL';
  }
  if (current === 'CRITICAL') {
    return next === 'DISPATCHED' || next === 'RESOLVED';
  }
  if (current === 'DISPATCHED') {
    return next === 'RESOLVED';
  }
  return false;
}

/**
 * Truncates and sanitizes string values to match firebase-blueprint.json maxLength limits.
 */
export function clampString(value: unknown, maxLength: number, fallback = ''): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, maxLength);
}

/**
 * Validates base64 image data URI from Module 1 snapshotBase64 (blocks non-image or oversized URIs).
 */
export function sanitizeSnapshotBase64(value: unknown): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200000) return '';
  return SAFE_IMAGE_DATA_URI.test(trimmed) ? trimmed : '';
}

/**
 * Normalizes a raw Firestore emergency document from Module 1 (PulseShield Driver Webapp).
 */
export function normalizeEmergencyDoc(
  id: string,
  raw: Record<string, unknown>
): EmergencyIncident {
  const gpsObj =
    raw.gps && typeof raw.gps === 'object'
      ? (raw.gps as Record<string, unknown>)
      : raw.location && typeof raw.location === 'object'
        ? (raw.location as Record<string, unknown>)
        : null;

  const medicalObj =
    raw.medicalProfile && typeof raw.medicalProfile === 'object'
      ? (raw.medicalProfile as Record<string, unknown>)
      : null;

  const lat = Number(gpsObj?.lat ?? gpsObj?.latitude ?? raw.lat ?? 0);
  const lng = Number(gpsObj?.lng ?? gpsObj?.longitude ?? raw.lng ?? 0);

  const rawStatus = String(raw.status ?? 'CRITICAL').trim().toUpperCase();
  const status: EmergencyStatus = VALID_STATUSES.has(rawStatus)
    ? (rawStatus as EmergencyStatus)
    : rawStatus === 'EN_ROUTE' || rawStatus === 'ARRIVED'
      ? 'DISPATCHED'
      : 'CRITICAL';

  const rawBlood = String(
    medicalObj?.bloodType ?? raw.bloodType ?? raw.bloodGroup ?? 'Unknown'
  )
    .trim()
    .toUpperCase();
  const bloodType: BloodType = VALID_BLOOD_TYPES.has(rawBlood)
    ? (rawBlood as BloodType)
    : 'Unknown';

  const parseTimestampMs = (ts: unknown): number => {
    if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
    if (
      ts &&
      typeof ts === 'object' &&
      'toMillis' in ts &&
      typeof (ts as { toMillis: () => number }).toMillis === 'function'
    ) {
      return (ts as { toMillis: () => number }).toMillis();
    }
    if (
      ts &&
      typeof ts === 'object' &&
      'seconds' in ts &&
      typeof (ts as { seconds: number }).seconds === 'number'
    ) {
      return (ts as { seconds: number }).seconds * 1000;
    }
    if (typeof ts === 'string') {
      const parsed = Date.parse(ts);
      if (Number.isFinite(parsed)) return parsed;
    }
    return 0;
  };

  const timestampMs = parseTimestampMs(
    raw.timestamp ?? raw.createdAt ?? raw.created_at
  );

  const rawEta =
    typeof raw.hospitalEta === 'string' && raw.hospitalEta.trim().length > 0
      ? raw.hospitalEta.trim().slice(0, 40)
      : null;

  return {
    id,
    driverId: clampString(raw.driverId ?? raw.driverUid ?? raw.userId ?? raw.uid, 128, ''),
    driverName: clampString(
      raw.driverName ?? medicalObj?.name ?? raw.patientName ?? raw.name,
      100,
      'Unknown'
    ),
    snapshotBase64: sanitizeSnapshotBase64(raw.snapshotBase64),
    lat: Number.isFinite(lat) ? lat : 0,
    lng: Number.isFinite(lng) ? lng : 0,
    bloodType,
    allergies: clampString(medicalObj?.allergies ?? raw.allergies, 300, '—'),
    conditions: clampString(
      medicalObj?.conditions ?? raw.medicalConditions ?? raw.conditions,
      300,
      '—'
    ),
    emergencyContact: clampString(
      medicalObj?.emergencyContact ?? raw.iceContactPhone ?? raw.emergencyContact,
      120,
      '—'
    ),
    triageBrief: clampString(raw.triageBrief, 4000, ''),
    status,
    hospitalEta: rawEta,
    etaMinutes: parseEtaMinutes(rawEta),
    timestampMs,
    assignedAmbulanceId:
      typeof raw.assignedAmbulanceId === 'string' &&
      raw.assignedAmbulanceId.trim().length > 0
        ? raw.assignedAmbulanceId.trim().slice(0, 128)
        : null,
  };
}

/**
 * Filters and sorts incidents: CRITICAL first (newest on top), then DISPATCHED, then RESOLVED.
 */
export function filterAndSortIncidents(
  incidents: EmergencyIncident[],
  statusFilter: StatusFilter,
  query: string
): EmergencyIncident[] {
  const q = query.trim().toLowerCase();
  const priorityRank: Record<EmergencyStatus, number> = {
    CRITICAL: 0,
    DISPATCHED: 1,
    RESOLVED: 2,
  };

  return incidents
    .filter((inc) => {
      if (statusFilter !== 'all' && inc.status !== statusFilter) return false;
      if (!q) return true;
      return (
        inc.driverName.toLowerCase().includes(q) ||
        inc.id.toLowerCase().includes(q) ||
        inc.bloodType.toLowerCase().includes(q) ||
        inc.emergencyContact.toLowerCase().includes(q) ||
        inc.triageBrief.toLowerCase().includes(q) ||
        (inc.hospitalEta ? inc.hospitalEta.toLowerCase().includes(q) : false)
      );
    })
    .sort((a, b) => {
      const rankDiff = priorityRank[a.status] - priorityRank[b.status];
      if (rankDiff !== 0) return rankDiff;
      return b.timestampMs - a.timestampMs;
    });
}

/**
 * Computes real-time KPI strip metrics from live Firestore state.
 */
export function computeDashboardKpis(
  incidents: EmergencyIncident[],
  ambulances: AmbulanceDoc[],
  hospitals: HospitalFacility[]
) {
  const criticalCount = incidents.filter((i) => i.status === 'CRITICAL').length;
  const dispatchedCount = incidents.filter((i) => i.status === 'DISPATCHED').length;
  const resolvedCount = incidents.filter((i) => i.status === 'RESOLVED').length;

  const activeEtas = incidents
    .filter((i) => i.status === 'DISPATCHED' && i.etaMinutes > 0)
    .map((i) => i.etaMinutes);

  const avgResponseMin =
    activeEtas.length > 0
      ? Math.round((activeEtas.reduce((sum, v) => sum + v, 0) / activeEtas.length) * 10) / 10
      : 0;

  const freeAmbulanceCount = ambulances.filter((a) => a.status === 'FREE').length;
  const onTripAmbulanceCount = ambulances.filter(
    (a) => a.status === 'ON_TRIP' || a.status === 'IN_TRIP'
  ).length;
  const activeFleetUnits = onTripAmbulanceCount;
  const openTraumaBays = hospitals.reduce((sum, h) => sum + h.traumaBaysAvailable, 0);
  const totalTraumaBays = hospitals.reduce((sum, h) => sum + h.traumaBaysTotal, 0);

  return {
    criticalCount,
    dispatchedCount,
    resolvedCount,
    avgResponseMin,
    freeAmbulanceCount,
    onTripAmbulanceCount,
    activeFleetUnits,
    openTraumaBays,
    totalTraumaBays,
  };
}

/**
 * Formats elapsed time since crash trigger (MM:SS or HH:MM:SS).
 */
export function formatElapsed(timestampMs: number, nowMs: number): string {
  if (!timestampMs || !nowMs || nowMs <= timestampMs) return '00:00';
  const diffSec = Math.max(0, Math.floor((nowMs - timestampMs) / 1000));
  const hrs = Math.floor(diffSec / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(mins)}:${pad(secs)}`;
}

/**
 * Generates RFC 4180 CSV export string for the Dispatch Log.
 */
export function buildIncidentCsv(incidents: EmergencyIncident[]): string {
  const headers = [
    'Incident ID',
    'Status',
    'Driver Name',
    'Blood Type',
    'Allergies',
    'Conditions',
    'ICE Contact',
    'Latitude',
    'Longitude',
    'Hospital ETA',
    'Triage Brief',
  ];

  const escapeCell = (val: string | number) => {
    const str = String(val);
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const rows = incidents.map((i) =>
    [
      i.id,
      i.status,
      i.driverName,
      i.bloodType,
      i.allergies,
      i.conditions,
      i.emergencyContact,
      i.lat.toFixed(5),
      i.lng.toFixed(5),
      i.hospitalEta || '-',
      i.triageBrief,
    ]
      .map(escapeCell)
      .join(',')
  );

  return [headers.join(','), ...rows].join('\n');
}
