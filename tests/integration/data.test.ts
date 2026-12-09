import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/domain";
import { ForbiddenError } from "@/lib/permissions";
import { db } from "@/server/firebase-admin";
import { getPhases, listEvents, listJournalEntries, listMentions, getJournalEntry } from "@/server/queries";
import { sendSubteamSummary, DiscordError } from "@/server/services/discord";
import { createEvent } from "@/server/services/events";
import { createJournalEntry, deleteJournalEntry, moveJournalEntries, updateJournalEntry } from "@/server/services/journal";
import { markAllMentionsRead, markMentionsRead } from "@/server/services/notifications";
import { createProject, deleteProject } from "@/server/services/projects";
import { savePhases } from "@/server/services/settings";
import { addComment, createTask, deleteTask, updateChecklist, updateTask } from "@/server/services/tasks";
import { makeSubteam, makeUser, resetEmulators } from "./helpers";

let member: Actor, exec: Actor;
beforeEach(async () => {
  await resetEmulators();
  [member, exec] = await Promise.all([makeUser("member"), makeUser("executive")]);
  await makeSubteam();
});

describe("journal folders", () => {
  it("moves several entries at once, skips ones the person cannot see, and is for writers only", async () => {
    const a = await createJournalEntry(exec, { date: "2027-01-09", title: "A", body: "" });
    const b = await createJournalEntry(exec, { date: "2027-01-10", title: "B", body: "" });
    const hidden = await createJournalEntry(await makeUser("mentor"), { date: "2027-01-11", title: "C", body: "", visibleTo: "mentor" });
    await moveJournalEntries(exec, { ids: [a.id, b.id, hidden.id], folder: "Season" });
    expect((await listJournalEntries(exec)).map((e) => e.folder)).toEqual(["Season", "Season"]);
    expect((await db().collection("journal").doc(hidden.id).get()).get("folder")).toBe("");
    await moveJournalEntries(exec, { ids: [a.id], folder: "" });
    expect((await getJournalEntry(exec, a.id))?.folder).toBe("");
    await expect(moveJournalEntries(member, { ids: [a.id], folder: "x" })).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("season phases", () => {
  it("are saved by mentors, read back in date order, and refused to everyone else", async () => {
    const mentor = await makeUser("mentor");
    const list = [
      { name: "Build", startDate: "2027-01-18", endDate: "2027-02-23", color: "green" },
      { name: "Prototyping", startDate: "2027-01-04", endDate: "2027-01-17", color: "blue" },
    ];
    await savePhases(mentor, list);
    expect((await getPhases(mentor)).map((p) => [p.name, p.id.length > 0])).toEqual([["Prototyping", true], ["Build", true]]);
    await expect(savePhases(exec, list)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("journal persistence", () => {
  it("creates, updates, lists newest first, and deletes", async () => {
    const a = await createJournalEntry(exec, { date: "2027-01-09", title: "Kickoff", body: "Game reveal." });
    const b = await createJournalEntry(exec, { date: "2027-01-12", title: "", body: "" });
    await updateJournalEntry(exec, b.id, { date: "2027-01-12", title: "Day 3", body: "Prototype intake." });
    expect(await getJournalEntry(exec, b.id)).toMatchObject({ title: "Day 3", body: "Prototype intake.", authorId: exec.uid });
    expect((await listJournalEntries(exec)).map((e) => e.id)).toEqual([b.id, a.id]);
    await expect(updateJournalEntry(member, a.id, { date: "2027-01-09", title: "x", body: "" })).rejects.toBeInstanceOf(ForbiddenError);
    // Two people saving from the same starting text both keep their edits.
    const start = { date: "2027-01-09", title: "Kickoff", body: "Game reveal.\nStrategy.\nBuild plan." };
    await updateJournalEntry(exec, a.id, start);
    await updateJournalEntry(exec, a.id, { ...start, body: "Game reveal: rapid react.\nStrategy.\nBuild plan.", base: start });
    const merged = await updateJournalEntry(exec, a.id, { ...start, title: "Kickoff day", body: "Game reveal.\nStrategy.\nBuild plan: swerve.", base: start });
    expect(merged).toMatchObject({ title: "Kickoff day", body: "Game reveal: rapid react.\nStrategy.\nBuild plan: swerve." });
    await deleteJournalEntry(exec, a.id);
    expect((await db().collection("journal").get()).size).toBe(1);
  });
  it("keeps entries shared with executives away from members, and folders and sharing survive saves", async () => {
    const mentor = await makeUser("mentor");
    const e = await createJournalEntry(exec, { date: "2027-01-10", title: "Budget", body: "", folder: "Finance", visibleTo: "executive" });
    expect(await getJournalEntry(member, e.id)).toBeNull();
    expect(await listJournalEntries(member)).toEqual([]);
    expect(await getJournalEntry(mentor, e.id)).toMatchObject({ folder: "Finance", visibleTo: "executive" });
    // An autosave from an older editor without these fields leaves them alone.
    await updateJournalEntry(exec, e.id, { date: "2027-01-10", title: "Budget v2", body: "", base: { date: "2027-01-10", title: "Budget", body: "" } });
    expect(await getJournalEntry(exec, e.id)).toMatchObject({ title: "Budget v2", folder: "Finance", visibleTo: "executive" });
    // No one can hide an entry from themselves.
    await expect(createJournalEntry(exec, { date: "2027-01-10", visibleTo: "mentor" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(deleteJournalEntry(member, e.id)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe("old journal entries", () => {
  it("are not duplicated when first edited in the new editor, though written another way", async () => {
    const e = await createJournalEntry(exec, { date: "2027-01-10", title: "Parts" });
    await db().collection("journal").doc(e.id).update({ body: "* Intake\n* Shooter" });
    const base = { date: "2027-01-10", title: "Parts", body: "- Intake\n- Shooter" };
    const r = await updateJournalEntry(exec, e.id, { ...base, body: "- Intake: rollers\n- Shooter", base });
    expect(r.body).toBe("- Intake: rollers\n- Shooter");
  });
});

describe("journal mentions", () => {
  it("tell people newly mentioned who can read the entry, once, until they open it", async () => {
    const mentor = await makeUser("mentor");
    const at = (u: Actor) => `[@ id="user:${u.uid}" label="${u.displayName}"]`;
    const e = await createJournalEntry(exec, { date: "2027-01-10", title: "Pit plan" });
    const base = { date: "2027-01-10", title: "Pit plan", body: "" };
    await updateJournalEntry(exec, e.id, { ...base, body: `Ask ${at(member)} and ${at(mentor)} and ${at(exec)}`, base });
    expect(await listMentions(member)).toMatchObject([{ kind: "journal", targetId: e.id, title: "Pit plan", byName: exec.displayName }]);
    expect(await listMentions(mentor)).toHaveLength(1);
    expect(await listMentions(exec)).toHaveLength(0);
    // Saving again does not mention them again.
    const now = { ...base, body: `Ask ${at(member)} and ${at(mentor)} and ${at(exec)}` };
    await updateJournalEntry(exec, e.id, { ...now, body: now.body + " today", base: now });
    expect(await listMentions(member)).toHaveLength(1);
    await markMentionsRead(member, e.id);
    expect(await listMentions(member)).toHaveLength(0);
    expect(await listMentions(mentor)).toHaveLength(1);
    // People who cannot read the entry are not told about it.
    const hidden = await createJournalEntry(exec, { date: "2027-01-10", title: "Budget", visibleTo: "executive" });
    const hbase = { date: "2027-01-10", title: "Budget", body: "", visibleTo: "executive" as const };
    await updateJournalEntry(exec, hidden.id, { ...hbase, body: `Ask ${at(member)}`, base: hbase });
    expect(await listMentions(member)).toHaveLength(0);
    // A mention in an entry later kept to executives disappears for a member.
    const later = await createJournalEntry(exec, { date: "2027-01-11", title: "Scouting" });
    const lbase = { date: "2027-01-11", title: "Scouting", body: "" };
    const lnow = { ...lbase, body: `Ask ${at(member)}` };
    await updateJournalEntry(exec, later.id, { ...lnow, base: lbase });
    expect(await listMentions(member)).toHaveLength(1);
    await updateJournalEntry(exec, later.id, { ...lnow, visibleTo: "executive", base: lnow });
    expect(await listMentions(member)).toHaveLength(0);
  });
});

describe("card mentions", () => {
  it("tell people pinged in comments and descriptions, and clear when they open the card", async () => {
    const mentor = await makeUser("mentor");
    const at = (u: Actor) => `[@ id="user:${u.uid}" label="${u.displayName}"]`;
    const t = await createTask(exec, { title: "Mount camera", subteamId: "programming" });
    // Members can ping in comments. The writer is not told about their own ping.
    await addComment(member, t.id, { body: `${at(exec)} can you check\nthe bracket? ${at(member)}` });
    expect(await listMentions(exec)).toMatchObject([{ kind: "task", targetId: t.id, title: "Mount camera", byName: member.displayName }]);
    expect(await listMentions(member)).toHaveLength(0);
    // A description tells only the people newly added to it.
    await updateTask(exec, t.id, { description: `Ask ${at(mentor)}` });
    await updateTask(exec, t.id, { description: `Ask ${at(mentor)} and ${at(member)}` });
    expect(await listMentions(mentor)).toHaveLength(1);
    expect(await listMentions(member)).toHaveLength(1);
    await markMentionsRead(member, t.id, "taskId");
    expect(await listMentions(member)).toHaveLength(0);
    await markAllMentionsRead(mentor);
    expect(await listMentions(mentor)).toHaveLength(0);
    // A deleted card's pings drop out.
    await deleteTask(exec, t.id);
    expect(await listMentions(exec)).toHaveLength(0);
  });
});

describe("checklists", () => {
  it("keep every tick when people work through a list at once; members tick but do not change the list", async () => {
    const t = await createTask(exec, { title: "Wire robot", subteamId: "programming" });
    await updateChecklist(exec, t.id, { op: "addList", listId: "l1", title: "Wiring" });
    for (const id of ["a", "b", "c"]) await updateChecklist(exec, t.id, { op: "addItem", listId: "l1", itemId: id, text: `Item ${id}` });
    await Promise.all([
      updateChecklist(member, t.id, { op: "toggleItem", listId: "l1", itemId: "a", done: true }),
      updateChecklist(exec, t.id, { op: "toggleItem", listId: "l1", itemId: "c", done: true }),
    ]);
    const stored = (await db().doc(`tasks/${t.id}`).get()).get("checklists");
    expect(stored[0].items.map((i: { id: string; done: boolean }) => `${i.id}:${i.done}`).sort()).toEqual(["a:true", "b:false", "c:true"]);
    await expect(updateChecklist(member, t.id, { op: "addItem", listId: "l1", itemId: "d", text: "x" })).rejects.toBeInstanceOf(ForbiddenError);
    await expect(updateChecklist(exec, t.id, { op: "addItem", listId: "l1", itemId: "e", text: "  " })).rejects.toThrow("Item is required");
  }, 20_000);
});

describe("calendar retrieval", () => {
  it("returns events overlapping a range, including ones that started earlier", async () => {
    await createEvent(exec, { title: "Before", type: "build", startDate: "2027-01-01" });
    await createEvent(exec, { title: "Spans", type: "competition", startDate: "2027-01-08", endDate: "2027-01-11" });
    await createEvent(exec, { title: "Inside", type: "meeting", startDate: "2027-01-15" });
    await createEvent(exec, { title: "After", type: "meeting", startDate: "2027-02-15" });
    await expect(createEvent(member, { title: "x", type: "meeting", startDate: "2027-01-15" })).rejects.toBeInstanceOf(ForbiddenError);
    expect((await listEvents(exec, "2027-01-10", "2027-01-31")).map((e) => e.title)).toEqual(["Spans", "Inside"]);
  });
});

describe("projects", () => {
  it("deleting a project keeps its tasks and detaches them", async () => {
    const p = await createProject(exec, { name: "Climber" });
    const t = await createTask(exec, { title: "Hook", subteamId: "programming", projectId: p.id });
    await expect(deleteProject(member, p.id)).rejects.toBeInstanceOf(ForbiddenError);
    await deleteProject(exec, p.id);
    expect((await db().doc(`tasks/${t.id}`).get()).get("projectId")).toBeNull();
  });
});

describe("discord delivery", () => {
  it("posts through the bot to the subteam channel, with mentions disabled", async () => {
    vi.stubEnv("DISCORD_BOT_TOKEN", "test-token");
    await db().doc("subteams/programming").update({ discordChannelId: "123456789012345678" });
    await createTask(exec, { title: "Mount camera", subteamId: "programming" });
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    await sendSubteamSummary(exec, "programming", fetchMock as unknown as typeof fetch);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://discord.com/api/v10/channels/123456789012345678/messages");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bot test-token");
    const body = JSON.parse(init.body as string);
    expect(body.content).toContain("Mount camera");
    expect(body.allowed_mentions).toEqual({ parse: [] });
    vi.unstubAllEnvs();
  });

  it("reports Discord errors clearly and refuses members", async () => {
    vi.stubEnv("DISCORD_WEBHOOK_URL", "https://discord.com/api/webhooks/1/abc");
    const fetchMock = vi.fn(async () => new Response("", { status: 403 }));
    await expect(sendSubteamSummary(exec, "programming", fetchMock as unknown as typeof fetch)).rejects.toThrow(/cannot post/);
    await expect(sendSubteamSummary(member, "programming", fetchMock as unknown as typeof fetch)).rejects.toBeInstanceOf(ForbiddenError);
    vi.unstubAllEnvs();
  });

  it("retries once after a short rate limit or server error", async () => {
    vi.stubEnv("DISCORD_WEBHOOK_URL", "https://discord.com/api/webhooks/1/abc");
    const limited = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 429, headers: { "retry-after": "0.01" } }))
      .mockResolvedValue(new Response("{}", { status: 200 }));
    await sendSubteamSummary(exec, "programming", limited as unknown as typeof fetch);
    expect(limited).toHaveBeenCalledTimes(2);
    const down = vi.fn(async () => new Response("", { status: 503 }));
    await expect(sendSubteamSummary(exec, "programming", down as unknown as typeof fetch)).rejects.toThrow(/503/);
    expect(down).toHaveBeenCalledTimes(2);
    vi.unstubAllEnvs();
  });

  it("says so when nothing is configured", async () => {
    vi.stubEnv("DISCORD_BOT_TOKEN", "");
    vi.stubEnv("DISCORD_WEBHOOK_URL", "");
    await expect(sendSubteamSummary(exec, "programming")).rejects.toBeInstanceOf(DiscordError);
    vi.unstubAllEnvs();
  });
});
