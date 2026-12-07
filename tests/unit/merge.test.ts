import { describe, expect, it } from "vitest";
import { mentionedUsers, mentionTone, splitMentions } from "@/lib/mentions";
import { mergeField, mergeText, shiftCaret } from "@/lib/merge";

const base = ["Intake", "Shooter", "Climber", "Notes"].join("\n");

describe("mergeText never loses anyone's writing", () => {
  it("keeps both people's edits to different lines", () => {
    const mine = base.replace("Intake", "Intake: rollers swapped");
    const theirs = base.replace("Climber", "Climber: hooks bent");
    expect(mergeText(base, mine, theirs)).toBe(["Intake: rollers swapped", "Shooter", "Climber: hooks bent", "Notes"].join("\n"));
  });
  it("takes the side that changed when the other did not", () => {
    expect(mergeText(base, base, "x")).toBe("x");
    expect(mergeText(base, "y", base)).toBe("y");
  });
  it("does not double an edit both people made", () => {
    const both = base + "\nPit list";
    expect(mergeText(base, both, both)).toBe(both);
  });
  it("keeps both versions of the same line, theirs first, with no markers", () => {
    const mine = base.replace("Shooter", "Shooter: mine");
    const theirs = base.replace("Shooter", "Shooter: theirs");
    expect(mergeText(base, mine, theirs)).toBe(["Intake", "Shooter: theirs", "Shooter: mine", "Climber", "Notes"].join("\n"));
  });
  it("keeps lines both added at the end", () => {
    expect(mergeText("a", "a\nmine", "a\ntheirs")).toBe("a\ntheirs\nmine");
  });
  it("keeps a deletion on one side and an insertion on the other", () => {
    const mine = base.replace("Shooter\n", "");
    const theirs = base.replace("Notes", "Notes\nMore");
    expect(mergeText(base, mine, theirs)).toBe(["Intake", "Climber", "Notes", "More"].join("\n"));
  });
  it("works from an empty entry", () => {
    expect(mergeText("", "mine", "theirs")).toBe("theirs\nmine");
  });
});

describe("mergeField and shiftCaret", () => {
  it("lets whoever changed a field win, and mine when both did", () => {
    expect(mergeField("a", "a", "b")).toBe("b");
    expect(mergeField("a", "c", "b")).toBe("c");
  });
  it("moves the caret by text inserted before it, and leaves it for text after", () => {
    expect(shiftCaret("hello world", "oh hello world", 8)).toBe(11);
    expect(shiftCaret("hello world", "hello world!", 3)).toBe(3);
  });
});


describe("mentionedUsers", () => {
  it("finds each person once and ignores task mentions", () => {
    const md = 'Ask [@ id="user:u1" label="Sam"] and [@ id="task:t1" label="Bumpers"], then [@ id="user:u1" label="Sam"] again with [@ id="user:u2" label="Ana"].';
    expect(mentionedUsers(md)).toEqual(["u1", "u2"]);
  });
});

describe("mention colours and plain-text mentions", () => {
  const look = {
    user: (id: string) => ({ m: { role: "member" as const }, e: { role: "executive" as const }, x: { role: "mentor" as const } })[id],
    task: (id: string) => (id === "t1" ? { subteamId: "cad" } : undefined),
    subteam: (id: string) => (id === "cad" ? { color: "amber" as const } : undefined),
  };
  it("colours people by role and tasks by subteam", () => {
    expect(["user:m", "user:e", "user:x", "task:t1", "task:gone", "user:gone"].map((id) => mentionTone(id, look))).toEqual([
      "green", "blue", "violet", "amber", "slate", "slate",
    ]);
  });
  it("splits a plain body into text and mentions, keeping line breaks and Markdown-looking text", () => {
    const body = `* not a list\n# not a heading\nAsk [@ id="user:u1" label="Sam (CAD)"] about [@ id="task:t1" label="Intake"].`;
    expect(splitMentions(body)).toEqual([
      { text: "* not a list\n# not a heading\nAsk " },
      { id: "user:u1", label: "Sam (CAD)" },
      { text: " about " },
      { id: "task:t1", label: "Intake" },
      { text: "." },
    ]);
    expect(mentionedUsers(body)).toEqual(["u1"]);
  });
});
