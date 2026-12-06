import "server-only";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

function projectId(): string {
  const id = process.env.GCLOUD_PROJECT ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!id) throw new Error("GCLOUD_PROJECT or NEXT_PUBLIC_FIREBASE_PROJECT_ID must be set");
  return id;
}

function app(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  const key = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  // With FIREBASE_*_EMULATOR_HOST set, the Admin SDK talks to the emulators and needs no credentials.
  return initializeApp(key ? { credential: cert(JSON.parse(key)), projectId: projectId() } : { projectId: projectId() });
}

export const adminAuth = () => getAuth(app());

let firestoreConfigured = false;
export function db() {
  const firestore = getFirestore(app());
  if (!firestoreConfigured) {
    firestore.settings({ ignoreUndefinedProperties: true });
    firestoreConfigured = true;
  }
  return firestore;
}

/** True only for local development against the emulators. Never true in a production build. */
export function isEmulatorMode(): boolean {
  return process.env.NODE_ENV !== "production" && Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);
}
