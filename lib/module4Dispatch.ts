import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  dispatchDb,
  logFirestoreError,
  OperationType,
} from './firebase';
import {
  broadcastFleetSync,
  buildModule4DispatchPayloads,
} from './fleetUtils';
import type { AmbulanceDoc, EmergencyIncident } from './types';

export interface DispatchOutcome {
  module4Synced: boolean;
  ambulanceNotified: boolean;
  patientWritten: boolean;
  module4Error: string | null;
  erSynced: boolean;
}

/**
 * Dispatches a patient from Module 2 to an ambulance unit:
 * 1. Writes patients/{patientId} and updates ambulances/{unitDocId} in Module 4's
 *    named Firestore database (ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07).
 *    If the atomic batch fails, retries ambulances/{unitDocId} and patients/{patientId}
 *    independently so a patient-schema rejection does not block the driver's alert,
 *    and reports any exact Firestore error transparently to the UI.
 * 2. Syncs emergencies/{incidentId} and db/ambulances/{unitDocId} in Module 2's ER database.
 */
export async function dispatchPatientToModule4(
  incident: EmergencyIncident,
  ambulance: AmbulanceDoc,
  formattedEta: string
): Promise<DispatchOutcome> {
  const payloads = buildModule4DispatchPayloads(incident, ambulance, Date.now());

  let ambulanceNotified = false;
  let patientWritten = false;
  let module4Error: string | null = null;
  let erSynced = false;

  const isLiveModule4Unit = ambulance.sourceDb !== 'er';

  // 1. Sync to Module 4's named database
  try {
    const batch = writeBatch(dispatchDb);

    batch.set(
      doc(dispatchDb, 'patients', payloads.patientId),
      {
        ...payloads.patientData,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    if (isLiveModule4Unit) {
      batch.update(doc(dispatchDb, 'ambulances', payloads.unitDocId), {
        ...payloads.ambulanceData,
        lastUpdated: serverTimestamp(),
      });
    }

    await batch.commit();
    patientWritten = true;
    ambulanceNotified = isLiveModule4Unit;
  } catch (batchErr) {
    // Retry independently so one collection's rules don't roll back the other
    const errors: string[] = [];

    if (isLiveModule4Unit) {
      try {
        await updateDoc(doc(dispatchDb, 'ambulances', payloads.unitDocId), {
          ...payloads.ambulanceData,
          lastUpdated: serverTimestamp(),
        });
        ambulanceNotified = true;
      } catch (ambErr) {
        const msg = ambErr instanceof Error ? ambErr.message : String(ambErr);
        errors.push(`ambulances/${payloads.unitDocId}: ${msg}`);
      }
    }

    try {
      await setDoc(
        doc(dispatchDb, 'patients', payloads.patientId),
        {
          ...payloads.patientData,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      patientWritten = true;
    } catch (patErr) {
      const msg = patErr instanceof Error ? patErr.message : String(patErr);
      errors.push(`patients/${payloads.patientId}: ${msg}`);
    }

    if (errors.length > 0) {
      module4Error = errors.join(' | ');
    } else if (!ambulanceNotified && isLiveModule4Unit) {
      module4Error =
        batchErr instanceof Error ? batchErr.message : String(batchErr);
    }

    // If incident ONLY exists in Module 4 patients and both failed, surface error
    if (incident.sourceCollection === 'patients' && !patientWritten && !ambulanceNotified) {
      logFirestoreError(
        batchErr,
        OperationType.UPDATE,
        `dispatchDb/ambulances/${payloads.unitDocId}`
      );
      throw batchErr;
    }

    if (module4Error) {
      console.warn('Module 4 dispatch sync notice:', module4Error);
    }
  }

  // 2. Always sync Module 2 ER database (emergencies + ER fleet ambulance)
  if (incident.sourceCollection !== 'patients') {
    await updateDoc(doc(db, 'emergencies', incident.id), {
      status: 'DISPATCHED',
      hospitalEta: formattedEta,
      assignedAmbulanceId: payloads.unitDocId,
      dispatchedAt: serverTimestamp(),
    });
    erSynced = true;
  }

  if (ambulance.sourceDb === 'er' || !ambulanceNotified) {
    await setDoc(
      doc(db, 'ambulances', payloads.unitDocId),
      {
        ambulanceId: payloads.unitDocId,
        unitNumber: ambulance.unitNumber.slice(0, 48) || payloads.unitDocId,
        driverName: ambulance.driverName.slice(0, 100) || '1990 Driver',
        status: 'IN_TRIP',
        gps: {
          lat: Number.isFinite(ambulance.gps.lat) ? ambulance.gps.lat : 6.9271,
          lng: Number.isFinite(ambulance.gps.lng) ? ambulance.gps.lng : 79.8612,
        },
        assignedEmergencyId: incident.id,
        activePatientId: incident.id,
        hasUnreadDispatch: true,
        assignedMission: payloads.ambulanceData.assignedMission,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch((err) => {
      logFirestoreError(
        err,
        OperationType.WRITE,
        `ambulances/${payloads.unitDocId}`
      );
    });
  }

  broadcastFleetSync({
    type: 'ALLOCATED',
    emergencyId: incident.id,
    ambulanceId: payloads.unitDocId,
    unitNumber: payloads.patientData.assignedUnitId,
    hospitalEta: formattedEta,
    timestamp: Date.now(),
  });

  return {
    module4Synced: isLiveModule4Unit ? ambulanceNotified && patientWritten : patientWritten,
    ambulanceNotified,
    patientWritten,
    module4Error,
    erSynced,
  };
}

/**
 * Resolves an incident in Module 2 and synchronizes completion across both
 * Module 2 ER database and Module 4's named database.
 */
export async function resolveIncidentAcrossModules(
  incident: EmergencyIncident,
  assignedUnits: AmbulanceDoc[]
): Promise<void> {
  const tasks: Promise<unknown>[] = [];

  if (incident.sourceCollection !== 'patients') {
    tasks.push(
      updateDoc(doc(db, 'emergencies', incident.id), {
        status: 'RESOLVED',
      })
    );
  }

  // Sync patient status to COMPLETED in Module 4 database (best-effort for non-admin operators)
  tasks.push(
    setDoc(
      doc(dispatchDb, 'patients', incident.id),
      {
        status: 'COMPLETED',
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    ).catch(() => undefined)
  );

  for (const unit of assignedUnits) {
    if (unit.sourceDb !== 'er') {
      tasks.push(
        updateDoc(doc(dispatchDb, 'ambulances', unit.ambulanceId), {
          status: 'FREE',
          activePatientId: null,
          hasUnreadDispatch: false,
          assignedMission: null,
          lastUpdated: serverTimestamp(),
        }).catch(() => undefined)
      );
    }
    tasks.push(
      updateDoc(doc(db, 'ambulances', unit.ambulanceId), {
        status: 'FREE',
        assignedEmergencyId: null,
        activePatientId: null,
        hasUnreadDispatch: false,
        assignedMission: null,
        updatedAt: serverTimestamp(),
      }).catch(() => undefined)
    );
  }

  await Promise.all(tasks);

  broadcastFleetSync({
    type: 'RESOLVED',
    emergencyId: incident.id,
    timestamp: Date.now(),
  });
}
