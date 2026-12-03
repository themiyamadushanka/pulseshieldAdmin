export type EmergencyStatus = 'CRITICAL' | 'DISPATCHED' | 'RESOLVED';

export type DriverProgressStatus =
  | 'DISPATCHED'
  | 'EN_ROUTE'
  | 'ARRIVED'
  | 'COMPLETED';

export type BloodType =
  | 'A+'
  | 'A-'
  | 'B+'
  | 'B-'
  | 'AB+'
  | 'AB-'
  | 'O+'
  | 'O-'
  | 'Unknown';

export type AmbulanceStatus = 'FREE' | 'ON_TRIP' | 'IN_TRIP' | 'OFFLINE';
export type BloodBankStatus = 'optimal' | 'low_o_neg' | 'critical';

export interface EmergencyIncident {
  id: string;
  driverId: string;
  driverName: string;
  snapshotBase64: string;
  lat: number;
  lng: number;
  bloodType: BloodType;
  allergies: string;
  conditions: string;
  emergencyContact: string;
  triageBrief: string;
  status: EmergencyStatus;
  hospitalEta: string | null;
  etaMinutes: number;
  timestampMs: number;
  assignedAmbulanceId?: string | null;
  /** Module 4 live patient dispatch progress (patients/{patientId}.status). */
  driverStatus?: DriverProgressStatus | null;
  assignedUnitId?: string | null;
  assignedDriverUid?: string | null;
  driverUpdatedAtMs?: number;
  /** Indicates whether the incident originated from Module 1 emergencies or Module 4 patients. */
  sourceCollection?: 'emergencies' | 'patients';
}

export interface Module4PatientDoc {
  patientId: string;
  patientName: string;
  emergencyType: string;
  notes: string;
  severity: string;
  lat: number;
  lng: number;
  status: DriverProgressStatus | 'PENDING' | 'CRITICAL';
  assignedUnitId: string | null;
  assignedDriverUid: string | null;
  updatedAtMs: number;
}

export interface ErPrepChecklist {
  erBayReserved: boolean;
  bloodCrossMatch: boolean;
  surgeryStandby: boolean;
  iceNotified: boolean;
}

export interface AssignedMission {
  patientId: string;
  patientName: string;
  emergencyType: string;
  notes?: string;
  severity?: string;
  lat: number;
  lng: number;
  assignedAt: number;
}

export interface AmbulanceDoc {
  ambulanceId: string;
  /** Module 4 unit identifier (matches document ID e.g. "1990-A1"). */
  unitId?: string;
  unitNumber: string; // e.g., "1990-A1", "1990-B4"
  /** Firebase Auth UID of the signed-in Module 4 ambulance driver. */
  userId?: string;
  driverName: string;
  status: AmbulanceStatus;
  gps: { lat: number; lng: number };
  assignedEmergencyId: string | null;
  activePatientId?: string | null;
  hasUnreadDispatch?: boolean;
  assignedMission?: AssignedMission | null;
  lastUpdated?: unknown;
  updatedAt?: unknown;
  updatedAtMs?: number;
  /** Origin database: 'module4' for dispatchDb live driver units, 'er' for Module 2 db units. */
  sourceDb?: 'module4' | 'er';
}

export interface AllocationRecommendation {
  recommendedAmbulanceId: string;
  unitNumber: string;
  estimatedEta: string;
  reason: string;
  distanceKm: number;
  source: 'gemini' | 'fallback';
}

export interface HospitalFacility {
  id: string;
  name: string;
  code: string;
  district: string;
  traumaBaysAvailable: number;
  traumaBaysTotal: number;
  icuBedsAvailable: number;
  bloodBankStatus: BloodBankStatus;
  lat: number;
  lng: number;
  updatedAtMs: number;
}

export interface DispatchAuditLog {
  id: string;
  emergencyId: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  summary: string;
  createdAtMs: number;
}

export type ConsoleTab = 'queue' | 'fleet' | 'hospitals' | 'logs';
export type StatusFilter = 'all' | EmergencyStatus;
