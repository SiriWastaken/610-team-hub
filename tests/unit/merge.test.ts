import { describe, expect, it } from "vitest";
import { continueList, toggleWrap } from "@/lib/markdown-edit";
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

describe("journal typing helpers", () => {
  it("continues bullets, numbers and checklists on Enter", () => {
    expect(continueList("- a", 3, 3)).toEqual({ value: "- a\n- ", start: 6, end: 6 });
    expect(continueList("  9. a", 6, 6)?.value).toBe("  9. a\n  10. ");
    expect(continueList("- [x] done", 10, 10)?.value).toBe("- [x] done\n- [ ] ");
    expect(continueList("plain", 5, 5)).toBeNull();
  });
  it("ends the list when Enter is pressed on an empty item", () => {
    expect(continueList("- a\n- ", 6, 6)).toEqual({ value: "- a\n", start: 4, end: 4 });
  });
  it("wraps and unwraps the selection", () => {
    expect(toggleWrap("make bold", 5, 9, "**")).toEqual({ value: "make **bold**", start: 7, end: 11 });
    expect(toggleWrap("make **bold**", 7, 11, "**")).toEqual({ value: "make bold", start: 5, end: 9 });
  });
});
