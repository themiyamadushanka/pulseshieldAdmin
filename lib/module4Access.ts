export const MODULE4_DATABASE_ID =
  'ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07';

export type FleetSyncStatus =
  | 'loading'
  | 'connected'
  | 'permission_denied'
  | 'error';

export interface FleetSyncClassification {
  status: 'permission_denied' | 'error';
  message: string;
}

/**
 * Classifies a Firestore snapshot/query error into permission-denied vs general
 * sync error so the UI never disguises a Module 4 rules block as "0 Free".
 */
export function classifyFirestoreSyncError(
  error: unknown
): FleetSyncClassification {
  const errObj =
    error && typeof error === 'object'
      ? (error as { code?: unknown; message?: unknown })
      : null;

  const code = typeof errObj?.code === 'string' ? errObj.code.toLowerCase() : '';
  const rawMessage =
    typeof errObj?.message === 'string'
      ? errObj.message
      : error instanceof Error
        ? error.message
        : String(error ?? '');
  const lowerMsg = rawMessage.toLowerCase();

  if (
    code === 'permission-denied' ||
    code === 'firestore/permission-denied' ||
    lowerMsg.includes('missing or insufficient permissions') ||
    lowerMsg.includes('permission_denied') ||
    lowerMsg.includes('permission-denied')
  ) {
    return {
      status: 'permission_denied',
      message: `Module 4 database (${MODULE4_DATABASE_ID}) denied read access for this Google account.`,
    };
  }

  return {
    status: 'error',
    message:
      rawMessage.trim() ||
      `Unable to connect to Module 4 live fleet database (${MODULE4_DATABASE_ID}).`,
  };
}

/**
 * Ready-to-deploy Firestore rules for Module 4's database
 * (ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07) allowing any signed-in
 * verified Google account to view live ambulances, track patient status, and dispatch units.
 */
export const MODULE4_MULTI_ACCOUNT_RULES = `rules_version = '2';

service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }

    function isSignedIn() {
      return request.auth != null;
    }

    function isVerifiedGoogleUser() {
      return isSignedIn() && request.auth.token.email_verified == true;
    }

    function isAdmin() {
      return isVerifiedGoogleUser() &&
        request.auth.token.email == 'themiyamadushanka370@gmail.com';
    }

    function isDriverOwner(unitId) {
      return isSignedIn() && (
        request.auth.uid == unitId ||
        (resource != null && resource.data.userId == request.auth.uid) ||
        (request.resource != null && request.resource.data.userId == request.auth.uid)
      );
    }

    match /ambulances/{unitId} {
      // Any verified Google account (Module 2 dispatchers & Module 1 live trackers) can view all online ambulances
      allow get, list: if isVerifiedGoogleUser();

      // Any signed-in driver can register their own ambulance unit
      allow create: if isSignedIn() && isDriverOwner(unitId);

      // Drivers can update their own GPS/status; any verified dispatcher can assign or release a unit
      allow update: if isDriverOwner(unitId) || (
        isVerifiedGoogleUser() &&
        request.resource.data.diff(resource.data).affectedKeys().hasOnly([
          'status',
          'activePatientId',
          'hasUnreadDispatch',
          'assignedMission',
          'lastUpdated'
        ])
      );

      allow delete: if isAdmin() || isDriverOwner(unitId);
    }

    match /patients/{patientId} {
      // Any verified Google account can view and sync live dispatch missions
      allow get, list: if isVerifiedGoogleUser();
      allow create, update: if isVerifiedGoogleUser();
      allow delete: if isAdmin();
    }

    match /users/{uid} {
      allow get, create, update: if isSignedIn() && request.auth.uid == uid;
      allow list, delete: if isAdmin();
    }
  }
}`;

/**
 * Copy-paste prompt for the Module 4 AI Studio project so it updates and deploys
 * firestore.rules on ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07.
 */
export const MODULE4_RULES_FIX_PROMPT = `Update and deploy firestore.rules for this Module 4 database (${MODULE4_DATABASE_ID}) so ANY signed-in verified Google account (not only themiyamadushanka370@gmail.com) can:
1. Read (get and list) all documents in /ambulances/{unitId} and /patients/{patientId}.
2. Update dispatch fields (status, activePatientId, hasUnreadDispatch, assignedMission, lastUpdated) on /ambulances/{unitId} to dispatch or release a free ambulance.
3. Create and update /patients/{patientId} for dispatch and driver progress updates (DISPATCHED, EN_ROUTE, ARRIVED, COMPLETED).
Keep drivers able to create/update their own ambulance GPS document (userId == request.auth.uid or unitId == request.auth.uid), and keep delete restricted to the unit driver or admin. Deploy the updated rules right after editing.`;
