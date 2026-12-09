import { beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/lib/domain";
import { db } from "@/server/firebase-admin";
import { runCommand, type Interaction } from "@/server/discord-interactions";
import { createLinkCode, linkDiscord } from "@/server/services/discord-link";
import { createTask } from "@/server/services/tasks";
import { makeSubteam, makeUser, resetEmulators } from "./helpers";

const opts = (o: Record<string, string>) => Object.entries(o).map(([name, value]) => ({ name, value }));
/** A slash command as Discord sends it: `/tasks add title:...` is the command "tasks" with the subcommand "add". */
const slash = (discordId: string, name: string, subcommand?: string, options: Record<string, string> = {}, channel = "c1"): Interaction => ({
  type: 2,
  token: "t",
  application_id: "a",
  channel_id: channel,
  member: { user: { id: discordId } },
  data: { name, options: subcommand ? [{ name: subcommand, options: opts(options) }] : opts(options) },
});
const link = async (actor: Actor, discordId: string) => linkDiscord(await createLinkCode(actor), discordId);

let exec: Actor, member: Actor;
beforeEach(async () => {
  await resetEmulators();
  [exec, member] = await Promise.all([makeUser("executive"), makeUser("member")]);
  await makeSubteam();
  await db().collection("subteams").doc("programming").update({ discordChannelId: "c1" });
});

describe("slash commands", () => {
  it("shows the board to anyone, using the channel's subteam", async () => {
    await createTask(exec, { title: "Tune the PID", subteamId: "programming" });
    const [text] = await runCommand(slash("999", "tasks", "board"));
    expect(text).toContain("**Programming: outstanding tasks**");
    expect(text).toContain("Tune the PID");
  });
  it("links an account, then adds a task as that person with a due date", async () => {
    expect((await runCommand(slash("111", "tasks", "add", { title: "Wire the climber" })))[0]).toContain("not linked");
    expect((await runCommand(slash("111", "link", undefined, { code: (await createLinkCode(exec)).toLowerCase() })))[0]).toBe("Linked to **executive** in Team Hub.");
    const [reply] = await runCommand(slash("111", "tasks", "add", { title: "Wire the climber", due: "2027-01-20" }));
    expect(reply).toBe("Added **Wire the climber** to Programming, due 2027-01-20.");
    const tasks = await db().collection("tasks").get();
    expect(tasks.docs.map((d) => [d.get("title"), d.get("createdBy")])).toEqual([["Wire the climber", exec.uid]]);
    expect((await runCommand(slash("111", "tasks", "add", { title: "x", due: "someday" })))[0]).toContain("could not read");
  });
  it("lists and finishes your own tasks, and follows the same roles as the website", async () => {
    await link(exec, "111");
    await link(member, "222");
    const mine = await createTask(exec, { title: "Mine", subteamId: "programming", assigneeIds: [exec.uid] });
    const theirs = await createTask(exec, { title: "Theirs", subteamId: "programming", assigneeIds: [member.uid] });
    const [list] = await runCommand(slash("111", "tasks", "mine"));
    expect(list).toContain("Mine");
    expect(list).not.toContain("Theirs");
    expect((await runCommand(slash("111", "tasks", "done", { task: mine.id })))[0]).toBe("Marked **Mine** done.");
    expect((await db().collection("tasks").doc(mine.id).get()).get("status")).toBe("completed");
    // Ticking a card needs an executive, so a member is refused, as on the website.
    expect((await runCommand(slash("222", "tasks", "done", { task: theirs.id })))[0]).toContain("permission");
    expect((await runCommand(slash("111", "tasks", "done", { task: theirs.id })))[0]).toContain("could not find");
  });
  it("unlinks, and never throws on a bad code", async () => {
    await link(exec, "111");
    expect((await runCommand(slash("111", "unlink")))[0]).toBe("Unlinked.");
    expect((await runCommand(slash("111", "unlink")))[0]).toContain("was not linked");
    expect((await runCommand(slash("111", "link", undefined, { code: "NOPE12" })))[0]).toContain("not valid");
  });
});
