import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDocFromServer,
  type Firestore,
} from 'firebase/firestore';
import firebaseAppletConfig from '@/firebase-applet-config.json';

export const FIREBASE_PROJECT_ID =
  firebaseAppletConfig.projectId || 'gen-lang-client-0976556008';

export const FIREBASE_DATABASE_ID =
  firebaseAppletConfig.firestoreDatabaseId ||
  'ai-studio-f2d88ea5-50a7-48f7-a21e-974030243ea4';

/**
 * Named Firestore database used by Module 4 (1990 Ambulance Driver App)
 * within the same Firebase project (gen-lang-client-0976556008).
 * CRITICAL: Must NOT use (default).
 */
export const MODULE4_DATABASE_ID =
  'ai-studio-android-6f038b22-5259-489e-b8d7-235a4818ef07';

export const ADMIN_DISPATCH_EMAIL = 'themiyamadushanka370@gmail.com';

const firebaseConfig = {
  apiKey: firebaseAppletConfig.apiKey,
  authDomain:
    firebaseAppletConfig.authDomain ||
    'gen-lang-client-0976556008.firebaseapp.com',
  projectId: FIREBASE_PROJECT_ID,
  storageBucket:
    firebaseAppletConfig.storageBucket ||
    'gen-lang-client-0976556008.firebasestorage.app',
  messagingSenderId: firebaseAppletConfig.messagingSenderId || '820981255715',
  appId: firebaseAppletConfig.appId,
};

const app: FirebaseApp = getApps().length
  ? getApp()
  : initializeApp(firebaseConfig);

/** Module 1 & Module 2 ER database (emergencies, hospitals, dispatchLogs). */
export const db: Firestore = getFirestore(app, FIREBASE_DATABASE_ID);

/** Module 4 live ambulance GPS & patient dispatch database (ambulances, patients). */
export const dispatchDb: Firestore = getFirestore(app, MODULE4_DATABASE_ID);

export const auth: Auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function logFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = logFirestoreError(error, operationType, path);
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;

export async function testConnection(): Promise<boolean> {
  if (connectionTested) return true;
  connectionTested = true;
  const checkDb = async (targetDb: Firestore, label: string): Promise<boolean> => {
    try {
      await getDocFromServer(doc(targetDb, 'test', 'connection'));
      return true;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes('the client is offline')
      ) {
        console.error(`Please check your Firebase configuration (${label}).`);
        return false;
      }
      return true;
    }
  };
  const [erOk, dispatchOk] = await Promise.all([
    checkDb(db, FIREBASE_DATABASE_ID),
    checkDb(dispatchDb, MODULE4_DATABASE_ID),
  ]);
  return erOk && dispatchOk;
}

export default app;
