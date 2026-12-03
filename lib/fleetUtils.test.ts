import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEMO_FLEET_AMBULANCES,
  buildModule4DispatchPayloads,
  calculateHaversineKm,
  estimateFallbackEta,
  findNearestFreeAmbulance,
  formatAllocatedHospitalEta,
  getDriverProgressStepIndex,
  mergeAmbulanceSources,
  mergeIncidentsWithModule4Patients,
  normalizeAmbulanceDoc,
  normalizeModule4PatientDoc,
  rankFreeAmbulancesByDistance,
} from './fleetUtils';
import type { AmbulanceDoc, EmergencyIncident } from './types';

test('calculateHaversineKm computes accurate Colombo-to-Ja-Ela distance', () => {
  // Colombo Fort (6.9271, 79.8612) to Ja-Ela (7.0744, 79.8919) is ~16.7 km
  const km = calculateHaversineKm(6.9271, 79.8612, 7.0744, 79.8919);
  assert.ok(km >= 16.0 && km <= 17.5, `Expected ~16.7 km, got ${km}`);
  assert.equal(calculateHaversineKm(6.9271, 79.8612, 6.9271, 79.8612), 0);
});

test('estimateFallbackEta enforces minimum 3 min and scales at 2.5 min/km', () => {
  assert.equal(estimateFallbackEta(0), '3 min');
  assert.equal(estimateFallbackEta(0.5), '3 min');
  assert.equal(estimateFallbackEta(2.0), '5 min');
  assert.equal(estimateFallbackEta(4.0), '10 min');
});

test('formatAllocatedHospitalEta stays within Module 1 40-char Firestore rule limit', () => {
  assert.equal(formatAllocatedHospitalEta('5 min', '1990-A1'), '5 min (1990-A1)');
  const longEta = formatAllocatedHospitalEta(
    'Approximately 25 to 30 minutes due to heavy traffic',
    '1990-COLOMBO-NORTH-01'
  );
  assert.ok(
    longEta.length >= 1 && longEta.length <= 40,
    `Length was ${longEta.length}`
  );
  assert.ok(longEta.includes('(1990-COLOMBO-NORTH'));
});

test('findNearestFreeAmbulance ignores ON_TRIP, IN_TRIP, and OFFLINE units', () => {
  const fleet: AmbulanceDoc[] = [
    {
      ambulanceId: '1990-BUSY',
      unitId: '1990-BUSY',
      unitNumber: '1990-BUSY',
      userId: 'uid_busy',
      driverName: 'Busy Driver',
      status: 'ON_TRIP',
      gps: { lat: 6.9272, lng: 79.8613 },
      assignedEmergencyId: 'em_other',
    },
    {
      ambulanceId: '1990-OFF',
      unitId: '1990-OFF',
      unitNumber: '1990-OFF',
      userId: 'uid_off',
      driverName: 'Off Driver',
      status: 'OFFLINE',
      gps: { lat: 6.9271, lng: 79.8612 },
      assignedEmergencyId: null,
    },
    {
      ambulanceId: '1990-FAR',
      unitId: '1990-FAR',
      unitNumber: '1990-FAR',
      userId: 'uid_far',
      driverName: 'Far Driver',
      status: 'FREE',
      gps: { lat: 7.0873, lng: 80.0144 },
      assignedEmergencyId: null,
    },
    {
      ambulanceId: '1990-NEAR',
      unitId: '1990-NEAR',
      unitNumber: '1990-NEAR',
      userId: 'uid_near',
      driverName: 'Near Driver',
      status: 'FREE',
      gps: { lat: 6.94, lng: 79.865 },
      assignedEmergencyId: null,
    },
  ];

  const nearest = findNearestFreeAmbulance(6.9271, 79.8612, fleet);
  assert.ok(nearest !== null);
  assert.equal(nearest.ambulance.ambulanceId, '1990-NEAR');
  assert.equal(nearest.ambulance.unitNumber, '1990-NEAR');

  const ranked = rankFreeAmbulancesByDistance(6.9271, 79.8612, fleet);
  assert.deepEqual(
    ranked.map((r) => r.ambulance.ambulanceId),
    ['1990-NEAR', '1990-FAR']
  );

  const noneFree = findNearestFreeAmbulance(6.9271, 79.8612, fleet.slice(0, 2));
  assert.equal(noneFree, null);
});

