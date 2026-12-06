// Production bootstrap: sets someone's role without the app. Reads the project and service account key
// from .env.local (or the environment), then:
//   node scripts/grant-role.mts someone@crescentschool.org executive
// The role is member, executive or mentor (default mentor). If the person has signed in before, their role
// changes now. Otherwise an invitation with that role is created and applied on their first Google sign-in.
import { existsSync } from "node:fs";
import { cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

if (!process.env.FIREBASE_SERVICE_ACCOUNT_KEY && existsSync(".env.local")) process.loadEnvFile(".env.local");
const fail = (message: string): never => {
  console.error(`grant-role: ${message}`);
  process.exit(1);
};
if (process.env.FIRESTORE_EMULATOR_HOST) fail("FIRESTORE_EMULATOR_HOST is set, so this would only change the emulator. Unset it to change the real project.");
const projectId = process.env.GCLOUD_PROJECT;
const key = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
if (!projectId || !key) fail("GCLOUD_PROJECT and FIREBASE_SERVICE_ACCOUNT_KEY must be set, in .env.local or the environment.");
// Without this, a bad network or key retries quietly for minutes.
setTimeout(() => fail("No answer from Firestore after 30 seconds. Check your connection and the service account key."), 30_000).unref();

const email = process.argv[2]?.trim().toLowerCase();
const role = process.argv[3] ?? "mentor";
if (!email || !email.includes("@") || !["member", "executive", "mentor"].includes(role)) {
  console.error("Usage: node scripts/grant-role.mts <email> [member|executive|mentor]");
  process.exit(1);
}
let credential;
try {
  credential = cert(JSON.parse(key!));
} catch {
  fail("FIREBASE_SERVICE_ACCOUNT_KEY is not valid service account JSON. Paste the whole file on one line, in single quotes.");
}
initializeApp({ credential, projectId });
const db = getFirestore();

try {
  console.log(`Connecting to ${projectId}...`);
  const users = await db.collection("users").where("email", "==", email).limit(1).get();
  const audit = { actorId: "cli", actorName: "grant-role script", targetType: "user", createdAt: FieldValue.serverTimestamp() };
  if (!users.empty) {
    await users.docs[0].ref.update({ role, disabled: false });
    await db.collection("auditLogs").add({ ...audit, action: "user.role", targetId: users.docs[0].id, summary: `Set ${email} to ${role}` });
    console.log(`Done: ${email} is now ${role} in ${projectId}.`);
  } else {
    await db.doc(`invitations/${email}`).set({ role, invitedBy: "cli", createdAt: FieldValue.serverTimestamp(), acceptedAt: null });
    await db.collection("auditLogs").add({ ...audit, action: "invitation.create", targetId: email, summary: `Invited ${email} as ${role}` });
    console.log(`Done: invited ${email} as ${role} in ${projectId}. It applies on their first sign-in.`);
  }
} catch (e) {
  fail(`Firestore refused the change: ${(e as Error).message}`);
}
process.exit(0);
