import {
  initializeApp,
  getApps,
  getApp,
  setLogLevel,
  FirebaseApp,
} from "firebase/app";
import {
  initializeAuth,
  getAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  inMemoryPersistence,
  Auth,
} from "firebase/auth";
import { getFirestore, Firestore } from "firebase/firestore";
import { getStorage, FirebaseStorage } from "firebase/storage";
import { getAnalytics, isSupported } from "firebase/analytics";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID,
};

// Check if we have valid config
const hasValidConfig = !!firebaseConfig.apiKey && !!firebaseConfig.projectId;

// Initialize Firebase app
let app: FirebaseApp | null = null;
if (hasValidConfig) {
  app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
}

// Firebase's heartbeat/telemetry writes to IndexedDB; browsers that block IDB
// (incognito, cleared-on-exit site data, quota) log a non-fatal idb-set
// warning. Downgrade Firebase's logger to errors so this noise stays out of
// the console — auth and Firestore still work (sessions just won't persist
// across restarts in such environments).
setLogLevel("error");

// Firebase services - only initialize if app exists.
// Persistence fallback chain: IndexedDB → localStorage → sessionStorage →
// in-memory. Environments that block IndexedDB (incognito, cleared-on-exit
// site data, privacy extensions) would otherwise fail the first sign-in
// attempt while writing the credential, then succeed on retry once the SDK
// falls back — the array makes the fallback explicit and immediate.
function createAuth(appInstance: FirebaseApp): Auth {
  if (typeof window === "undefined") return getAuth(appInstance);
  try {
    return initializeAuth(appInstance, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
    });
  } catch {
    // Auth already initialized for this app (e.g. HMR module re-eval)
    return getAuth(appInstance);
  }
}
export const auth: Auth | null = app ? createAuth(app) : null;
export const db: Firestore | null = app ? getFirestore(app) : null;
export const storage: FirebaseStorage | null = app ? getStorage(app) : null;

// Analytics (only in browser)
export const initAnalytics = async () => {
  const isBrowser = typeof window !== "undefined";
  if (isBrowser && app && (await isSupported())) {
    return getAnalytics(app);
  }
  return null;
};

export default app;