test('normalizeAmbulanceDoc parses exact Module 4 Android live location schema', () => {
  const m4 = normalizeAmbulanceDoc('1990-A1', {
    unitId: '1990-A1',
    userId: 'firebase_driver_uid_99',
    driverName: 'Kamal Perera',
    status: 'FREE',
    lat: 6.9271,
    lng: 79.8612,
    activePatientId: null,
    hasUnreadDispatch: false,
    assignedMission: null,
    lastUpdated: { toMillis: () => 1732800000000 },
  });

  assert.equal(m4.ambulanceId, '1990-A1');
  assert.equal(m4.unitId, '1990-A1');
  assert.equal(m4.unitNumber, '1990-A1');
  assert.equal(m4.userId, 'firebase_driver_uid_99');
  assert.equal(m4.driverName, 'Kamal Perera');
  assert.equal(m4.status, 'FREE');
  assert.deepEqual(m4.gps, { lat: 6.9271, lng: 79.8612 });
  assert.equal(m4.activePatientId, null);
  assert.equal(m4.hasUnreadDispatch, false);
  assert.equal(m4.updatedAtMs, 1732800000000);

  // Also tolerates legacy gps-object docs
  const legacy = normalizeAmbulanceDoc('amb_1990_b4', {
    ambulanceId: 'amb_1990_b4',
    unitNumber: '1990-B4',
    driverName: 'Nimal Silva',
    status: 'ON_TRIP',
    gps: { lat: 7.01, lng: 79.92 },
    assignedEmergencyId: 'em_123',
    updatedAt: { toMillis: () => 1732800001000 },
  });

  assert.equal(legacy.unitNumber, '1990-B4');
  assert.equal(legacy.status, 'ON_TRIP');
  assert.deepEqual(legacy.gps, { lat: 7.01, lng: 79.92 });
  assert.equal(legacy.assignedEmergencyId, 'em_123');
});

test('buildModule4DispatchPayloads produces exact Module 4 patients and ambulances contracts', () => {
  const incident: EmergencyIncident = {
    id: 'em_patient_42',
    driverId: 'driver_1',
    driverName: 'Alex Mercer',
    snapshotBase64: '',
    lat: 6.9123,
    lng: 79.8543,
    bloodType: 'O-',
    allergies: 'Penicillin',
    conditions: 'Asthma',
    emergencyContact: '+94 77 123 4567',
    triageBrief: 'Severe highway collision. Chest trauma reported.',
    status: 'CRITICAL',
    hospitalEta: null,
    etaMinutes: 0,
    timestampMs: 1732800000000,
  };

  const unit: AmbulanceDoc = {
    ambulanceId: '1990-A1',
    unitId: '1990-A1',
    unitNumber: '1990-A1',
    userId: 'uid_driver_m4_01',
    driverName: 'Kamal Perera',
    status: 'FREE',
    gps: { lat: 6.9271, lng: 79.8612 },
    assignedEmergencyId: null,
  };

  const payloads = buildModule4DispatchPayloads(incident, unit, 1732800055000);

  assert.equal(payloads.patientId, 'em_patient_42');
  assert.equal(payloads.unitDocId, '1990-A1');

  // Verify patients/{patientId} contract
  assert.equal(payloads.patientData.status, 'DISPATCHED');
  assert.equal(payloads.patientData.assignedUnitId, '1990-A1');
  assert.equal(payloads.patientData.assignedDriverUid, 'uid_driver_m4_01');
  assert.equal(payloads.patientData.lat, 6.9123);
  assert.equal(payloads.patientData.lng, 79.8543);
  assert.ok(payloads.patientData.notes.includes('Blood: O-'));
  assert.equal(payloads.patientData.severity, 'CRITICAL');

  // Verify ambulances/{unitId} contract
  assert.equal(payloads.ambulanceData.status, 'IN_TRIP');
  assert.equal(payloads.ambulanceData.activePatientId, 'em_patient_42');
  assert.equal(payloads.ambulanceData.hasUnreadDispatch, true);
  assert.deepEqual(payloads.ambulanceData.assignedMission, {
    patientId: 'em_patient_42',
    patientName: 'Alex Mercer',
    emergencyType: 'Severe highway collision',
    notes: payloads.patientData.notes,
    severity: 'CRITICAL',
    lat: 6.9123,
    lng: 79.8543,
    assignedAt: 1732800055000,
  });
});

