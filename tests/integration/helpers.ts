import { FieldValue } from "firebase-admin/firestore";
import type { Actor, Role } from "@/lib/domain";
import { adminAuth, db } from "@/server/firebase-admin";

const PROJECT = process.env.GCLOUD_PROJECT ?? "demo-teamhub-test";

export async function resetEmulators(): Promise<void> {
  const fs = process.env.FIRESTORE_EMULATOR_HOST;
  const auth = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!fs || !auth) throw new Error("Run integration tests through `npm run test:emulator`.");
  await fetch(`http://${fs}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });
  await fetch(`http://${auth}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
}

export async function makeUser(role: Role, name = role): Promise<Actor> {
  const ref = db().collection("users").doc(`${name}-uid`);
  await ref.set({
    email: `${name}@example.test`,
    displayName: name,
    photoURL: null,
    role,
    disabled: false,
    createdAt: FieldValue.serverTimestamp(),
    lastLoginAt: null,
  });
  return { uid: ref.id, role, displayName: name };
}

export async function makeSubteam(id = "programming", name = "Programming"): Promise<string> {
  await db().collection("subteams").doc(id).set({
    name,
    description: "",
    color: "green",
    discordChannelId: null,
    order: 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return id;
}

/** Signs in through the Auth emulator REST API, returning a real (emulator-signed) ID token. */
export async function emulatorIdToken(email: string, emailVerified = true, password = "test-password-1"): Promise<string> {
  try {
    await adminAuth().createUser({ email, password, emailVerified });
  } catch {
    // already exists
  }
  const res = await fetch(
    `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=x`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }) },
  );
  return ((await res.json()) as { idToken: string }).idToken;
}

export async function auditActions(): Promise<string[]> {
  const snap = await db().collection("auditLogs").get();
  return snap.docs.map((d) => d.get("action") as string);
}
