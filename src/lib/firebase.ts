import { FirebaseApp, initializeApp } from 'firebase/app';
import { Auth, GoogleAuthProvider, getAuth } from 'firebase/auth';
import { Firestore, doc, getDocFromServer, getFirestore } from 'firebase/firestore';

export interface PublicFirebaseClientConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
  messagingSenderId?: string;
  oAuthClientId?: string;
}

export interface FirebaseServices {
  app: FirebaseApp;
  db: Firestore;
  auth: Auth;
  googleProvider: GoogleAuthProvider;
  config: PublicFirebaseClientConfig;
}

let cachedServices: FirebaseServices | null = null;
let initPromise: Promise<FirebaseServices> | null = null;

async function loadRuntimeFirebaseConfig(): Promise<PublicFirebaseClientConfig> {
  const res = await fetch('/api/firebase-config', {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    let message = `Unable to load Firebase configuration (HTTP ${res.status}).`;
    try {
      const errBody = (await res.json()) as { error?: { message?: string } };
      if (errBody?.error?.message) message = errBody.error.message;
    } catch {
      // Ignore parse error
    }
    throw new Error(message);
  }
  const cfg = (await res.json()) as Partial<PublicFirebaseClientConfig>;
  if (!cfg.projectId || !cfg.apiKey || !cfg.appId || !cfg.firestoreDatabaseId) {
    throw new Error('Firebase runtime configuration returned incomplete fields.');
  }
  return {
    projectId: cfg.projectId,
    appId: cfg.appId,
    apiKey: cfg.apiKey,
    authDomain: cfg.authDomain || `${cfg.projectId}.firebaseapp.com`,
    firestoreDatabaseId: cfg.firestoreDatabaseId,
    storageBucket: cfg.storageBucket,
    messagingSenderId: cfg.messagingSenderId,
    oAuthClientId: cfg.oAuthClientId,
  };
}

/**
 * Lazily initializes Firebase Web SDK using public browser configuration served
 * from GET /api/firebase-config (backed by firebase-applet-config.json, with
 * optional server-side FIREBASE_* overrides). No server-side FIREBASE_DATABASE_ID
 * env var is required.
 */
export async function getFirebaseServices(): Promise<FirebaseServices> {
  if (cachedServices) return cachedServices;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const config = await loadRuntimeFirebaseConfig();
    const app = initializeApp({
      projectId: config.projectId,
      appId: config.appId,
      apiKey: config.apiKey,
      authDomain: config.authDomain,
      storageBucket: config.storageBucket,
      messagingSenderId: config.messagingSenderId,
    });
    const db = getFirestore(app, config.firestoreDatabaseId);
    const auth = getAuth(app);
    const googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });

    cachedServices = { app, db, auth, googleProvider, config };
    return cachedServices;
  })().catch((err) => {
    initPromise = null;
    throw err;
  });

  return initPromise;
}

export async function getDb(): Promise<Firestore> {
  return (await getFirebaseServices()).db;
}

export async function getFirebaseAuth(): Promise<Auth> {
  return (await getFirebaseServices()).auth;
}

export function getCachedAuthUser() {
  return cachedServices?.auth.currentUser ?? null;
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
  const currentUser = cachedServices?.auth.currentUser;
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

export async function testConnection(): Promise<{ ok: boolean; error?: string }> {
  try {
    const db = await getDb();
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
    return { ok: false, error: msg };
  }
}

export function getFirebaseFriendlyError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  if (raw.includes('Quota exceeded')) {
    return 'Firestore daily free-tier quota exceeded. Quota resets at midnight Pacific.';
  }
  try {
    const parsed = JSON.parse(raw) as FirestoreErrorInfo;
    if (parsed.error) return parsed.error;
  } catch {
    // Plain error string
  }
  return raw;
}
