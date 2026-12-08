import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTO_DISPATCH_COUNTDOWN_SEC,
  computeAutoDispatchRemainingSec,
  formatCountdownMmSs,
  getInitialCountdownStartMs,
  parseDataUrlImage,
  pickNextWaitingIncidentForAmbulance,
  selectAutoDispatchTarget,
  type AutoDispatchIncidentState,
} from './autoDispatch';
import type { AmbulanceDoc, EmergencyIncident } from './types';

function makeIncident(overrides: Partial<EmergencyIncident> = {}): EmergencyIncident {
  return {
    id: 'em_1',
    driverId: 'uid_1',
    driverName: 'Kamal Silva',
    snapshotBase64: '',
    lat: 6.9271,
    lng: 79.8612,
    bloodType: 'O+',
    allergies: 'None',
    conditions: 'None',
    emergencyContact: '+94 77 123 4567',
    triageBrief: 'Highway crash, driver unresponsive',
    status: 'CRITICAL',
    hospitalEta: null,
    etaMinutes: 0,
    timestampMs: 1_750_000_000_000,
    ...overrides,
  };
}

function makeAmbulance(overrides: Partial<AmbulanceDoc> = {}): AmbulanceDoc {
  return {
    ambulanceId: '1990-A1',
    unitId: '1990-A1',
    unitNumber: '1990-A1',
    userId: 'driver_uid_1',
    driverName: 'Saman Kumara',
    status: 'FREE',
    gps: { lat: 6.935, lng: 79.865 },
    assignedEmergencyId: null,
    ...overrides,
  };
}

test('parseDataUrlImage extracts valid JPEG/PNG/WebP data URLs and rejects invalid payloads', () => {
  const sampleBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const png = parseDataUrlImage(`data:image/png;base64,${sampleBase64}`);
  assert.deepEqual(png, { mimeType: 'image/png', data: sampleBase64 });

  const jpg = parseDataUrlImage(`data:image/jpg;base64,${sampleBase64}`);
  assert.deepEqual(jpg, { mimeType: 'image/jpeg', data: sampleBase64 });

  assert.equal(parseDataUrlImage(''), null);
  assert.equal(parseDataUrlImage('data:text/html;base64,PHNjcmlwdD4='), null);
  assert.equal(parseDataUrlImage('https://example.com/photo.jpg'), null);
  assert.equal(parseDataUrlImage('data:image/png;base64,short'), null);
});

test('120-second countdown math counts down cleanly from 02:00 to 00:00', () => {
  assert.equal(AUTO_DISPATCH_COUNTDOWN_SEC, 120);
  const start = 1_750_000_000_000;

  assert.equal(computeAutoDispatchRemainingSec(start, 0), 120);
  assert.equal(computeAutoDispatchRemainingSec(start, start), 120);
  assert.equal(computeAutoDispatchRemainingSec(start, start + 30_000), 90);
  assert.equal(computeAutoDispatchRemainingSec(start, start + 119_500), 1);
  assert.equal(computeAutoDispatchRemainingSec(start, start + 120_000), 0);
  assert.equal(computeAutoDispatchRemainingSec(start, start + 240_000), 0);

  assert.equal(formatCountdownMmSs(120), '02:00');
  assert.equal(formatCountdownMmSs(65), '01:05');
  assert.equal(formatCountdownMmSs(9), '00:09');
  assert.equal(formatCountdownMmSs(0), '00:00');
  assert.equal(formatCountdownMmSs(-5), '00:00');
});

test('getInitialCountdownStartMs preserves fresh arrival timestamps and gives old records a full 120s window', () => {
  const detectedAt = 1_750_000_200_000;
  // Arrived 25s ago -> keep true timestamp so 95s remain
  const freshArrival = detectedAt - 25_000;
  assert.equal(getInitialCountdownStartMs(freshArrival, detectedAt), freshArrival);

  // Already 10 minutes old when console opened -> start fresh 120s window at detectedAt
  const staleArrival = detectedAt - 600_000;
  assert.equal(getInitialCountdownStartMs(staleArrival, detectedAt), detectedAt);
});

