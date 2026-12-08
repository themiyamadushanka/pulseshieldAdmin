import type {
  AmbulanceDoc,
  AmbulanceStatus,
  AssignedMission,
  DriverProgressStatus,
  EmergencyIncident,
  Module4PatientDoc,
} from './types';

export interface RankedAmbulance {
  ambulance: AmbulanceDoc;
  distanceKm: number;
  estimatedEta: string;
}

export interface FleetSyncMessage {
  type: 'ALLOCATED' | 'RESOLVED' | 'STATUS_UPDATED';
  emergencyId?: string;
  ambulanceId?: string;
  unitNumber?: string;
  hospitalEta?: string;
  timestamp: number;
}

export const DRIVER_PROGRESS_STEPS: ReadonlyArray<{
  status: DriverProgressStatus;
  label: string;
}> = [
  { status: 'DISPATCHED', label: 'Dispatched' },
  { status: 'EN_ROUTE', label: 'En Route' },
  { status: 'ARRIVED', label: 'Arrived' },
  { status: 'COMPLETED', label: 'Completed' },
];

const FAKE_SEEDED_DRIVER_NAMES = new Set([
  'kamal perera',
  'nimal silva',
  'ruwan bandara',
]);

const FAKE_SEEDED_COORDS: Readonly<
  Record<string, { lat: number; lng: number }>
> = {
  '1990-A1': { lat: 6.9271, lng: 79.8612 },
  '1990-B4': { lat: 7.0744, lng: 79.8919 },
  '1990-C2': { lat: 7.0873, lng: 80.0144 },
};

const FAKE_SEEDED_ID_PATTERN =
  /^(amb_1990_|demo[_-]|seed[_-]|fake[_-]|mock[_-])/i;
const FAKE_SEEDED_NAME_PATTERN =
  /\b(demo|fake|seed|seeded|mock|placeholder|test\s*driver)\b/i;

/**
 * Identifies legacy fake/demo seeded ambulance documents so they are never
 * counted as FREE units or displayed alongside live 1990 Driver App crews.
 */
