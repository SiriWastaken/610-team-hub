// Creates the local testing account in the Firebase emulators. Idempotent; safe to run on every `npm run dev`.
// Refuses to run unless both emulator hosts are set, so it can never touch a real Firebase project.
import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const { FIREBASE_AUTH_EMULATOR_HOST, FIRESTORE_EMULATOR_HOST, DEV_ADMIN_USERNAME, DEV_ADMIN_PASSWORD } = process.env;
if (!FIREBASE_AUTH_EMULATOR_HOST || !FIRESTORE_EMULATOR_HOST) {
  console.error("seed-dev: emulator hosts are not set. Refusing to seed a real project.");
  process.exit(1);
}
if (!DEV_ADMIN_USERNAME || !DEV_ADMIN_PASSWORD) {
  console.error("seed-dev: set DEV_ADMIN_USERNAME and DEV_ADMIN_PASSWORD in .env.local.");
  process.exit(1);
}

const projectId = process.env.GCLOUD_PROJECT ?? "demo-teamhub";
initializeApp({ projectId });
const auth = getAuth();
const db = getFirestore();

const username = DEV_ADMIN_USERNAME.toLowerCase();
const email = `${username}@teamhub-dev.test`; // keep in sync with src/server/dev-account.ts

let uid: string;
try {
  const existing = await auth.getUserByEmail(email);
  uid = existing.uid;
  await auth.updateUser(uid, { password: DEV_ADMIN_PASSWORD, displayName: username });
} catch {
  uid = (await auth.createUser({ email, password: DEV_ADMIN_PASSWORD, displayName: username, emailVerified: true })).uid;
}

await db.doc(`users/${uid}`).set(
  {
    email,
    displayName: username,
    photoURL: null,
    role: "mentor",
    disabled: false,
    createdAt: FieldValue.serverTimestamp(),
    lastLoginAt: null,
  },
  { merge: true },
);
await db.doc("settings/app").set({ teamName: "Team 610", teamNumber: 610, timeZone: "America/Toronto" }, { merge: true });

console.log(`seed-dev: local mentor account "${username}" is ready (project ${projectId}).`);
