import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIncidentCsv,
  calculateDistanceKm,
  canTransitionStatus,
  clampString,
  computeDashboardKpis,
  estimateEtaMinutes,
  filterAndSortIncidents,
  findNearestAvailableAmbulance,
  findRecommendedHospital,
  formatHospitalEta,
  isValidDocumentId,
  normalizeEmergencyDoc,
  parseEtaMinutes,
  sanitizeSnapshotBase64,
} from './dispatch-logic';
import type { AmbulanceDoc, EmergencyIncident, HospitalFacility } from './types';

const TEST_AMBULANCES: AmbulanceDoc[] = [
  {
    ambulanceId: 'amb_1',
    unitNumber: '1990-A1',
    driverName: 'EMT A',
    status: 'FREE',
    gps: { lat: 6.915, lng: 79.863 },
    assignedEmergencyId: null,
    updatedAtMs: 1700000000000,
  },
  {
    ambulanceId: 'amb_2',
    unitNumber: '1990-B4',
    driverName: 'EMT B',
    status: 'ON_TRIP',
    gps: { lat: 6.901, lng: 79.861 },
    assignedEmergencyId: 'em_1',
    updatedAtMs: 1700000000000,
  },
  {
    ambulanceId: 'amb_3',
    unitNumber: '1990-C2',
    driverName: 'EMT C',
    status: 'FREE',
    gps: { lat: 6.865, lng: 79.876 },
    assignedEmergencyId: null,
    updatedAtMs: 1700000000000,
  },
];

const TEST_HOSPITALS: HospitalFacility[] = [
  {
    id: 'hosp_1',
    name: 'Hospital A',
    code: 'HA',
    district: 'Colombo',
    traumaBaysAvailable: 3,
    traumaBaysTotal: 6,
    icuBedsAvailable: 2,
    bloodBankStatus: 'optimal',
    lat: 6.9187,
    lng: 79.8687,
    updatedAtMs: 1700000000000,
  },
  {
    id: 'hosp_2',
    name: 'Hospital B',
    code: 'HB',
    district: 'Colombo',
    traumaBaysAvailable: 0,
    traumaBaysTotal: 4,
    icuBedsAvailable: 1,
    bloodBankStatus: 'low_o_neg',
    lat: 6.901,
    lng: 79.861,
    updatedAtMs: 1700000000000,
  },
];

