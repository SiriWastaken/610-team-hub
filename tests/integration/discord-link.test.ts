import { Timestamp } from "firebase-admin/firestore";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/firebase-admin";
import { actorForDiscord, createLinkCode, linkDiscord, unlinkDiscord } from "@/server/services/discord-link";
import { saveDiscordSettings } from "@/server/services/settings";
import { getDiscordSettings } from "@/server/queries";
import { makeUser, resetEmulators } from "./helpers";

beforeEach(resetEmulators);

describe("linking Discord", () => {
  it("ties a Discord account to the person who made the code, once, and lets them unlink", async () => {
    const exec = await makeUser("executive");
    const other = await makeUser("member");
    const code = await createLinkCode(exec);
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(await linkDiscord(code.toLowerCase(), "111111111111111111")).toBe("executive");
    expect(await actorForDiscord("111111111111111111")).toMatchObject({ uid: exec.uid, role: "executive" });
    await expect(linkDiscord(code, "111111111111111111")).rejects.toThrow(/not valid/);
    // The same Discord account cannot be on two people.
    await expect(linkDiscord(await createLinkCode(other), "111111111111111111")).rejects.toThrow(/already linked/);
    await unlinkDiscord(exec.uid);
    expect(await actorForDiscord("111111111111111111")).toBeNull();
  });
  it("refuses an expired code and a disabled person", async () => {
    const exec = await makeUser("executive");
    const code = await createLinkCode(exec);
    await db().collection("discordLinks").doc(code).update({ expiresAt: Timestamp.fromMillis(Date.now() - 1000) });
    await expect(linkDiscord(code, "222222222222222222")).rejects.toThrow(/not valid/);
    await linkDiscord(await createLinkCode(exec), "222222222222222222");
    await db().collection("users").doc(exec.uid).update({ disabled: true });
    expect(await actorForDiscord("222222222222222222")).toBeNull();
  });
});

describe("discord settings", () => {
  it("are saved by mentors only and read back with defaults filled in", async () => {
    const mentor = await makeUser("mentor");
    expect((await getDiscordSettings(mentor)).reminder.enabled).toBe(false);
    await saveDiscordSettings(mentor, {
      execRoleId: "123456789012345678",
      execChannelId: "",
      reminder: { enabled: true, days: [2, 4], time: "16:00", message: "Agenda please", agendaUrl: "https://docs.example/a", keyword: "exec" },
    });
    expect(await getDiscordSettings(mentor)).toMatchObject({ execRoleId: "123456789012345678", execChannelId: null, reminder: { days: [2, 4], time: "16:00" } });
    await expect(saveDiscordSettings(await makeUser("executive"), {})).rejects.toThrow();
  });
});