export function isFakeSeededAmbulance(unit: AmbulanceDoc): boolean {
  if (unit.sourceDb === 'er') return true;

  const ids = [unit.ambulanceId, unit.unitId ?? '', unit.unitNumber]
    .map((v) => v.trim())
    .filter(Boolean);

  if (ids.some((id) => FAKE_SEEDED_ID_PATTERN.test(id))) {
    return true;
  }

  const normalizedName = unit.driverName.trim().toLowerCase();
  if (
    FAKE_SEEDED_DRIVER_NAMES.has(normalizedName) ||
    FAKE_SEEDED_NAME_PATTERN.test(normalizedName)
  ) {
    return true;
  }

  // Catch legacy 1990-A1/B4/C2 demo docs parked at the exact hardcoded seeded coordinates
  for (const id of ids) {
    const seededCoord = FAKE_SEEDED_COORDS[id.toUpperCase()];
    if (
      seededCoord &&
      Math.abs(unit.gps.lat - seededCoord.lat) < 0.0001 &&
      Math.abs(unit.gps.lng - seededCoord.lng) < 0.0001
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Returns only real live Module 4 ambulance units sorted by unitNumber,
 * excluding any previously seeded fake/demo units or operator-removed unit IDs.
 */
export function filterLiveAmbulances(
  units: AmbulanceDoc[],
  hiddenIds?: ReadonlySet<string>
): AmbulanceDoc[] {
  const byId = new Map<string, AmbulanceDoc>();
  for (const unit of units) {
    if (isFakeSeededAmbulance(unit)) continue;
    if (hiddenIds && hiddenIds.has(unit.ambulanceId)) continue;
    byId.set(unit.ambulanceId, {
      ...unit,
      sourceDb: unit.sourceDb ?? 'module4',
    });
  }
  return Array.from(byId.values()).sort((a, b) =>
    a.unitNumber.localeCompare(b.unitNumber)
  );
}

/**
 * Resolves the effective selected ambulance ID: keeps the operator's explicit
 * selection as long as that unit is still FREE, otherwise defaults to the nearest FREE unit.
 */
export function resolveSelectedAmbulanceId(
  explicitId: string,
  rankedFree: ReadonlyArray<{ ambulance: AmbulanceDoc }>
): string {
  if (
    explicitId &&
    rankedFree.some((entry) => entry.ambulance.ambulanceId === explicitId)
  ) {
    return explicitId;
  }
  return rankedFree[0]?.ambulance.ambulanceId ?? '';
}

/**
 * Slightly fans out map marker display coordinates when multiple ambulances share
 * virtually identical GPS positions so every marker remains individually clickable.
 */
export function spreadOverlappingCoords(
  items: ReadonlyArray<{ id: string; lat: number; lng: number }>
): Map<string, { lat: number; lng: number }> {
  const result = new Map<string, { lat: number; lng: number }>();
  const buckets = new Map<
    string,
    Array<{ id: string; lat: number; lng: number }>
  >();

  for (const item of items) {
    if (!Number.isFinite(item.lat) || !Number.isFinite(item.lng)) continue;
    const key = `${Math.round(item.lat * 5000)}:${Math.round(item.lng * 5000)}`;
    const group = buckets.get(key);
    if (group) {
      group.push(item);
    } else {
      buckets.set(key, [item]);
    }
  }

  const radiusDeg = 0.00045;
  for (const group of buckets.values()) {
    if (group.length === 1) {
      result.set(group[0].id, { lat: group[0].lat, lng: group[0].lng });
      continue;
    }
    group.forEach((item, index) => {
      const angle = (2 * Math.PI * index) / group.length;
      result.set(item.id, {
        lat: item.lat + Math.sin(angle) * radiusDeg,
        lng: item.lng + Math.cos(angle) * radiusDeg,
      });
    });
  }

  return result;
}

/**
 * Great-circle Haversine distance in kilometers rounded to 1 decimal place.
 */
export function calculateHaversineKm(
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
 * Deterministic offline/fallback ETA estimate: Math.max(3, Math.round(distanceKm * 2.5)) + " min".
 */
export function estimateFallbackEta(distanceKm: number): string {
  const safeDist =
    Number.isFinite(distanceKm) && distanceKm >= 0 ? distanceKm : 0;
  const mins = Math.max(3, Math.min(240, Math.round(safeDist * 2.5)));
  return `${mins} min`;
}

/**
 * Formats allocated hospitalEta as "<estimatedEta> (<unitNumber>)" strictly within
 * Module 1's 1..40 character Firestore rule constraint.
 */
export function formatAllocatedHospitalEta(
  estimatedEta: string,
  unitNumber: string
): string {
  const cleanUnit = unitNumber.trim().slice(0, 18);
  const cleanEta = estimatedEta.trim() || '5 min';

  if (!cleanUnit) {
    return cleanEta.slice(0, 40) || '5 min';
  }

  const suffix = ` (${cleanUnit})`;
  const maxEtaLen = Math.max(1, 40 - suffix.length);
  const trimmedEta = cleanEta.slice(0, maxEtaLen).trim() || '5 min';
  return `${trimmedEta}${suffix}`.slice(0, 40);
}

/**
 * Ranks all FREE ambulances by straight-line Haversine distance to the emergency GPS.
 */
export function rankFreeAmbulancesByDistance(
  lat: number,
  lng: number,
  ambulances: AmbulanceDoc[]
): RankedAmbulance[] {
  return ambulances
    .filter((a) => a.status === 'FREE')
    .map((ambulance) => {
      const distanceKm = calculateHaversineKm(
        lat,
        lng,
        ambulance.gps.lat,
        ambulance.gps.lng
      );
      return {
        ambulance,
        distanceKm,
        estimatedEta: estimateFallbackEta(distanceKm),
      };
    })
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

/**
 * Returns the nearest FREE ambulance by Haversine distance, ignoring ON_TRIP, IN_TRIP, and OFFLINE units.
 */
export function findNearestFreeAmbulance(
  lat: number,
  lng: number,
  ambulances: AmbulanceDoc[]
): RankedAmbulance | null {
  const ranked = rankFreeAmbulancesByDistance(lat, lng, ambulances);
  return ranked[0] ?? null;
}

export function parseTimestampMs(value: unknown): number {
  if (!value) return 0;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof value === 'object') {
    const obj = value as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

export function isAmbulanceFree(status: AmbulanceStatus): boolean {
  return status === 'FREE';
}

export function isAmbulanceBusy(status: AmbulanceStatus): boolean {
  return status === 'IN_TRIP' || status === 'ON_TRIP';
}

function normalizeAmbulanceStatus(rawStatus: unknown): AmbulanceStatus {
  const upper = String(rawStatus ?? 'FREE')
    .trim()
    .toUpperCase();
  if (upper === 'FREE' || upper === 'AVAILABLE') return 'FREE';
  if (upper === 'IN_TRIP') return 'IN_TRIP';
  if (
    upper === 'ON_TRIP' ||
    upper === 'EN_ROUTE' ||
    upper === 'ON_SCENE' ||
    upper === 'AT_ER' ||
    upper === 'DISPATCHED'
  ) {
    return 'ON_TRIP';
  }
  if (upper === 'OFFLINE') return 'OFFLINE';
  return 'FREE';
}

function normalizeAssignedMission(raw: unknown): AssignedMission | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const patientId = typeof m.patientId === 'string' ? m.patientId.trim() : '';
  if (!patientId) return null;
  const lat = Number(m.lat);
  const lng = Number(m.lng);
  const assignedAt = Number(m.assignedAt);
  return {
    patientId,
    patientName:
      typeof m.patientName === 'string' && m.patientName.trim()
        ? m.patientName.trim().slice(0, 100)
        : 'Patient',
    emergencyType:
      typeof m.emergencyType === 'string' && m.emergencyType.trim()
        ? m.emergencyType.trim().slice(0, 160)
        : 'Emergency',
    notes:
      typeof m.notes === 'string' && m.notes.trim()
        ? m.notes.trim().slice(0, 600)
        : undefined,
    severity:
      typeof m.severity === 'string' && m.severity.trim()
        ? m.severity.trim().slice(0, 32)
        : undefined,
    lat: Number.isFinite(lat) ? lat : 0,
    lng: Number.isFinite(lng) ? lng : 0,
    assignedAt: Number.isFinite(assignedAt) && assignedAt > 0 ? assignedAt : 0,
  };
}

/**
 * Normalizes a Firestore ambulances/{unitId} document written by Module 4
 * (unitId, userId, driverName, status, lat, lng, activePatientId, hasUnreadDispatch,
 * assignedMission, lastUpdated) while remaining compatible with legacy gps/unitNumber fields.
 */
export function normalizeAmbulanceDoc(
  docId: string,
  raw: Record<string, unknown>,
  sourceDb?: 'module4' | 'er'
): AmbulanceDoc {
  const gpsObj =
    raw.gps && typeof raw.gps === 'object'
      ? (raw.gps as Record<string, unknown>)
      : null;

  const rawLat =
    raw.lat !== undefined && raw.lat !== null
      ? Number(raw.lat)
      : Number(gpsObj?.lat ?? gpsObj?.latitude ?? 6.9271);
  const rawLng =
    raw.lng !== undefined && raw.lng !== null
      ? Number(raw.lng)
      : Number(gpsObj?.lng ?? gpsObj?.longitude ?? 79.8612);

  const unitId =
    typeof raw.unitId === 'string' && raw.unitId.trim().length > 0
      ? raw.unitId.trim().slice(0, 48)
      : docId;

  const unitRaw = String(
    raw.unitNumber ?? raw.unitId ?? raw.callsign ?? docId
  ).trim();
  const driverRaw = String(
    raw.driverName ?? raw.crewLead ?? '1990 Driver'
  ).trim();
  const userId =
    typeof raw.userId === 'string' && raw.userId.trim().length > 0
      ? raw.userId.trim().slice(0, 128)
      : typeof raw.driverUid === 'string' && raw.driverUid.trim().length > 0
        ? raw.driverUid.trim().slice(0, 128)
        : '';

  const assignedRaw =
    raw.activePatientId ?? raw.assignedEmergencyId ?? raw.activeEmergencyId;
  const assignedEmergencyId =
    typeof assignedRaw === 'string' && assignedRaw.trim().length > 0
      ? assignedRaw.trim()
      : null;
  const activePatientRaw = raw.activePatientId ?? assignedEmergencyId;
  const activePatientId =
    typeof activePatientRaw === 'string' && activePatientRaw.trim().length > 0
      ? activePatientRaw.trim()
      : null;

  const timestampSource = raw.lastUpdated ?? raw.updatedAt;

  return {
    ambulanceId: docId,
    unitId,
    unitNumber: unitRaw.slice(0, 48) || docId,
    userId: userId || (sourceDb === 'module4' ? docId : ''),
    driverName: driverRaw.slice(0, 100) || '1990 Driver',
    status: normalizeAmbulanceStatus(raw.status),
    gps: {
      lat: Number.isFinite(rawLat) ? rawLat : 6.9271,
      lng: Number.isFinite(rawLng) ? rawLng : 79.8612,
    },
    assignedEmergencyId,
    activePatientId,
    hasUnreadDispatch: raw.hasUnreadDispatch === true,
    assignedMission: normalizeAssignedMission(raw.assignedMission),
    lastUpdated: raw.lastUpdated,
    updatedAt: timestampSource,
    updatedAtMs: parseTimestampMs(timestampSource),
    ...(sourceDb ? { sourceDb } : {}),
  };
}

export function normalizeDriverProgressStatus(
  rawStatus: unknown
): DriverProgressStatus | null {
  const upper = String(rawStatus ?? '')
    .trim()
    .toUpperCase();
  if (
    upper === 'DISPATCHED' ||
    upper === 'EN_ROUTE' ||
    upper === 'ARRIVED' ||
    upper === 'COMPLETED'
  ) {
    return upper;
  }
  return null;
}

export function getDriverProgressStepIndex(
  status: DriverProgressStatus | null | undefined
): number {
  if (!status) return -1;
  return DRIVER_PROGRESS_STEPS.findIndex((step) => step.status === status);
}

/**
 * Normalizes a Firestore patients/{patientId} document from Module 4's named database.
 */
export function normalizeModule4PatientDoc(
  docId: string,
  raw: Record<string, unknown>
): Module4PatientDoc {
  const lat = Number(raw.lat ?? 0);
  const lng = Number(raw.lng ?? 0);
  const driverStatus = normalizeDriverProgressStatus(raw.status);
  const rawUpper = String(raw.status ?? 'PENDING')
    .trim()
    .toUpperCase();

  return {
    patientId:
      typeof raw.patientId === 'string' && raw.patientId.trim()
        ? raw.patientId.trim()
        : docId,
    patientName:
      typeof raw.patientName === 'string' && raw.patientName.trim()
        ? raw.patientName.trim().slice(0, 100)
        : typeof raw.name === 'string' && raw.name.trim()
          ? raw.name.trim().slice(0, 100)
          : 'Patient',
    emergencyType:
      typeof raw.emergencyType === 'string' && raw.emergencyType.trim()
        ? raw.emergencyType.trim().slice(0, 160)
        : 'Emergency SOS',
    notes:
      typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 600) : '',
    severity:
      typeof raw.severity === 'string' && raw.severity.trim()
        ? raw.severity.trim().slice(0, 32)
        : 'CRITICAL',
    lat: Number.isFinite(lat) ? lat : 0,
    lng: Number.isFinite(lng) ? lng : 0,
    status: driverStatus ?? (rawUpper === 'CRITICAL' ? 'CRITICAL' : 'PENDING'),
    assignedUnitId:
      typeof raw.assignedUnitId === 'string' && raw.assignedUnitId.trim()
        ? raw.assignedUnitId.trim()
        : null,
    assignedDriverUid:
      typeof raw.assignedDriverUid === 'string' && raw.assignedDriverUid.trim()
        ? raw.assignedDriverUid.trim()
        : null,
    updatedAtMs: parseTimestampMs(raw.updatedAt ?? raw.createdAt),
  };
}

/**
 * Merges Module 1 emergencies with Module 4 patients/{patientId} progress updates
 * ("DISPATCHED" -> "EN_ROUTE" -> "ARRIVED" -> "COMPLETED"), and surfaces any
 * standalone Module 4 patient records that do not exist in emergencies.
 */
export function mergeIncidentsWithModule4Patients(
  emergencies: EmergencyIncident[],
  patients: Module4PatientDoc[],
  hiddenResolvedIds?: ReadonlySet<string>
): EmergencyIncident[] {
  const patientById: Record<string, Module4PatientDoc> = {};
  for (const p of patients) {
    patientById[p.patientId] = p;
  }

  const seenIds = new Set<string>();
  const merged: EmergencyIncident[] = emergencies.map((inc) => {
    seenIds.add(inc.id);
    const p = patientById[inc.id];
    if (!p) {
      return { ...inc, sourceCollection: 'emergencies' };
    }
    const driverStatus = normalizeDriverProgressStatus(p.status);
    return {
      ...inc,
      sourceCollection: 'emergencies',
      driverStatus,
      assignedUnitId: p.assignedUnitId ?? inc.assignedAmbulanceId ?? null,
      assignedDriverUid: p.assignedDriverUid ?? null,
      driverUpdatedAtMs: p.updatedAtMs,
    };
  });

  for (const p of patients) {
    if (seenIds.has(p.patientId)) continue;
    const driverStatus = normalizeDriverProgressStatus(p.status);
    const status: EmergencyIncident['status'] =
      driverStatus === 'COMPLETED'
        ? 'RESOLVED'
        : driverStatus === 'DISPATCHED' ||
            driverStatus === 'EN_ROUTE' ||
            driverStatus === 'ARRIVED'
          ? 'DISPATCHED'
          : 'CRITICAL';

    merged.push({
      id: p.patientId,
      driverId: '',
      driverName: p.patientName,
      snapshotBase64: '',
      lat: p.lat,
      lng: p.lng,
      bloodType: 'Unknown',
      allergies: '—',
      conditions: '—',
      emergencyContact: '—',
      triageBrief: p.notes || p.emergencyType,
      status,
      hospitalEta: p.assignedUnitId ? `En Route (${p.assignedUnitId})` : null,
      etaMinutes: 0,
      timestampMs: p.updatedAtMs || 0,
      assignedAmbulanceId: p.assignedUnitId,
      driverStatus,
      assignedUnitId: p.assignedUnitId,
      assignedDriverUid: p.assignedDriverUid,
      driverUpdatedAtMs: p.updatedAtMs,
      sourceCollection: 'patients',
    });
  }

  if (hiddenResolvedIds && hiddenResolvedIds.size > 0) {
    return merged.filter(
      (inc) => !(inc.status === 'RESOLVED' && hiddenResolvedIds.has(inc.id))
    );
  }

  return merged;
}

export interface Module4DispatchPayloads {
  patientId: string;
  unitDocId: string;
  patientData: {
    patientId: string;
    patientName: string;
    emergencyType: string;
    notes: string;
    severity: string;
    lat: number;
    lng: number;
    status: 'DISPATCHED';
    assignedUnitId: string;
    assignedDriverUid: string;
  };
  ambulanceData: {
    status: 'IN_TRIP';
    activePatientId: string;
    hasUnreadDispatch: true;
    assignedMission: {
      patientId: string;
      patientName: string;
      emergencyType: string;
      notes: string;
      severity: string;
      lat: number;
      lng: number;
      assignedAt: number;
    };
  };
}

/**
 * Builds the exact Module 4 Firestore dispatch payloads for patients/{patientId}
 * and ambulances/{unitId} in ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07.
 */
export function buildModule4DispatchPayloads(
  incident: EmergencyIncident,
  ambulance: AmbulanceDoc,
  nowMs: number
): Module4DispatchPayloads {
  const unitId = (ambulance.unitId || ambulance.unitNumber || ambulance.ambulanceId)
    .trim()
    .slice(0, 48);
  const unitDocId = ambulance.ambulanceId || unitId;
  const patientName = incident.driverName.trim().slice(0, 100) || 'Patient';
  const briefClean = incident.triageBrief.trim();
  const emergencyType =
    briefClean.split(/[.!\n]/)[0]?.trim().slice(0, 160) || 'Emergency SOS';

  const clinicalParts: string[] = [];
  if (incident.bloodType && incident.bloodType !== 'Unknown') {
    clinicalParts.push(`Blood: ${incident.bloodType}`);
  }
  if (incident.allergies && incident.allergies !== '—') {
    clinicalParts.push(`Allergies: ${incident.allergies}`);
  }
  if (incident.conditions && incident.conditions !== '—') {
    clinicalParts.push(`Conditions: ${incident.conditions}`);
  }
  if (incident.emergencyContact && incident.emergencyContact !== '—') {
    clinicalParts.push(`ICE: ${incident.emergencyContact}`);
  }
  if (briefClean) {
    clinicalParts.push(briefClean);
  }
  const notes = clinicalParts.join(' | ').slice(0, 600) || emergencyType;
  const severity = incident.status === 'CRITICAL' ? 'CRITICAL' : 'HIGH';
  const lat = Number.isFinite(incident.lat) ? incident.lat : 0;
  const lng = Number.isFinite(incident.lng) ? incident.lng : 0;

  return {
    patientId: incident.id,
    unitDocId,
    patientData: {
      patientId: incident.id,
      patientName,
      emergencyType,
      notes,
      severity,
      lat,
      lng,
      status: 'DISPATCHED',
      assignedUnitId: unitId,
      assignedDriverUid: (ambulance.userId || '').trim(),
    },
    ambulanceData: {
      status: 'IN_TRIP',
      activePatientId: incident.id,
      hasUnreadDispatch: true,
      assignedMission: {
        patientId: incident.id,
        patientName,
        emergencyType,
        notes,
        severity,
        lat,
        lng,
        assignedAt: nowMs,
      },
    },
  };
}

/**
 * Broadcasts real-time fleet allocation updates across same-origin tabs/apps (Module 2 <-> Module 4 demo sync).
 */
export function broadcastFleetSync(message: FleetSyncMessage): void {
  if (
    typeof window === 'undefined' ||
    typeof BroadcastChannel === 'undefined'
  ) {
    return;
  }
  try {
    const channel = new BroadcastChannel('pulseshield_1990');
    channel.postMessage(message);
    channel.close();
  } catch {
    // Ignore BroadcastChannel restriction in isolated browser contexts
  }
}
