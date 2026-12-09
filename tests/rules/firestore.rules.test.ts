import { readFileSync } from "node:fs";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { Bytes, doc, getDoc, serverTimestamp, setDoc, updateDoc, deleteDoc } from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";

let env: RulesTestEnvironment;

beforeAll(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080").split(":");
  env = await initializeTestEnvironment({
    projectId: "demo-teamhub-test",
    firestore: { rules: readFileSync("firestore.rules", "utf8"), host, port: Number(port) },
  });
});
afterAll(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const fs = ctx.firestore();
    await setDoc(doc(fs, "users/member"), { role: "member", disabled: false });
    await setDoc(doc(fs, "users/exec"), { role: "executive", disabled: false });
    await setDoc(doc(fs, "users/mentor"), { role: "mentor", disabled: false });
    await setDoc(doc(fs, "users/gone"), { role: "executive", disabled: true });
    await setDoc(doc(fs, "tasks/t1"), { title: "Intake", subteamId: "programming" });
    await setDoc(doc(fs, "invitations/a@b.test"), { role: "member" });
    await setDoc(doc(fs, "auditLogs/l1"), { action: "x" });
    await setDoc(doc(fs, "journal/open"), { title: "Kickoff" });
    await setDoc(doc(fs, "notifications/n1"), { uid: "member", entryId: "open" });
    await setDoc(doc(fs, "journal/execs"), { title: "Budget", visibleTo: "executive" });
    await setDoc(doc(fs, "journal/mentors"), { title: "Reviews", visibleTo: "mentor" });
    await setDoc(doc(fs, "resources/alpha"), { name: "Alpha", kind: "robot" });
    await setDoc(doc(fs, "agendas/2027-01-09"), { date: "2027-01-09", status: "published" });
    await setDoc(doc(fs, "agendas/2027-01-10"), { date: "2027-01-10", status: "draft" });
    await setDoc(doc(fs, "agendaItems/live"), { date: "2027-01-09", title: "Drive practice", resourceIds: ["alpha"] });
    await setDoc(doc(fs, "agendaItems/draft"), { date: "2027-01-10", title: "Auto tuning", resourceIds: ["alpha"] });
  });
});

const as = (uid: string) => env.authenticatedContext(uid).firestore();

describe("reads", () => {
  it("active users can read shared team data", async () => {
    await assertSucceeds(getDoc(doc(as("member"), "tasks/t1")));
    await assertSucceeds(getDoc(doc(as("member"), "users/exec")));
  });
  it("signed-out, uninvited, and disabled users cannot", async () => {
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "tasks/t1")));
    await assertFails(getDoc(doc(as("stranger"), "tasks/t1")));
    await assertFails(getDoc(doc(as("gone"), "tasks/t1")));
  });
  it("only mentors can read invitations and audit logs", async () => {
    await assertFails(getDoc(doc(as("exec"), "invitations/a@b.test")));
    await assertFails(getDoc(doc(as("member"), "auditLogs/l1")));
    await assertSucceeds(getDoc(doc(as("mentor"), "invitations/a@b.test")));
    await assertSucceeds(getDoc(doc(as("mentor"), "auditLogs/l1")));
  });
  it("journal entries are readable only by the roles they are shared with", async () => {
    await assertSucceeds(getDoc(doc(as("member"), "journal/open")));
    await assertFails(getDoc(doc(as("member"), "journal/execs")));
    await assertSucceeds(getDoc(doc(as("exec"), "journal/execs")));
    await assertFails(getDoc(doc(as("exec"), "journal/mentors")));
    await assertSucceeds(getDoc(doc(as("mentor"), "journal/mentors")));
    await assertFails(getDoc(doc(as("gone"), "journal/open")));
  });
  it("agenda entries are readable by everyone once published, and by executives and mentors as drafts", async () => {
    for (const uid of ["member", "exec", "mentor"]) {
      await assertSucceeds(getDoc(doc(as(uid), "agendaItems/live")));
      await assertSucceeds(getDoc(doc(as(uid), "agendas/2027-01-10")));
      await assertSucceeds(getDoc(doc(as(uid), "resources/alpha")));
    }
    await assertFails(getDoc(doc(as("member"), "agendaItems/draft")));
    await assertSucceeds(getDoc(doc(as("exec"), "agendaItems/draft")));
    await assertSucceeds(getDoc(doc(as("mentor"), "agendaItems/draft")));
    await assertFails(getDoc(doc(as("gone"), "agendaItems/live")));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "resources/alpha")));
  });
  it("mentions are readable only by the person mentioned", async () => {
    await assertSucceeds(getDoc(doc(as("member"), "notifications/n1")));
    await assertFails(getDoc(doc(as("mentor"), "notifications/n1")));
  });
  it("unknown collections are closed", async () => {
    await assertFails(getDoc(doc(as("mentor"), "secrets/x")));
  });
});