test('mergeIncidentsWithModule4Patients syncs live driver progress and surfaces standalone patients', () => {
  const emergencies: EmergencyIncident[] = [
    {
      id: 'em_1',
      driverId: 'u1',
      driverName: 'Nadia Silva',
      snapshotBase64: '',
      lat: 6.92,
      lng: 79.86,
      bloodType: 'A+',
      allergies: 'None',
      conditions: 'None',
      emergencyContact: '+94 71 000 0000',
      triageBrief: 'Road accident',
      status: 'DISPATCHED',
      hospitalEta: '5 min (1990-A1)',
      etaMinutes: 5,
      timestampMs: 1732800000000,
      assignedAmbulanceId: '1990-A1',
    },
  ];

  const m4Patients = [
    normalizeModule4PatientDoc('em_1', {
      patientId: 'em_1',
      patientName: 'Nadia Silva',
      status: 'ARRIVED',
      assignedUnitId: '1990-A1',
      assignedDriverUid: 'uid_driver_1',
      lat: 6.92,
      lng: 79.86,
      updatedAt: { toMillis: () => 1732800099000 },
    }),
    normalizeModule4PatientDoc('pat_standalone', {
      patientName: 'Kasun Perera',
      emergencyType: 'Cardiac arrest',
      notes: 'Chest pain at Galle Face',
      severity: 'CRITICAL',
      status: 'EN_ROUTE',
      assignedUnitId: '1990-B4',
      assignedDriverUid: 'uid_driver_2',
      lat: 6.927,
      lng: 79.845,
      updatedAt: 1732800088000,
    }),
  ];

  const merged = mergeIncidentsWithModule4Patients(emergencies, m4Patients);
  assert.equal(merged.length, 2);

  const first = merged.find((i) => i.id === 'em_1')!;
  assert.equal(first.driverStatus, 'ARRIVED');
  assert.equal(first.assignedUnitId, '1990-A1');
  assert.equal(first.assignedDriverUid, 'uid_driver_1');
  assert.equal(first.sourceCollection, 'emergencies');

  const standalone = merged.find((i) => i.id === 'pat_standalone')!;
  assert.equal(standalone.driverName, 'Kasun Perera');
  assert.equal(standalone.status, 'DISPATCHED');
  assert.equal(standalone.driverStatus, 'EN_ROUTE');
  assert.equal(standalone.sourceCollection, 'patients');

  assert.equal(getDriverProgressStepIndex('DISPATCHED'), 0);
  assert.equal(getDriverProgressStepIndex('EN_ROUTE'), 1);
  assert.equal(getDriverProgressStepIndex('ARRIVED'), 2);
  assert.equal(getDriverProgressStepIndex('COMPLETED'), 3);
  assert.equal(getDriverProgressStepIndex(null), -1);
});

test('mergeAmbulanceSources combines live Module 4 and ER fleet units with live precedence', () => {
  const m4Unit = normalizeAmbulanceDoc(
    '1990-A1',
    {
      unitId: '1990-A1',
      driverName: 'Live Driver A1',
      status: 'IN_TRIP',
      lat: 6.95,
      lng: 79.87,
    },
    'module4'
  );
  const erUnitOverlap = normalizeAmbulanceDoc(
    '1990-A1',
    {
      ambulanceId: '1990-A1',
      unitNumber: '1990-A1',
      driverName: 'Seeded Driver A1',
      status: 'FREE',
      gps: { lat: 6.92, lng: 79.86 },
    },
    'er'
  );
  const erUnitOnly = normalizeAmbulanceDoc(
    '1990-B4',
    {
      ambulanceId: '1990-B4',
      unitNumber: '1990-B4',
      driverName: 'ER Driver B4',
      status: 'FREE',
      gps: { lat: 7.07, lng: 79.89 },
    },
    'er'
  );

  const merged = mergeAmbulanceSources([m4Unit], [erUnitOverlap, erUnitOnly]);
  assert.equal(merged.length, 2);
  const a1 = merged.find((u) => u.ambulanceId === '1990-A1')!;
  const b4 = merged.find((u) => u.ambulanceId === '1990-B4')!;
  assert.equal(a1.driverName, 'Live Driver A1');
  assert.equal(a1.sourceDb, 'module4');
  assert.equal(a1.status, 'IN_TRIP');
  assert.equal(b4.driverName, 'ER Driver B4');
  assert.equal(b4.sourceDb, 'er');
});

test('DEMO_FLEET_AMBULANCES uses Module 4 unitId doc IDs around Colombo, Ja-Ela, and Gampaha', () => {
  assert.equal(DEMO_FLEET_AMBULANCES.length, 3);
  assert.deepEqual(
    DEMO_FLEET_AMBULANCES.map((u) => u.ambulanceId),
    ['1990-A1', '1990-B4', '1990-C2']
  );
  for (const unit of DEMO_FLEET_AMBULANCES) {
    assert.equal(unit.status, 'FREE');
    assert.equal(unit.unitId, unit.ambulanceId);
    assert.equal(unit.assignedEmergencyId, null);
    assert.ok(unit.gps.lat >= 6.8 && unit.gps.lat <= 7.2);
    assert.ok(unit.gps.lng >= 79.8 && unit.gps.lng <= 80.1);
  }
});
