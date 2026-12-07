import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/lib/domain";
import { ForbiddenError } from "@/lib/permissions";
import { ValidationError } from "@/lib/validation";
import { db } from "@/server/firebase-admin";
import { listAgenda, listResources } from "@/server/queries";
import { createAgendaItem, deleteAgendaItem, setAgendaStatus, updateAgendaItem } from "@/server/services/agenda";
import { ConflictError, NotFoundError } from "@/server/services/common";
import { createResource, renameResource, setResourceArchived } from "@/server/services/resources";
import { auditActions, makeSubteam, makeUser, resetEmulators } from "./helpers";

const D = "2027-01-09";
let member: Actor, exec: Actor, alpha: string, beta: string, subteam: string;
const entry = (over: Record<string, unknown> = {}) => ({ date: D, title: "Drive practice", startTime: "15:00", endTime: "17:00", resourceIds: [alpha], ...over });

beforeEach(async () => {
  await resetEmulators();
  [member, exec] = await Promise.all([makeUser("member"), makeUser("executive")]);
  subteam = await makeSubteam();
  alpha = (await createResource(exec, { name: "Alpha" })).id;
  beta = (await createResource(exec, { name: "Beta" })).id;
});

describe("agenda permissions", () => {
  it("lets only executives and up manage entries, publish, and manage robots", async () => {
    await expect(createAgendaItem(member, entry())).rejects.toBeInstanceOf(ForbiddenError);
    const item = await createAgendaItem(exec, entry());
    await expect(updateAgendaItem(member, item.id, { title: "Mine" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteAgendaItem(member, item.id)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setAgendaStatus(member, { date: D, status: "published" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(createResource(member, { name: "Gamma" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(renameResource(member, alpha, "A")).rejects.toBeInstanceOf(ForbiddenError);
    await expect(setResourceArchived(member, alpha, true)).rejects.toBeInstanceOf(ForbiddenError);
    // ADMIN_EMAILS admins can, whatever their role.
    await expect(createAgendaItem({ ...member, admin: true }, entry({ startTime: "08:00", endTime: "09:00" }))).resolves.toBeTruthy();
  });

  it("hides draft days from members until published, and back again when unpublished", async () => {
    await createAgendaItem(exec, entry());
    expect((await listAgenda(member, D, D)).items).toEqual([]);
    expect((await listAgenda(exec, D, D)).days).toMatchObject([{ date: D, status: "draft" }]);
    await setAgendaStatus(exec, { date: D, status: "published" });
    const seen = await listAgenda(member, D, D);
    expect(seen.days).toMatchObject([{ date: D, status: "published", publishedBy: exec.uid }]);
    expect(seen.items.map((i) => i.title)).toEqual(["Drive practice"]);
    await setAgendaStatus(exec, { date: D, status: "draft" });
    expect(await listAgenda(member, D, D)).toEqual({ days: [], items: [] });
    expect(await auditActions()).toEqual(expect.arrayContaining(["agenda.publish", "agenda.unpublish"]));
  });

  it("will not publish an empty day", async () => {
    await expect(setAgendaStatus(exec, { date: D, status: "published" })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe("agenda entries", () => {
  it("create, edit, move and delete, keeping fields not sent", async () => {
    const item = await createAgendaItem(exec, entry({ subteamIds: [subteam], location: "Shop", category: "drive_practice", notes: "Bring batteries" }));
    expect(item).toMatchObject({ rev: 1, subteamIds: [subteam], resourceIds: [alpha], createdBy: exec.uid });
    // A drag sends only the new times.
    const moved = await updateAgendaItem(exec, item.id, { startTime: "18:00", endTime: "19:30" });
    expect(moved).toMatchObject({ startTime: "18:00", endTime: "19:30", location: "Shop", notes: "Bring batteries", rev: 2 });
    // Moving to another day creates that day as a draft.
    await updateAgendaItem(exec, item.id, { date: "2027-01-10" });
    expect((await listAgenda(exec, "2027-01-10", "2027-01-10")).days).toMatchObject([{ status: "draft" }]);
    await expect(updateAgendaItem(exec, item.id, { endTime: "17:00" })).rejects.toThrow("End time must be after the start time");
    await deleteAgendaItem(exec, item.id);
    expect((await db().collection("agendaItems").get()).size).toBe(0);
    await expect(deleteAgendaItem(exec, item.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(await auditActions()).toContain("agenda.delete");
  });

  it("refuses an edit made from an out-of-date copy", async () => {
    const item = await createAgendaItem(exec, entry());
    await updateAgendaItem(exec, item.id, { title: "Drive practice: auto", rev: 1 });
    await expect(updateAgendaItem(exec, item.id, { title: "Old copy", rev: 1 })).rejects.toBeInstanceOf(ConflictError);
    expect((await listAgenda(exec, D, D)).items[0]).toMatchObject({ title: "Drive practice: auto", rev: 2 });
  });

  it("rejects missing subteams and robots, and new bookings of retired robots", async () => {
    await expect(createAgendaItem(exec, entry({ subteamIds: ["nope"] }))).rejects.toBeInstanceOf(ValidationError);
    await expect(createAgendaItem(exec, entry({ resourceIds: ["nope"] }))).rejects.toBeInstanceOf(ValidationError);
    const kept = await createAgendaItem(exec, entry());
    await setResourceArchived(exec, alpha, true);
    await expect(createAgendaItem(exec, entry({ startTime: "08:00", endTime: "09:00" }))).rejects.toThrow("Alpha is retired");
    // An entry that already had the robot can still be edited.
    await expect(updateAgendaItem(exec, kept.id, { title: "Still fine" })).resolves.toMatchObject({ resourceIds: [alpha] });
  });
});

describe("robot reservations", () => {
  it("refuse overlapping bookings of the same robot, on create and on edit", async () => {
    await createAgendaItem(exec, entry());
    await expect(createAgendaItem(exec, entry({ title: "Auto tuning", startTime: "16:00", endTime: "18:00" }))).rejects.toThrow(
      'Alpha is already booked 3 to 5 PM for "Drive practice"',
    );
    // A different robot at the same time is fine, and so is the same robot back to back.
    const other = await createAgendaItem(exec, entry({ title: "Auto tuning", resourceIds: [beta] }));
    await createAgendaItem(exec, entry({ title: "Pit check", startTime: "17:00", endTime: "17:30" }));
    await expect(updateAgendaItem(exec, other.id, { resourceIds: [beta, alpha] })).rejects.toBeInstanceOf(ConflictError);
    await expect(updateAgendaItem(exec, other.id, { startTime: "13:00", endTime: "15:00", resourceIds: [alpha, beta] })).resolves.toBeTruthy();
  });

  it("let an entry keep its own robot when it is moved over its old time", async () => {
    const item = await createAgendaItem(exec, entry());
    await expect(updateAgendaItem(exec, item.id, { startTime: "16:00", endTime: "18:00" })).resolves.toMatchObject({ startTime: "16:00" });
  });

  it("only one of several simultaneous bookings of the same robot wins", async () => {
    const attempts = Array.from({ length: 6 }, (_, i) =>
      createAgendaItem(exec, entry({ title: `Attempt ${i}`, startTime: `15:${String(i * 5).padStart(2, "0")}`, endTime: "16:30" })),
    );
    const results = await Promise.allSettled(attempts);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason instanceof ConflictError)).toBe(true);
    expect((await db().collection("agendaItems").get()).size).toBe(1);
  });

  it("two simultaneous moves into the same free slot cannot both succeed", async () => {
    const a = await createAgendaItem(exec, entry({ title: "A", startTime: "09:00", endTime: "10:00" }));
    const b = await createAgendaItem(exec, entry({ title: "B", startTime: "11:00", endTime: "12:00" }));
    const results = await Promise.allSettled([
      updateAgendaItem(exec, a.id, { startTime: "14:00", endTime: "15:00" }),
      updateAgendaItem(exec, b.id, { startTime: "14:30", endTime: "15:00" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
  });
});

describe("robots", () => {
  it("are listed in order, need distinct names, and can be renamed, retired and restored", async () => {
    expect((await listResources(exec)).map((r) => [r.name, r.kind])).toEqual([["Alpha", "robot"], ["Beta", "robot"]]);
    await expect(createResource(exec, { name: "alpha" })).rejects.toBeInstanceOf(ValidationError);
    await expect(renameResource(exec, beta, "ALPHA")).rejects.toBeInstanceOf(ValidationError);
    await renameResource(exec, beta, "Practice bot");
    await setResourceArchived(exec, alpha, true);
    // A retired robot's name can be reused, but then the old one cannot come back under it.
    const again = await createResource(exec, { name: "Alpha" });
    await expect(setResourceArchived(exec, alpha, false)).rejects.toBeInstanceOf(ValidationError);
    await setResourceArchived(exec, again.id, true);
    await setResourceArchived(exec, alpha, false);
    expect((await listResources(exec)).map((r) => `${r.name}${r.archived ? " (retired)" : ""}`)).toEqual(["Alpha", "Practice bot", "Alpha (retired)"]);
  });
});
