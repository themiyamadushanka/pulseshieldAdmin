export type EmergencyStatus = 'CRITICAL' | 'DISPATCHED' | 'RESOLVED';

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

export type AmbulanceStatus = 'available' | 'en_route' | 'on_scene' | 'at_er';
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
}

export interface ErPrepChecklist {
  erBayReserved: boolean;
  bloodCrossMatch: boolean;
  surgeryStandby: boolean;
  iceNotified: boolean;
}

export interface AmbulanceUnit {
  id: string;
  callsign: string;
  station: string;
  district: string;
  status: AmbulanceStatus;
  crewLead: string;
  lat: number;
  lng: number;
  activeEmergencyId: string;
  updatedAtMs: number;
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
