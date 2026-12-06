// Production bootstrap: lets the first mentor in. Run once with Admin credentials:
//   FIREBASE_SERVICE_ACCOUNT_KEY='{"...":"..."}' GCLOUD_PROJECT=<project> node scripts/grant-mentor.ts someone@example.com
// If the person has signed in before, their role becomes mentor. Otherwise a mentor invitation is created
// and applied on their first Google sign-in.
import { cert, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const email = process.argv[2]?.trim().toLowerCase();
if (!email || !email.includes("@")) {
  console.error("Usage: node scripts/grant-mentor.ts <email>");
  process.exit(1);
}
const key = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
initializeApp(key ? { credential: cert(JSON.parse(key)), projectId: process.env.GCLOUD_PROJECT } : { projectId: process.env.GCLOUD_PROJECT });
const db = getFirestore();

const users = await db.collection("users").where("email", "==", email).limit(1).get();
const audit = { actorId: "cli", actorName: "grant-mentor script", targetType: "user", createdAt: FieldValue.serverTimestamp() };
if (!users.empty) {
  await users.docs[0].ref.update({ role: "mentor", disabled: false });
  await db.collection("auditLogs").add({ ...audit, action: "user.role", targetId: users.docs[0].id, summary: `Granted mentor to ${email}` });
  console.log(`${email} is now a mentor.`);
} else {
  await db.doc(`invitations/${email}`).set({ role: "mentor", invitedBy: "cli", createdAt: FieldValue.serverTimestamp(), acceptedAt: null });
  await db.collection("auditLogs").add({ ...audit, action: "invitation.create", targetId: email, summary: `Invited ${email} as mentor` });
  console.log(`Invited ${email} as mentor. They become a mentor on first sign-in.`);
}