test('selectAutoDispatchTarget selects nearest FREE unit, skips in-flight units, and returns null when none online', () => {
  const incident = makeIncident({ lat: 6.9271, lng: 79.8612 });
  const near = makeAmbulance({
    ambulanceId: '1990-NEAR',
    unitNumber: '1990-NEAR',
    gps: { lat: 6.93, lng: 79.862 },
    status: 'FREE',
  });
  const far = makeAmbulance({
    ambulanceId: '1990-FAR',
    unitNumber: '1990-FAR',
    gps: { lat: 7.05, lng: 79.95 },
    status: 'FREE',
  });
  const busy = makeAmbulance({
    ambulanceId: '1990-BUSY',
    unitNumber: '1990-BUSY',
    gps: { lat: 6.9271, lng: 79.8612 },
    status: 'IN_TRIP',
  });

  // Picks nearest FREE unit (ignores busy)
  const firstPick = selectAutoDispatchTarget(incident, [busy, far, near]);
  assert.ok(firstPick !== null);
  assert.equal(firstPick.ambulance.ambulanceId, '1990-NEAR');

  // Respects Gemini preferred FREE unit & ETA if valid
  const geminiPick = selectAutoDispatchTarget(
    incident,
    [busy, far, near],
    undefined,
    '1990-FAR',
    '11 min'
  );
  assert.ok(geminiPick !== null);
  assert.equal(geminiPick.ambulance.ambulanceId, '1990-FAR');
  assert.equal(geminiPick.estimatedEta, '11 min');

  // Skips in-flight unit to avoid double dispatch
  const secondPick = selectAutoDispatchTarget(
    incident,
    [busy, far, near],
    new Set(['1990-NEAR'])
  );
  assert.ok(secondPick !== null);
  assert.equal(secondPick.ambulance.ambulanceId, '1990-FAR');

  // Returns null when no FREE units are online (triggers WAITING_FOR_AMBULANCE)
  const noneOnline = selectAutoDispatchTarget(incident, [busy]);
  assert.equal(noneOnline, null);
});

test('pickNextWaitingIncidentForAmbulance pairs oldest WAITING_FOR_AMBULANCE incident as soon as a FREE ambulance comes online', () => {
  const older = makeIncident({ id: 'em_older', timestampMs: 1_750_000_000_000 });
  const newer = makeIncident({ id: 'em_newer', timestampMs: 1_750_000_060_000 });
  const counting = makeIncident({ id: 'em_counting', timestampMs: 1_749_999_000_000 });

  const states: Record<string, AutoDispatchIncidentState> = {
    em_older: {
      phase: 'WAITING_FOR_AMBULANCE',
      countdownStartMs: 1_750_000_000_000,
      verification: null,
      dispatchedUnitNumber: null,
      dispatchedEta: null,
      errorMessage: null,
    },
    em_newer: {
      phase: 'WAITING_FOR_AMBULANCE',
      countdownStartMs: 1_750_000_060_000,
      verification: null,
      dispatchedUnitNumber: null,
      dispatchedEta: null,
      errorMessage: null,
    },
    em_counting: {
      phase: 'COUNTING_DOWN',
      countdownStartMs: 1_749_999_000_000,
      verification: null,
      dispatchedUnitNumber: null,
      dispatchedEta: null,
      errorMessage: null,
    },
  };

  // While 0 ambulances are online, nothing is dispatched
  assert.equal(
    pickNextWaitingIncidentForAmbulance([newer, older, counting], states, []),
    null
  );

  // The moment 1990-LIVE comes online as FREE, oldest waiting incident (em_older) is matched immediately
  const onlineUnit = makeAmbulance({
    ambulanceId: '1990-LIVE',
    unitNumber: '1990-LIVE',
    status: 'FREE',
  });
  const match = pickNextWaitingIncidentForAmbulance(
    [newer, older, counting],
    states,
    [onlineUnit]
  );
  assert.ok(match !== null);
  assert.equal(match.incident.id, 'em_older');
  assert.equal(match.target.ambulance.ambulanceId, '1990-LIVE');

  // If em_older is already in-flight, next waiting incident (em_newer) is picked when a second unit appears
  const matchSecond = pickNextWaitingIncidentForAmbulance(
    [newer, older, counting],
    states,
    [onlineUnit],
    new Set(['em_older'])
  );
  assert.ok(matchSecond !== null);
  assert.equal(matchSecond.incident.id, 'em_newer');
});
