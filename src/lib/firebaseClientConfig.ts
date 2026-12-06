import firebaseConfig from '@/firebase-applet-config.json';

function cleanStr(val: unknown, fallback: string): string {
  return typeof val === 'string' && val.trim() ? val.trim() : fallback;
}

const envProjectId =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_FIREBASE_PROJECT_ID
    : undefined;
const envAppId =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_FIREBASE_APP_ID
    : undefined;
const envApiKey =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_FIREBASE_API_KEY
    : undefined;
const envAuthDomain =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_FIREBASE_AUTH_DOMAIN
    : undefined;
const envDatabaseId =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_FIREBASE_DATABASE_ID
    : undefined;
const envStorageBucket =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_FIREBASE_STORAGE_BUCKET
    : undefined;
const envMessagingSenderId =
  typeof import.meta !== 'undefined' && import.meta.env
    ? import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID
    : undefined;

export const baseFirebaseConfig = {
  ...firebaseConfig,
  projectId: cleanStr(envProjectId, firebaseConfig.projectId),
  appId: cleanStr(envAppId, firebaseConfig.appId),
  apiKey: cleanStr(envApiKey, firebaseConfig.apiKey),
  authDomain: cleanStr(envAuthDomain, firebaseConfig.authDomain),
  firestoreDatabaseId: cleanStr(envDatabaseId, firebaseConfig.firestoreDatabaseId || '(default)'),
  storageBucket: cleanStr(envStorageBucket, firebaseConfig.storageBucket),
  messagingSenderId: cleanStr(envMessagingSenderId, firebaseConfig.messagingSenderId),
};
