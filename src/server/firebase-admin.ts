import "server-only";
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

/**
 * With FIREBASE_AUTH_EMULATOR_HOST set, the Admin SDK accepts unsigned tokens. That must never happen
 * in production, so refuse to start rather than run with forgeable sessions.
 */
export function assertSafeEnvironment(env: NodeJS.ProcessEnv): void {
  if (env.NODE_ENV === "production" && (env.FIREBASE_AUTH_EMULATOR_HOST || env.FIRESTORE_EMULATOR_HOST)) {
    throw new Error("Firebase emulator hosts are set in a production build. Remove FIREBASE_*_EMULATOR_HOST.");
  }
}

function app(): App {
  const existing = getApps()[0];
  if (existing) return existing;
  assertSafeEnvironment(process.env);
  const projectId = process.env.GCLOUD_PROJECT ?? process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error("GCLOUD_PROJECT or NEXT_PUBLIC_FIREBASE_PROJECT_ID must be set");
  const key = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  // Against the emulators the Admin SDK needs no credentials; in production it uses the key or ADC.
  return initializeApp(key ? { credential: cert(JSON.parse(key)), projectId } : { projectId });
}

export const adminAuth = () => getAuth(app());
export const db = () => getFirestore(app());

/** True only for local development against the emulators. Never true in a production build. */
export function isEmulatorMode(): boolean {
  return process.env.NODE_ENV !== "production" && Boolean(process.env.FIREBASE_AUTH_EMULATOR_HOST);
}