test('normalizeEmergencyDoc maps exact Module 1 Driver Webapp document schema', () => {
  const normalized = normalizeEmergencyDoc('em_1732700000000_abc123', {
    driverId: 'uid_driver_42',
    driverName: 'Alex Mercer',
    snapshotBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    gps: { lat: 6.9271, lng: 79.8612 },
    medicalProfile: {
      name: 'Alex Mercer',
      bloodType: 'O+',
      allergies: 'Penicillin',
      conditions: 'None reported',
      emergencyContact: '+1 555 0199',
    },
    triageBrief: 'High-impact front collision detected. Immediate trauma assessment advised.',
    timestamp: { toMillis: () => 1732700000000 },
    status: 'CRITICAL',
    hospitalEta: null,
  });

  assert.equal(normalized.id, 'em_1732700000000_abc123');
  assert.equal(normalized.driverId, 'uid_driver_42');
  assert.equal(normalized.driverName, 'Alex Mercer');
  assert.equal(normalized.lat, 6.9271);
  assert.equal(normalized.lng, 79.8612);
  assert.equal(normalized.bloodType, 'O+');
  assert.equal(normalized.allergies, 'Penicillin');
  assert.equal(normalized.conditions, 'None reported');
  assert.equal(normalized.emergencyContact, '+1 555 0199');
  assert.equal(normalized.snapshotBase64, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
  assert.equal(normalized.status, 'CRITICAL');
  assert.equal(normalized.hospitalEta, null);
  assert.equal(normalized.etaMinutes, 0);
  assert.equal(normalized.timestampMs, 1732700000000);
});

test('sanitizeSnapshotBase64 blocks XSS/non-image URIs and oversized strings', () => {
  assert.equal(sanitizeSnapshotBase64('javascript:alert(1)'), '');
  assert.equal(sanitizeSnapshotBase64('data:image/svg+xml;base64,PHN2Zz4='), '');
  assert.equal(
    sanitizeSnapshotBase64('data:image/jpeg;base64,' + 'A'.repeat(200001)),
    ''
  );
  assert.equal(
    sanitizeSnapshotBase64('data:image/png;base64,iVBORw0KGgo='),
    'data:image/png;base64,iVBORw0KGgo='
  );
});

test('formatHospitalEta and parseEtaMinutes obey Module 1 1..40 char contract', () => {
  assert.equal(formatHospitalEta(4), '4 mins');
  assert.equal(formatHospitalEta(1), '1 min');
  assert.equal(formatHospitalEta('  6 mins  '), '6 mins');
  assert.equal(formatHospitalEta(''), '5 mins');
  assert.equal(formatHospitalEta('x'.repeat(60)).length, 40);
  assert.equal(parseEtaMinutes('4 mins'), 4);
  assert.equal(parseEtaMinutes('ETA 12m'), 12);
  assert.equal(parseEtaMinutes(null), 0);
});

test('calculateDistanceKm and estimateEtaMinutes return realistic distances', () => {
  const dist = calculateDistanceKm(6.9187, 79.8687, 6.8685, 79.8768);
  assert.ok(dist > 4.5 && dist < 7.0, `Expected ~5.6km, got ${dist}`);
  assert.equal(estimateEtaMinutes(0), 2);
  assert.ok(estimateEtaMinutes(5.6) >= 7 && estimateEtaMinutes(5.6) <= 10);
});

test('findNearestAvailableAmbulance picks closest FREE unit and ignores ON_TRIP ones', () => {
  const rec = findNearestAvailableAmbulance(6.901, 79.861, TEST_AMBULANCES);
  assert.ok(rec !== null);
  assert.equal(rec.unit.ambulanceId, 'amb_1');
});

test('findRecommendedHospital prefers closest hospital with open trauma bays', () => {
  const rec = findRecommendedHospital(6.901, 79.861, TEST_HOSPITALS);
  assert.ok(rec !== null);
  assert.equal(rec.hospital.id, 'hosp_1');
});

test('canTransitionStatus enforces Module 1 CRITICAL -> DISPATCHED -> RESOLVED lifecycle', () => {
  assert.equal(canTransitionStatus('CRITICAL', 'DISPATCHED'), true);
  assert.equal(canTransitionStatus('CRITICAL', 'RESOLVED'), true);
  assert.equal(canTransitionStatus('DISPATCHED', 'RESOLVED'), true);
  assert.equal(canTransitionStatus('DISPATCHED', 'CRITICAL'), false);
  assert.equal(canTransitionStatus('RESOLVED', 'CRITICAL', false), false);
  assert.equal(canTransitionStatus('RESOLVED', 'CRITICAL', true), true);
});

test('isValidDocumentId and clampString defend against ID poisoning and bloat', () => {
  assert.equal(isValidDocumentId('em_1732700000000_abc123'), true);
  assert.equal(isValidDocumentId('../admin/hack'), false);
  assert.equal(isValidDocumentId('a'.repeat(129)), false);
  assert.equal(clampString('  hello world  ', 5), 'hello');
});

test('filterAndSortIncidents, computeDashboardKpis, and buildIncidentCsv work with Module 1 incidents', () => {
  const list: EmergencyIncident[] = [
    normalizeEmergencyDoc('em_resolved', {
      driverId: 'u1',
      driverName: 'Driver One',
      gps: { lat: 6.9, lng: 79.8 },
      medicalProfile: { name: 'Driver One', bloodType: 'A+', allergies: 'None', conditions: 'None', emergencyContact: '111' },
      triageBrief: 'Minor',
      timestamp: 1000,
      status: 'RESOLVED',
      hospitalEta: '6 mins',
    }),
    normalizeEmergencyDoc('em_critical', {
      driverId: 'u2',
      driverName: 'Driver Two',
      gps: { lat: 6.92, lng: 79.86 },
      medicalProfile: { name: 'Driver Two', bloodType: 'O-', allergies: 'Penicillin', conditions: 'Asthma', emergencyContact: '222' },
      triageBrief: 'Severe impact',
      timestamp: 3000,
      status: 'CRITICAL',
      hospitalEta: null,
    }),
    normalizeEmergencyDoc('em_dispatched', {
      driverId: 'u3',
      driverName: 'Driver Three',
      gps: { lat: 6.91, lng: 79.87 },
      medicalProfile: { name: 'Driver Three', bloodType: 'B+', allergies: 'None', conditions: 'None', emergencyContact: '333' },
      triageBrief: 'Moderate',
      timestamp: 2000,
      status: 'DISPATCHED',
      hospitalEta: '4 mins',
    }),
  ];

  const sorted = filterAndSortIncidents(list, 'all', '');
  assert.deepEqual(
    sorted.map((i) => i.id),
    ['em_critical', 'em_dispatched', 'em_resolved']
  );

  const searchHit = filterAndSortIncidents(list, 'all', 'o-');
  assert.equal(searchHit.length, 1);
  assert.equal(searchHit[0].id, 'em_critical');

  const kpis = computeDashboardKpis(list, TEST_AMBULANCES, TEST_HOSPITALS);
  assert.equal(kpis.criticalCount, 1);
  assert.equal(kpis.dispatchedCount, 1);
  assert.equal(kpis.resolvedCount, 1);
  assert.equal(kpis.avgResponseMin, 4);
  assert.equal(kpis.freeAmbulanceCount, 2);
  assert.equal(kpis.onTripAmbulanceCount, 1);

  const emptyKpis = computeDashboardKpis([], [], []);
  assert.equal(emptyKpis.criticalCount, 0);
  assert.equal(emptyKpis.avgResponseMin, 0);
  assert.equal(emptyKpis.freeAmbulanceCount, 0);
  assert.equal(emptyKpis.onTripAmbulanceCount, 0);

  const csv = buildIncidentCsv(sorted);
  assert.ok(csv.includes('em_critical,CRITICAL,Driver Two,O-'));
});
