'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ambulance,
  CheckCircle2,
  LogIn,
  LogOut,
  ShieldPlus,
  Siren,
  Truck,
} from 'lucide-react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  dispatchDb,
  googleProvider,
  logFirestoreError,
  OperationType,
  testConnection,
} from '@/lib/firebase';
import {
  dispatchPatientToModule4,
  resolveIncidentAcrossModules,
  type DispatchOutcome,
} from '@/lib/module4Dispatch';
import type {
  AmbulanceDoc,
  AmbulanceStatus,
  BloodBankStatus,
  ConsoleTab,
  DispatchAuditLog,
  EmergencyIncident,
  ErPrepChecklist,
  HospitalFacility,
  Module4PatientDoc,
  StatusFilter,
} from '@/lib/types';
import {
  canTransitionStatus,
  computeDashboardKpis,
  filterAndSortIncidents,
  formatHospitalEta,
  isValidDocumentId,
  normalizeEmergencyDoc,
} from '@/lib/dispatch-logic';
import {
  DEMO_FLEET_AMBULANCES,
  broadcastFleetSync,
  formatAllocatedHospitalEta,
  mergeAmbulanceSources,
  mergeIncidentsWithModule4Patients,
  normalizeAmbulanceDoc,
  normalizeModule4PatientDoc,
} from '@/lib/fleetUtils';
import { IncidentQueue } from './IncidentQueue';
import { IncidentCommandPanel } from './IncidentCommandPanel';
import { FleetView } from './FleetView';
import { HospitalsView } from './HospitalsView';
import { DispatchLogView } from './DispatchLogView';
import { DispatchAllocationModal } from './DispatchAllocationModal';

const DEFAULT_ER_PREP: ErPrepChecklist = {
  erBayReserved: false,
  bloodCrossMatch: false,
  surgeryStandby: false,
  iceNotified: false,
};

function playAlertChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.setValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.4);
  } catch {
    // Browser autoplay guard or unsupported audio context
  }
}