describe("writes are server-only", () => {
  it("no client can write tasks, even mentors", async () => {
    for (const uid of ["member", "exec", "mentor"]) {
      await assertFails(setDoc(doc(as(uid), "tasks/new"), { title: "x" }));
      await assertFails(updateDoc(doc(as(uid), "tasks/t1"), { title: "y" }));
      await assertFails(updateDoc(doc(as(uid), "tasks/t1"), { critical: true }));
      await assertFails(deleteDoc(doc(as(uid), "tasks/t1")));
    }
  });
  it("comments are server-only too, for reads and writes", async () => {
    await env.withSecurityRulesDisabled((ctx) => setDoc(doc(ctx.firestore(), "tasks/t1/comments/c1"), { body: "hi", authorId: "member" }));
    for (const uid of ["member", "exec", "mentor"]) {
      await assertFails(getDoc(doc(as(uid), "tasks/t1/comments/c1")));
      await assertFails(setDoc(doc(as(uid), "tasks/t1/comments/c2"), { body: "x", authorId: uid }));
      await assertFails(deleteDoc(doc(as(uid), "tasks/t1/comments/c1")));
    }
  });
  it("no client can book a robot, publish an agenda or add a robot, even mentors", async () => {
    for (const uid of ["member", "exec", "mentor"]) {
      await assertFails(setDoc(doc(as(uid), "agendaItems/new"), { date: "2027-01-09", title: "x", resourceIds: ["alpha"] }));
      await assertFails(updateDoc(doc(as(uid), "agendaItems/live"), { startTime: "09:00" }));
      await assertFails(deleteDoc(doc(as(uid), "agendaItems/live")));
      await assertFails(updateDoc(doc(as(uid), "agendas/2027-01-10"), { status: "published" }));
      await assertFails(setDoc(doc(as(uid), "resources/beta"), { name: "Beta", kind: "robot" }));
    }
  });
  it("users cannot elevate their own role or create a profile", async () => {
    await assertFails(updateDoc(doc(as("member"), "users/member"), { role: "mentor" }));
    await assertFails(updateDoc(doc(as("exec"), "users/exec"), { role: "mentor" }));
    await assertFails(setDoc(doc(as("stranger"), "users/stranger"), { role: "mentor" }));
  });
  it("nobody can forge invitations or audit entries", async () => {
    await assertFails(setDoc(doc(as("mentor"), "invitations/me@x.test"), { role: "mentor" }));
    await assertFails(setDoc(doc(as("mentor"), "auditLogs/fake"), { action: "x" }));
  });
});

describe("journal live-editing updates", () => {
  const update = (uid: string, over: object = {}) => ({ u: Bytes.fromUint8Array(new Uint8Array([1, 2, 3])), by: uid, at: serverTimestamp(), ...over });
  const asAdmin = () => env.authenticatedContext("member", { admin: true }).firestore();

  it("executives and mentors can append and read updates on entries they can see", async () => {
    await assertSucceeds(setDoc(doc(as("exec"), "journal/open/ydoc/a"), update("exec")));
    await assertSucceeds(setDoc(doc(as("mentor"), "journal/execs/ydoc/a"), update("mentor")));
    await assertSucceeds(getDoc(doc(as("member"), "journal/open/ydoc/a")));
  });
  it("members and signed-out users cannot write", async () => {
    await assertFails(setDoc(doc(as("member"), "journal/open/ydoc/b"), update("member")));
    await assertFails(setDoc(doc(env.unauthenticatedContext().firestore(), "journal/open/ydoc/b"), update("x")));
  });
  it("hidden entries stay hidden, for reading and writing", async () => {
    await assertFails(getDoc(doc(as("member"), "journal/execs/ydoc/a")));
    await assertFails(setDoc(doc(as("exec"), "journal/mentors/ydoc/b"), update("exec")));
  });
  it("updates must be bytes, signed with your own id, stamped by the server, and small", async () => {
    await assertFails(setDoc(doc(as("exec"), "journal/open/ydoc/c"), update("mentor")));
    await assertFails(setDoc(doc(as("exec"), "journal/open/ydoc/c"), update("exec", { u: "text" })));
    await assertFails(setDoc(doc(as("exec"), "journal/open/ydoc/c"), update("exec", { at: new Date(0) })));
    await assertFails(setDoc(doc(as("exec"), "journal/open/ydoc/c"), update("exec", { extra: 1 })));
    await assertFails(setDoc(doc(as("exec"), "journal/open/ydoc/c"), update("exec", { u: Bytes.fromUint8Array(new Uint8Array(600_000)) })));
  });
  it("updates cannot be changed or deleted by clients", async () => {
    await assertSucceeds(setDoc(doc(as("exec"), "journal/open/ydoc/d"), update("exec")));
    await assertFails(updateDoc(doc(as("exec"), "journal/open/ydoc/d"), { by: "mentor" }));
    await assertFails(deleteDoc(doc(as("mentor"), "journal/open/ydoc/d")));
  });
  it("a server-issued admin claim opens restricted entries", async () => {
    await assertSucceeds(setDoc(doc(asAdmin(), "journal/mentors/ydoc/e"), update("member")));
    await assertSucceeds(getDoc(doc(asAdmin(), "journal/mentors/ydoc/e")));
  });
});
