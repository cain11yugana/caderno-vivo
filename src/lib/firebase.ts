import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  initializeFirestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Primary Firebase app bound to firebase-applet-config.json (provisioned Firestore + Cloud Sync Auth)
const syncApp = initializeApp(firebaseConfig);
export const syncAuth = getAuth(syncApp);
export const db = initializeFirestore(
  syncApp,
  {
    experimentalForceLongPolling: true,
  },
  firebaseConfig.firestoreDatabaseId
);

// Isolated secondary app instance for Google Calendar Workspace OAuth (prevents disconnecting syncAuth on Calendar logout)
const calendarApp = initializeApp(firebaseConfig, 'calendar-oauth');
export const calendarAuth = getAuth(calendarApp);

export const CALENDAR_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/calendar.readonly',
];

const syncGoogleProvider = new GoogleAuthProvider();

const calendarGoogleProvider = new GoogleAuthProvider();
for (const scope of CALENDAR_SCOPES) {
  calendarGoogleProvider.addScope(scope);
}

// In-memory cache ONLY for Google Calendar OAuth access token (never localStorage/sessionStorage)
let cachedCalendarAccessToken: string | null = null;
let isSigningInCalendar = false;

export async function testFirestoreConnection(): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    if (typeof window !== 'undefined') {
      window.addEventListener(
        'online',
        () => {
          void testFirestoreConnection();
        },
        { once: true }
      );
    }
    return;
  }

  const probe = async () => {
    await getDocFromServer(doc(db, 'test', 'connection'));
  };

  try {
    await probe();
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      try {
        await enableNetwork(db);
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await probe();
      } catch (retryError) {
        if (
          retryError instanceof Error &&
          retryError.message.includes('the client is offline') &&
          (typeof navigator === 'undefined' || navigator.onLine !== false)
        ) {
          console.error('Verifique a configuração do Firebase.');
        }
      }
    }
  }
}

void testFirestoreConnection();

export function subscribeSyncAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(syncAuth, callback);
}

export function subscribeCalendarAuth(
  onAuthSuccess: (user: User, token: string) => void,
  onAuthMissing: () => void
): () => void {
  return onAuthStateChanged(calendarAuth, (user) => {
    if (user && cachedCalendarAccessToken) {
      onAuthSuccess(user, cachedCalendarAccessToken);
    } else if (!isSigningInCalendar) {
      if (!user) {
        cachedCalendarAccessToken = null;
      }
      onAuthMissing();
    }
  });
}

export async function signInForCloudSync(): Promise<User> {
  const result = await signInWithPopup(syncAuth, syncGoogleProvider);
  return result.user;
}

export async function signOutCloudSync(): Promise<void> {
  await signOut(syncAuth);
}

export async function connectGoogleCalendar(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningInCalendar = true;
    const result = await signInWithPopup(calendarAuth, calendarGoogleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Não foi possível obter o token de acesso do Google Calendar.');
    }
    cachedCalendarAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedCalendarAccessToken };
  } finally {
    isSigningInCalendar = false;
  }
}

export async function disconnectGoogleCalendar(): Promise<void> {
  cachedCalendarAccessToken = null;
  await signOut(calendarAuth);
}

export function getCalendarAccessToken(): string | null {
  return cachedCalendarAccessToken;
}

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = syncAuth.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid,
      email: currentUser?.email,
      emailVerified: currentUser?.emailVerified,
      isAnonymous: currentUser?.isAnonymous,
      tenantId: currentUser?.tenantId,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