function parseTimestampMs(value: unknown): number {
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

export function PulseShieldConsole({
  googleMapsApiKey = '',
}: {
  googleMapsApiKey?: string;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ConsoleTab>('queue');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [busyAction, setBusyAction] = useState(false);
  const [seedingFleet, setSeedingFleet] = useState(false);
  const [nowMs, setNowMs] = useState<number>(0);

  const [rawEmergencies, setRawEmergencies] = useState<EmergencyIncident[]>([]);
  const [module4Patients, setModule4Patients] = useState<Module4PatientDoc[]>(
    []
  );
  const [module4Ambulances, setModule4Ambulances] = useState<AmbulanceDoc[]>(
    []
  );
  const [erAmbulances, setErAmbulances] = useState<AmbulanceDoc[]>([]);
  const [hospitals, setHospitals] = useState<HospitalFacility[]>([]);
  const [logs, setLogs] = useState<DispatchAuditLog[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [dispatchModalIncidentId, setDispatchModalIncidentId] = useState<
    string | null
  >(null);
  const [erPrepMap, setErPrepMap] = useState<Record<string, ErPrepChecklist>>(
    {}
  );

  const prevCriticalIdsRef = useRef<Set<string>>(new Set());
  const initialEmergenciesLoadedRef = useRef(false);

  const incidents = useMemo(
    () => mergeIncidentsWithModule4Patients(rawEmergencies, module4Patients),
    [rawEmergencies, module4Patients]
  );

  const ambulances = useMemo(
    () => mergeAmbulanceSources(module4Ambulances, erAmbulances),
    [module4Ambulances, erAmbulances]
  );

  // Client-only 1-second clock for live elapsed timers
  useEffect(() => {
    const tick = () => setNowMs(Date.now());
    const t0 = window.setTimeout(tick, 0);
    const id = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(t0);
      window.clearInterval(id);
    };
  }, []);

  // Validate Firestore connectivity & watch Firebase Auth state
  useEffect(() => {
    void testConnection();
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      setAuthError(null);
      setActionError(null);
      if (!currentUser) {
        setRawEmergencies([]);
        setModule4Patients([]);
        setModule4Ambulances([]);
        setErAmbulances([]);
        setHospitals([]);
        setLogs([]);
        setSelectedId('');
        setErPrepMap({});
        prevCriticalIdsRef.current = new Set();
        initialEmergenciesLoadedRef.current = false;
      }
    });
    return () => unsub();
  }, []);

  // Real-time Firestore listeners (attached ONLY when authenticated)
  useEffect(() => {
    if (!authReady || !user) return;

    const unsubEmergencies = onSnapshot(
      collection(db, 'emergencies'),
      (snap) => {
        const list = snap.docs.map((d) =>
          normalizeEmergencyDoc(d.id, d.data() as Record<string, unknown>)
        );

        const currentCritIds = new Set(
          list.filter((e) => e.status === 'CRITICAL').map((e) => e.id)
        );
        if (initialEmergenciesLoadedRef.current) {
          let hasNewCritical = false;
          currentCritIds.forEach((cid) => {
            if (!prevCriticalIdsRef.current.has(cid)) {
              hasNewCritical = true;
            }
          });
          if (hasNewCritical && soundEnabled) {
            playAlertChime();
          }
        }
        initialEmergenciesLoadedRef.current = true;
        prevCriticalIdsRef.current = currentCritIds;

        setRawEmergencies(list);
        setActionError((curr) =>
          curr === 'Unable to sync emergencies right now.' ? null : curr
        );
      },
      (error) => {
        logFirestoreError(error, OperationType.LIST, 'emergencies');
        setActionError('Unable to sync emergencies right now.');
      }
    );

    // Module 4 live ambulance locations: dispatchDb/ambulances/{unitId}
    const unsubModule4Ambulances = onSnapshot(
      collection(dispatchDb, 'ambulances'),
      (snap) => {
        const units: AmbulanceDoc[] = snap.docs.map((d) =>
          normalizeAmbulanceDoc(
            d.id,
            d.data() as Record<string, unknown>,
            'module4'
          )
        );
        setModule4Ambulances(units);
      },
      () => {
        // Non-blocking: other signed-in operators still control Module 2 ER fleet
        setModule4Ambulances([]);
      }
    );

    // Module 2 ER fleet ambulances: db/ambulances/{ambulanceId}
    const unsubErAmbulances = onSnapshot(
      collection(db, 'ambulances'),
      (snap) => {
        const units: AmbulanceDoc[] = snap.docs.map((d) =>
          normalizeAmbulanceDoc(d.id, d.data() as Record<string, unknown>, 'er')
        );
        setErAmbulances(units);
      },
      () => {
        setErAmbulances([]);
      }
    );

    // Module 4 live patient dispatch progress: dispatchDb/patients/{patientId}
    const unsubPatients = onSnapshot(
      collection(dispatchDb, 'patients'),
      (snap) => {
        const list: Module4PatientDoc[] = snap.docs.map((d) =>
          normalizeModule4PatientDoc(d.id, d.data() as Record<string, unknown>)
        );
        setModule4Patients(list);
      },
      () => {
        setModule4Patients([]);
      }
    );

    const unsubHospitals = onSnapshot(
      collection(db, 'hospitals'),
      (snap) => {
        const list: HospitalFacility[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data.name ?? d.id),
            code: String(data.code ?? 'ER'),
            district: String(data.district ?? ''),
            traumaBaysAvailable: Number(data.traumaBaysAvailable ?? 0),
            traumaBaysTotal: Number(data.traumaBaysTotal ?? 0),
            icuBedsAvailable: Number(data.icuBedsAvailable ?? 0),
            bloodBankStatus:
              (data.bloodBankStatus as BloodBankStatus) || 'optimal',
            lat: Number(data.lat ?? 0),
            lng: Number(data.lng ?? 0),
            updatedAtMs: parseTimestampMs(data.updatedAt),
          };
        });
        setHospitals(list);
      },
      () => {
        setHospitals([]);
      }
    );

    const unsubLogs = onSnapshot(
      collection(db, 'dispatchLogs'),
      (snap) => {
        const list: DispatchAuditLog[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              emergencyId: String(data.emergencyId ?? ''),
              action: String(data.action ?? 'UPDATE'),
              actorUid: String(data.actorUid ?? ''),
              actorEmail: String(data.actorEmail ?? ''),
              summary: String(data.summary ?? ''),
              createdAtMs: parseTimestampMs(data.createdAt),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setLogs(list);
      },
      () => {
        setLogs([]);
      }
    );

    return () => {
      unsubEmergencies();
      unsubModule4Ambulances();
      unsubErAmbulances();
      unsubPatients();
      unsubHospitals();
      unsubLogs();
    };
  }, [authReady, user, soundEnabled]);

  const showNotice = useCallback((msg: string) => {
    setSyncNotice(msg);
    window.setTimeout(() => {
      setSyncNotice((curr) => (curr === msg ? null : curr));
    }, 3000);
  }, []);

  const handleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      const msg = error instanceof Error ? error.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Sign-in failed');
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    try {
      await signOut(auth);
    } finally {
      setAuthBusy(false);
    }
  };

  const appendAuditLog = useCallback(
    async (emergencyId: string, action: string, summary: string) => {
      if (!user) return;
      const logId = `log_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
      await setDoc(doc(db, 'dispatchLogs', logId), {
        emergencyId,
        action: action.slice(0, 64),
        actorUid: user.uid,
        actorEmail: (user.email || 'dispatcher').slice(0, 120),
        summary: summary.slice(0, 200),
        createdAt: serverTimestamp(),
      }).catch(() => undefined);
    },
    [user]
  );

  /**
   * Seeds 3 realistic FREE 1990 ambulances around Colombo / Ja-Ela / Gampaha
   * into Module 2's ER database (accessible to any signed-in operator) and
   * mirrors them to Module 4's database when permitted.
   */
  const handleSeedDemoFleet = async () => {
    setSeedingFleet(true);
    setActionError(null);
    try {
      if (user) {
        const erBatch = writeBatch(db);
        for (const unit of DEMO_FLEET_AMBULANCES) {
          const unitId = unit.unitId || unit.ambulanceId;
          erBatch.set(doc(db, 'ambulances', unitId), {
            ambulanceId: unitId,
            unitNumber: unit.unitNumber,
            driverName: unit.driverName,
            status: 'FREE',
            gps: { lat: unit.gps.lat, lng: unit.gps.lng },
            assignedEmergencyId: null,
            activePatientId: null,
            hasUnreadDispatch: false,
            assignedMission: null,
            updatedAt: serverTimestamp(),
          });
        }
        await erBatch.commit();

        // Best-effort mirror to Module 4 database when allowed by Module 4 rules
        const m4Batch = writeBatch(dispatchDb);
        for (const unit of DEMO_FLEET_AMBULANCES) {
          const unitId = unit.unitId || unit.ambulanceId;
          m4Batch.set(
            doc(dispatchDb, 'ambulances', unitId),
            {
              unitId,
              userId: user.uid,
              driverName: unit.driverName,
              status: 'FREE',
              lat: unit.gps.lat,
              lng: unit.gps.lng,
              activePatientId: null,
              hasUnreadDispatch: false,
              assignedMission: null,
              lastUpdated: serverTimestamp(),
            },
            { merge: true }
          );
        }
        await m4Batch.commit().catch(() => undefined);
      } else {
        setErAmbulances(
          DEMO_FLEET_AMBULANCES.map((u) => ({
            ...u,
            sourceDb: 'er',
            updatedAtMs: Date.now(),
          }))
        );
      }
      broadcastFleetSync({ type: 'FLEET_SEEDED', timestamp: Date.now() });
      showNotice('3 FREE 1990 units seeded');
    } catch (error) {
      logFirestoreError(error, OperationType.WRITE, 'ambulances');
      setErAmbulances((prev) => {
        const existingIds = new Set(prev.map((u) => u.ambulanceId));
        const additions = DEMO_FLEET_AMBULANCES.filter(
          (u) => !existingIds.has(u.ambulanceId)
        ).map((u) => ({
          ...u,
          sourceDb: 'er' as const,
          updatedAtMs: Date.now(),
        }));
        return additions.length > 0 ? [...prev, ...additions] : prev;
      });
      broadcastFleetSync({ type: 'FLEET_SEEDED', timestamp: Date.now() });
      showNotice('Demo fleet ready');
    } finally {
      setSeedingFleet(false);
    }
  };

  /**
   * 1-Click Atomic Allocation (also used by Quick Allocate button):
   * Syncs Module 4 database when permitted and always updates Module 2 ER state.
   */
  const handleAllocateToDriver = async (
    incidentId: string,
    ambulance: AmbulanceDoc,
    estimatedEta: string
  ) => {
    if (!user) return;
    const inc = incidents.find((i) => i.id === incidentId);
    if (!inc || !canTransitionStatus(inc.status, 'DISPATCHED')) return;

    const formattedEta = formatAllocatedHospitalEta(
      estimatedEta,
      ambulance.unitNumber
    );
    const summary = `Dispatch Completed — Assigned to ${ambulance.unitNumber}`;

    setBusyAction(true);
    setActionError(null);
    try {
      const outcome = await dispatchPatientToModule4(
        inc,
        ambulance,
        formattedEta
      );
      await appendAuditLog(incidentId, 'DISPATCHED', summary);
      if (ambulance.sourceDb === 'er') {
        showNotice(`${summary} (ER demo unit)`);
        setActionError(
          `${ambulance.unitNumber} is a local ER demo unit. Select a "Live App" ambulance to notify the 1990 Driver App.`
        );
      } else if (!outcome.ambulanceNotified) {
        showNotice(`${summary} (ER synced only)`);
        setActionError(
          `ER updated, but Module 4 Driver App was NOT notified (${
            outcome.module4Error || 'permission denied in Module 4 database'
          }).`
        );
      } else if (outcome.module4Error) {
        showNotice(`Driver Notified — ${ambulance.unitNumber}`);
        setActionError(
          `Ambulance notified, but patient sync had a Module 4 rule error (${outcome.module4Error}).`
        );
      } else {
        showNotice(`Driver Notified — Assigned to ${ambulance.unitNumber}`);
      }
    } catch (error) {
      logFirestoreError(error, OperationType.UPDATE, `patients/${incidentId}`);
      setActionError(
        `Unable to complete dispatch for ${ambulance.unitNumber}: ${
          error instanceof Error ? error.message : 'permission denied'
        }`
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleModalDispatchCompleted = async (
    incidentId: string,
    ambulance: AmbulanceDoc,
    formattedEta: string,
    outcome: DispatchOutcome
  ) => {
    setDispatchModalIncidentId(null);
    if (ambulance.sourceDb === 'er') {
      showNotice(`Dispatched ${ambulance.unitNumber} (ER demo unit)`);
      setActionError(
        `${ambulance.unitNumber} is a local ER demo unit. Select a "Live App" ambulance to notify the 1990 Driver App.`
      );
    } else if (!outcome.ambulanceNotified) {
      showNotice(`ER Dispatched — ${ambulance.unitNumber} not notified`);
      setActionError(
        `ER updated, but Module 4 Driver App was NOT notified (${
          outcome.module4Error || 'permission denied in Module 4 database'
        }).`
      );
    } else if (outcome.module4Error) {
      showNotice(`Driver Notified — ${ambulance.unitNumber}`);
      setActionError(
        `Ambulance notified, but patient sync had a Module 4 rule error (${outcome.module4Error}).`
      );
    } else {
      showNotice(`Driver Notified — Assigned to ${ambulance.unitNumber}`);
    }
    await appendAuditLog(
      incidentId,
      'DISPATCHED',
      `${ambulance.unitNumber} allocated · ETA ${formattedEta}`
    );
  };

  /**
   * Manual ETA fallback dispatch when no FREE 1990 ambulance documents exist yet.
   */
  const handleManualDispatch = async (
    incidentId: string,
    hospitalEta: string
  ) => {
    if (!user) return;
    const inc = incidents.find((i) => i.id === incidentId);
    if (!inc || !canTransitionStatus(inc.status, 'DISPATCHED')) return;

    const cleanEta = formatHospitalEta(hospitalEta);
    setBusyAction(true);
    try {
      if (inc.sourceCollection === 'patients') {
        await setDoc(
          doc(dispatchDb, 'patients', incidentId),
          {
            status: 'DISPATCHED',
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        await updateDoc(doc(db, 'emergencies', incidentId), {
          status: 'DISPATCHED',
          hospitalEta: cleanEta,
        });
      }
      await appendAuditLog(incidentId, 'DISPATCHED', `Dispatched · ETA ${cleanEta}`);
      showNotice(`Dispatched · ETA ${cleanEta}`);
    } catch (error) {
      logFirestoreError(
        error,
        OperationType.UPDATE,
        inc.sourceCollection === 'patients'
          ? `patients/${incidentId}`
          : `emergencies/${incidentId}`
      );
      setActionError('Unable to dispatch incident. Please try again.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleUpdateEta = async (incidentId: string, hospitalEta: string) => {
    if (!user) return;
    const inc = incidents.find((i) => i.id === incidentId);
    const cleanEta = formatHospitalEta(hospitalEta);
    setBusyAction(true);
    setActionError(null);
    try {
      if (inc?.sourceCollection === 'patients') {
        await setDoc(
          doc(dispatchDb, 'patients', incidentId),
          {
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        await updateDoc(doc(db, 'emergencies', incidentId), {
          hospitalEta: cleanEta,
        });
      }
      await appendAuditLog(incidentId, 'ETA_UPDATE', `ETA ${cleanEta}`);
      showNotice(`ETA ${cleanEta}`);
    } catch (error) {
      logFirestoreError(
        error,
        OperationType.UPDATE,
        inc?.sourceCollection === 'patients'
          ? `patients/${incidentId}`
          : `emergencies/${incidentId}`
      );
      setActionError('Unable to update hospital ETA.');
    } finally {
      setBusyAction(false);
    }
  };

  /**
   * Marks emergency RESOLVED, syncs patients/{patientId} COMPLETED,
   * and frees any ambulance assigned to this emergency across both databases.
   */
  const handleResolve = async (incidentId: string) => {
    if (!user) return;
    const inc = incidents.find((i) => i.id === incidentId);
    if (!inc || !canTransitionStatus(inc.status, 'RESOLVED')) return;

    const assignedUnits = ambulances.filter(
      (a) =>
        a.assignedEmergencyId === incidentId ||
        a.activePatientId === incidentId
    );

    setBusyAction(true);
    setActionError(null);
    try {
      await resolveIncidentAcrossModules(inc, assignedUnits);

      await appendAuditLog(incidentId, 'RESOLVED', `${inc.driverName} resolved`);
      showNotice(
        assignedUnits.length > 0
          ? `Resolved · ${assignedUnits[0].unitNumber} FREE`
          : 'Resolved'
      );
    } catch (error) {
      logFirestoreError(
        error,
        OperationType.UPDATE,
        inc.sourceCollection === 'patients'
          ? `patients/${incidentId}`
          : `emergencies/${incidentId}`
      );
      setActionError('Unable to resolve incident.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleReopen = async (incidentId: string) => {
    if (!user) return;
    const inc = incidents.find((i) => i.id === incidentId);
    if (!inc || !canTransitionStatus(inc.status, 'CRITICAL', true)) return;

    setBusyAction(true);
    setActionError(null);
    try {
      if (inc.sourceCollection === 'patients') {
        await setDoc(
          doc(dispatchDb, 'patients', incidentId),
          {
            status: 'CRITICAL',
            assignedUnitId: null,
            assignedDriverUid: null,
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
      } else {
        await updateDoc(doc(db, 'emergencies', incidentId), {
          status: 'CRITICAL',
          hospitalEta: null,
        });
      }
      await appendAuditLog(incidentId, 'REOPENED', `${inc.driverName} reopened`);
      showNotice('Reopened');
    } catch (error) {
      logFirestoreError(
        error,
        OperationType.UPDATE,
        inc.sourceCollection === 'patients'
          ? `patients/${incidentId}`
          : `emergencies/${incidentId}`
      );
      setActionError('Unable to reopen incident.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteIncident = async (incidentId: string) => {
    if (!user || !isValidDocumentId(incidentId)) return;
    const inc = incidents.find((i) => i.id === incidentId);
    if (!inc || inc.status !== 'RESOLVED') return;

    setBusyAction(true);
    setActionError(null);
    try {
      if (inc.sourceCollection === 'patients') {
        await deleteDoc(doc(dispatchDb, 'patients', incidentId));
      } else {
        await deleteDoc(doc(db, 'emergencies', incidentId));
      }
      setErPrepMap((prev) => {
        if (!(incidentId in prev)) return prev;
        const next = { ...prev };
        delete next[incidentId];
        return next;
      });
      showNotice('Deleted');
    } catch (error) {
      logFirestoreError(
        error,
        OperationType.DELETE,
        inc.sourceCollection === 'patients'
          ? `patients/${incidentId}`
          : `emergencies/${incidentId}`
      );
      setActionError('Unable to delete incident.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleClearResolved = async () => {
    if (!user) return;
    const resolved = incidents.filter(
      (i) => i.status === 'RESOLVED' && isValidDocumentId(i.id)
    );
    if (resolved.length === 0) return;

    setBusyAction(true);
    setActionError(null);
    try {
      const erResolved = resolved.filter(
        (i) => i.sourceCollection !== 'patients'
      );
      const m4Resolved = resolved.filter(
        (i) => i.sourceCollection === 'patients'
      );

      for (let i = 0; i < erResolved.length; i += 400) {
        const chunk = erResolved.slice(i, i + 400);
        const batch = writeBatch(db);
        for (const inc of chunk) {
          batch.delete(doc(db, 'emergencies', inc.id));
        }
        await batch.commit();
      }
      for (let i = 0; i < m4Resolved.length; i += 400) {
        const chunk = m4Resolved.slice(i, i + 400);
        const batch = writeBatch(dispatchDb);
        for (const inc of chunk) {
          batch.delete(doc(dispatchDb, 'patients', inc.id));
        }
        await batch.commit();
      }
      showNotice(`Cleared ${resolved.length}`);
    } catch (error) {
      logFirestoreError(error, OperationType.DELETE, 'emergencies');
      setActionError('Unable to clear resolved incidents.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleChecklist = (
    incidentId: string,
    field: keyof ErPrepChecklist,
    value: boolean
  ) => {
    setErPrepMap((prev) => ({
      ...prev,
      [incidentId]: {
        ...(prev[incidentId] ?? DEFAULT_ER_PREP),
        [field]: value,
      },
    }));
  };

  const handleUpdateAmbulanceStatus = async (
    ambulanceId: string,
    status: AmbulanceStatus
  ) => {
    if (!user) return;
    setActionError(null);
    const targetUnit = ambulances.find((a) => a.ambulanceId === ambulanceId);
    const normalizedStatus = status === 'ON_TRIP' ? 'IN_TRIP' : status;

    if (targetUnit?.sourceDb === 'er') {
      try {
        const erPayload: Record<string, unknown> = {
          status: normalizedStatus,
          updatedAt: serverTimestamp(),
        };
        if (normalizedStatus === 'FREE' || normalizedStatus === 'OFFLINE') {
          erPayload.assignedEmergencyId = null;
          erPayload.activePatientId = null;
          erPayload.hasUnreadDispatch = false;
          erPayload.assignedMission = null;
        }
        await updateDoc(doc(db, 'ambulances', ambulanceId), erPayload);
        broadcastFleetSync({
          type: 'STATUS_UPDATED',
          ambulanceId,
          timestamp: Date.now(),
        });
        showNotice(`${targetUnit.unitNumber} set to ${normalizedStatus}`);
      } catch (error) {
        logFirestoreError(error, OperationType.UPDATE, `ambulances/${ambulanceId}`);
        setActionError(`Unable to update ${targetUnit.unitNumber} status.`);
      }
      return;
    }

    // Live Module 4 unit in dispatchDb
    const m4Payload: Record<string, unknown> = {
      status: normalizedStatus,
      lastUpdated: serverTimestamp(),
    };
    if (normalizedStatus === 'FREE' || normalizedStatus === 'OFFLINE') {
      m4Payload.activePatientId = null;
      m4Payload.hasUnreadDispatch = false;
      m4Payload.assignedMission = null;
    }

    try {
      await updateDoc(doc(dispatchDb, 'ambulances', ambulanceId), m4Payload);
      broadcastFleetSync({
        type: 'STATUS_UPDATED',
        ambulanceId,
        timestamp: Date.now(),
      });
      showNotice(
        `${targetUnit?.unitNumber || ambulanceId} set to ${normalizedStatus}`
      );
    } catch {
      // Retry once with minimal status payload in case Module 4 rules forbid null mission resets
      try {
        await updateDoc(doc(dispatchDb, 'ambulances', ambulanceId), {
          status: normalizedStatus,
          lastUpdated: serverTimestamp(),
        });
        broadcastFleetSync({
          type: 'STATUS_UPDATED',
          ambulanceId,
          timestamp: Date.now(),
        });
        showNotice(
          `${targetUnit?.unitNumber || ambulanceId} set to ${normalizedStatus}`
        );
      } catch {
        setActionError(
          `Status on live driver unit ${
            targetUnit?.unitNumber || ambulanceId
          } is managed by the 1990 Driver App.`
        );
      }
    }
  };

  const handleAdjustTraumaBay = async (hospitalId: string, delta: number) => {
    if (!user) return;
    const hosp = hospitals.find((h) => h.id === hospitalId);
    if (!hosp) return;
    const nextAvail = Math.max(
      0,
      Math.min(hosp.traumaBaysTotal, hosp.traumaBaysAvailable + delta)
    );
    if (nextAvail === hosp.traumaBaysAvailable) return;

    setActionError(null);
    try {
      await updateDoc(doc(db, 'hospitals', hospitalId), {
        traumaBaysAvailable: nextAvail,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      logFirestoreError(error, OperationType.UPDATE, `hospitals/${hospitalId}`);
      setActionError(`Unable to update trauma bays for ${hosp.name}.`);
    }
  };

  const handleCycleBloodBank = async (
    hospitalId: string,
    nextStatus: BloodBankStatus
  ) => {
    if (!user) return;
    setActionError(null);
    try {
      await updateDoc(doc(db, 'hospitals', hospitalId), {
        bloodBankStatus: nextStatus,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      logFirestoreError(error, OperationType.UPDATE, `hospitals/${hospitalId}`);
      setActionError('Unable to update blood bank status.');
    }
  };

  const totalCounts = useMemo<Record<StatusFilter, number>>(
    () => ({
      all: incidents.length,
      CRITICAL: incidents.filter((i) => i.status === 'CRITICAL').length,
      DISPATCHED: incidents.filter((i) => i.status === 'DISPATCHED').length,
      RESOLVED: incidents.filter((i) => i.status === 'RESOLVED').length,
    }),
    [incidents]
  );

  const visibleIncidents = useMemo(
    () => filterAndSortIncidents(incidents, statusFilter, searchQuery),
    [incidents, statusFilter, searchQuery]
  );

  const selectedIncident = useMemo(
    () =>
      incidents.find((i) => i.id === selectedId) || visibleIncidents[0] || null,
    [incidents, selectedId, visibleIncidents]
  );

  const kpis = useMemo(
    () => computeDashboardKpis(incidents, ambulances, hospitals),
    [incidents, ambulances, hospitals]
  );

  const navItems: { id: ConsoleTab; label: string }[] = [
    { id: 'queue', label: 'Live Queue' },
    { id: 'fleet', label: '1990 Fleet' },
    { id: 'hospitals', label: 'Trauma Bays' },
    { id: 'logs', label: 'Dispatch Log' },
  ];

  const handleTabChange = (tab: ConsoleTab) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  };

  return (
    <div className="relative min-h-screen bg-[#F5F5F7] overflow-x-clip">
      {/* 3 Fixed Non-Interactive Ambient Radial Gradient Blobs */}
      <div
        aria-hidden="true"
        className="fixed -top-24 -left-24 h-[460px] w-[460px] rounded-full bg-blue-200/30 blur-3xl pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="fixed top-1/3 -right-24 h-[420px] w-[420px] rounded-full bg-sky-100/40 blur-3xl pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="fixed -bottom-24 left-1/3 h-[440px] w-[440px] rounded-full bg-indigo-100/25 blur-3xl pointer-events-none"
      />

      {!authReady ? (
        <main className="relative z-10 min-h-screen flex items-center justify-center p-6">
          <div className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl px-8 py-7 flex flex-col items-center gap-3">
            <span className="h-11 w-11 rounded-2xl bg-[#0071E3] text-white flex items-center justify-center shadow-lg shadow-blue-500/25">
              <ShieldPlus className="h-5 w-5" />
            </span>
            <span className="text-sm font-semibold text-[#1D1D1F]">
              PulseShield ER
            </span>
          </div>
        </main>
      ) : !user ? (
        <main className="relative z-10 min-h-screen flex items-center justify-center p-6">
          <section
            aria-label="ER Console Sign In"
            className="w-full max-w-sm bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-8 flex flex-col items-center text-center gap-5"
          >
            <span className="h-14 w-14 rounded-2xl bg-[#0071E3] text-white flex items-center justify-center shadow-lg shadow-blue-500/25">
              <ShieldPlus className="h-7 w-7" />
            </span>

            <div className="space-y-1">
              <h1 className="text-2xl font-bold tracking-tight text-[#1D1D1F]">
                PulseShield ER
              </h1>
              <p className="text-sm font-medium text-[#6E6E73]">
                1990 Suwa Seriya
              </p>
            </div>

            <button
              type="button"
              onClick={handleSignIn}
              disabled={authBusy}
              className="w-full h-11 px-6 inline-flex items-center justify-center gap-2 text-sm font-semibold bg-[#0071E3] hover:bg-[#0077ED] disabled:opacity-60 text-white rounded-full shadow-lg shadow-blue-500/25 transition-all cursor-pointer"
            >
              <LogIn className="h-4 w-4" />
              {authBusy ? 'Signing In…' : 'Sign In with Google'}
            </button>

            {authError && (
              <p role="alert" className="text-xs font-medium text-red-600">
                {authError}
              </p>
            )}
          </section>
        </main>
      ) : (
        <>
          {/* Sticky 3-Zone Apple Glass Top Navigation Bar */}
          <header className="sticky top-0 z-30 bg-white/75 backdrop-blur-2xl border-b border-black/[0.06]">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-15 flex items-center justify-between gap-4 sm:gap-8">
              <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
                <span className="h-8 w-8 rounded-xl bg-[#0071E3] text-white flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
                  <ShieldPlus className="h-4 w-4" />
                </span>
                <span className="text-base sm:text-lg font-bold tracking-tight text-[#1D1D1F]">
                  PulseShield ER
                </span>
              </div>

              <nav
                aria-label="Primary Console Navigation"
                className="hidden md:flex items-center gap-6"
              >
                {navItems.map((item) => {
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleTabChange(item.id)}
                      className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'text-[#0071E3] font-semibold'
                          : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                      }`}
                    >
                      {item.label}
                      {active && (
                        <span className="absolute left-0 right-0 -bottom-[17px] h-[2px] bg-[#0071E3] rounded-full" />
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={authBusy}
                  title={user.email || undefined}
                  className="h-9 px-4 inline-flex items-center gap-1.5 text-xs sm:text-sm font-medium text-[#1D1D1F] bg-white/75 hover:bg-white border border-black/5 rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 text-[#6E6E73]" />
                  Sign Out
                </button>
              </div>
            </div>
          </header>

          {/* Main Content Container */}
          <main className="relative z-10 max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col gap-4">
            {/* Mobile Tab Switcher */}
            <div
              role="navigation"
              aria-label="Mobile Console Tabs"
              className="md:hidden grid grid-cols-4 gap-1 p-1 bg-white/75 backdrop-blur-xl border border-white/80 rounded-full shadow-[0_4px_16px_rgba(0,0,0,0.03)]"
            >
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleTabChange(item.id)}
                    className={`h-9 px-2 text-xs font-medium rounded-full transition-all whitespace-nowrap ${
                      active ? 'bg-[#0071E3] text-white' : 'text-[#6E6E73]'
                    }`}
                  >
                    {item.label.replace('1990 ', '').replace('Dispatch ', '')}
                  </button>
                );
              })}
            </div>

            {actionError && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs font-medium text-amber-900 bg-amber-50/95 border border-amber-300/70 rounded-2xl shadow-sm"
              >
                <span>{actionError}</span>
                <button
                  type="button"
                  onClick={() => setActionError(null)}
                  className="h-7 px-3 text-xs font-semibold text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-full transition-colors cursor-pointer shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {syncNotice && (
              <div
                role="status"
                className="self-end px-3.5 py-1.5 text-xs font-semibold text-[#0071E3] bg-white/80 backdrop-blur-md border border-blue-200/70 rounded-full shadow-sm"
              >
                {syncNotice}
              </div>
            )}

            {/* 4-Card KPI Summary Strip */}
            <section
              aria-label="Live Emergency Metrics"
              className="grid grid-cols-2 lg:grid-cols-4 gap-3"
            >
              <div
                className={`rounded-3xl p-3.5 sm:p-4 transition-all ${
                  kpis.criticalCount > 0
                    ? 'bg-red-500/15 backdrop-blur-2xl border border-red-400/60 shadow-[0_12px_40px_rgba(239,68,68,0.14)]'
                    : 'bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)]'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-medium text-[#6E6E73]">
                  <span>Critical</span>
                  <Siren
                    className={`h-4 w-4 ${
                      kpis.criticalCount > 0 ? 'text-red-600' : 'text-[#6E6E73]'
                    }`}
                  />
                </div>
                <div
                  data-testid="kpi-critical"
                  className={`mt-1.5 text-2xl sm:text-[28px] leading-tight font-bold tabular-nums ${
                    kpis.criticalCount > 0 ? 'text-red-600' : 'text-[#1D1D1F]'
                  }`}
                >
                  {kpis.criticalCount}
                </div>
              </div>

              <div className="bg-blue-500/10 backdrop-blur-2xl border border-blue-400/50 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-3.5 sm:p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[#6E6E73]">
                  <span>Dispatched</span>
                  <Truck className="h-4 w-4 text-[#0071E3]" />
                </div>
                <div
                  data-testid="kpi-dispatched"
                  className="mt-1.5 text-2xl sm:text-[28px] leading-tight font-bold tabular-nums text-[#0071E3]"
                >
                  {kpis.dispatchedCount}
                </div>
              </div>

              <div className="bg-emerald-500/10 backdrop-blur-2xl border border-emerald-400/50 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-3.5 sm:p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[#6E6E73]">
                  <span>Free Ambulances</span>
                  <Ambulance className="h-4 w-4 text-emerald-600" />
                </div>
                <div
                  data-testid="kpi-free-ambulances"
                  className="mt-1.5 flex items-baseline gap-2 tabular-nums"
                >
                  <span className="text-2xl sm:text-[28px] leading-tight font-bold text-emerald-700">
                    {kpis.freeAmbulanceCount} Free
                  </span>
                  <span className="text-xs font-semibold text-[#6E6E73]">
                    • {kpis.onTripAmbulanceCount} On Trip
                  </span>
                </div>
              </div>

              <div className="bg-white/70 backdrop-blur-2xl border border-white/80 shadow-[0_8px_32px_rgba(0,0,0,0.04)] rounded-3xl p-3.5 sm:p-4">
                <div className="flex items-center justify-between text-xs font-medium text-[#6E6E73]">
                  <span>Resolved</span>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </div>
                <div
                  data-testid="kpi-resolved"
                  className="mt-1.5 text-2xl sm:text-[28px] leading-tight font-bold tabular-nums text-[#1D1D1F]"
                >
                  {kpis.resolvedCount}
                </div>
              </div>
            </section>

            {/* Active View Surface */}
            {activeTab === 'queue' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-5 xl:col-span-4 min-w-0">
                  <IncidentQueue
                    incidents={visibleIncidents}
                    totalCounts={totalCounts}
                    selectedId={selectedIncident?.id || ''}
                    statusFilter={statusFilter}
                    searchQuery={searchQuery}
                    soundEnabled={soundEnabled}
                    busyAction={busyAction}
                    nowMs={nowMs}
                    onSelect={setSelectedId}
                    onFilterChange={setStatusFilter}
                    onSearchChange={setSearchQuery}
                    onToggleSound={() => setSoundEnabled((v) => !v)}
                    onResetFilters={() => {
                      setStatusFilter('all');
                      setSearchQuery('');
                    }}
                    onDeleteIncident={handleDeleteIncident}
                    onClearResolved={handleClearResolved}
                    onOpenDispatchModal={(inc) =>
                      setDispatchModalIncidentId(inc.id)
                    }
                  />
                </div>
                <div className="lg:col-span-7 xl:col-span-8 min-w-0">
                  <IncidentCommandPanel
                    incident={selectedIncident}
                    ambulances={ambulances}
                    hospitals={hospitals}
                    erPrep={
                      selectedIncident
                        ? erPrepMap[selectedIncident.id] ?? DEFAULT_ER_PREP
                        : DEFAULT_ER_PREP
                    }
                    nowMs={nowMs}
                    busyAction={busyAction}
                    seedingFleet={seedingFleet}
                    onAllocateToDriver={handleAllocateToDriver}
                    onOpenDispatchModal={(inc) =>
                      setDispatchModalIncidentId(inc.id)
                    }
                    onManualDispatch={handleManualDispatch}
                    onSeedDemoFleet={handleSeedDemoFleet}
                    onUpdateEta={handleUpdateEta}
                    onResolve={handleResolve}
                    onReopen={handleReopen}
                    onDelete={handleDeleteIncident}
                    onToggleChecklist={handleToggleChecklist}
                  />
                </div>
              </div>
            )}

            {activeTab === 'fleet' && (
              <FleetView
                ambulances={ambulances}
                currentUserUid={user.uid}
                seedingFleet={seedingFleet}
                onSeedDemoFleet={handleSeedDemoFleet}
                onUpdateStatus={handleUpdateAmbulanceStatus}
              />
            )}

            {activeTab === 'hospitals' && (
              <HospitalsView
                hospitals={hospitals}
                onAdjustTraumaBay={handleAdjustTraumaBay}
                onCycleBloodBank={handleCycleBloodBank}
              />
            )}

            {activeTab === 'logs' && (
              <DispatchLogView
                incidents={incidents}
                logs={logs}
                busyAction={busyAction}
                onSelectIncident={(id) => {
                  setSelectedId(id);
                  setActiveTab('queue');
                }}
                onDeleteIncident={handleDeleteIncident}
              />
            )}
          </main>

          {dispatchModalIncidentId &&
            (() => {
              const targetIncident = incidents.find(
                (i) => i.id === dispatchModalIncidentId
              );
              if (!targetIncident) return null;
              return (
                <DispatchAllocationModal
                  incident={targetIncident}
                  fallbackAmbulances={ambulances}
                  googleMapsApiKey={googleMapsApiKey}
                  onClose={() => setDispatchModalIncidentId(null)}
                  onDispatchCompleted={handleModalDispatchCompleted}
                  onSeedDemoFleet={handleSeedDemoFleet}
                  seedingFleet={seedingFleet}
                />
              );
            })()}
        </>
      )}
    </div>
  );
}
