// Production bootstrap: sets someone's role without the app. Run with Admin credentials:
//   FIREBASE_SERVICE_ACCOUNT_KEY='{"...":"..."}' GCLOUD_PROJECT=<project> node scripts/grant-role.ts someone@example.com executive
// The role is member, executive or mentor (default mentor). If the person has signed in before, their role
// changes now. Otherwise an invitation with that role is created and applied on their first Google sign-in.
import { cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const email = process.argv[2]?.trim().toLowerCase();
const role = process.argv[3] ?? "mentor";
if (!email || !email.includes("@") || !["member", "executive", "mentor"].includes(role)) {
  console.error("Usage: node scripts/grant-role.ts <email> [member|executive|mentor]");
  process.exit(1);
}
const key = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
initializeApp(key ? { credential: cert(JSON.parse(key)), projectId: process.env.GCLOUD_PROJECT } : { projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();

const users = await db.collection("users").where("email", "==", email).limit(1).get();
const audit = { actorId: "cli", actorName: "grant-role script", targetType: "user", createdAt: FieldValue.serverTimestamp() };
if (!users.empty) {
  await users.docs[0].ref.update({ role, disabled: false });
  await db.collection("auditLogs").add({ ...audit, action: "user.role", targetId: users.docs[0].id, summary: `Set ${email} to ${role}` });
  console.log(`${email} is now ${role}.`);
} else {
  await db.doc(`invitations/${email}`).set({ role, invitedBy: "cli", createdAt: FieldValue.serverTimestamp(), acceptedAt: null });
  await db.collection("auditLogs").add({ ...audit, action: "invitation.create", targetId: email, summary: `Invited ${email} as ${role}` });
  console.log(`Invited ${email} as ${role}. It applies on their first sign-in.`);
}
