import { describe, expect, it } from "vitest";
import { sortProjects, sortSubteams } from "@/lib/ordering";

const sub = (id: string, name: string, order: number) => ({ id, name, order });

describe("ordering", () => {
  const subs = [sub("pr", "Sponsorship/PR", 0), sub("prog", "Programming", 1), sub("man", "Manufacturing", 2), sub("des", "Design", 3), sub("x", "Zebra", 4)];

  it("puts subteams in workflow order, unknown ones last", () => {
    expect(sortSubteams(subs).map((s) => s.id)).toEqual(["des", "man", "prog", "pr", "x"]);
  });

  it("groups projects by subteam position, then name, teamwide last", () => {
    const projects = [
      { name: "b", subteamId: "prog" },
      { name: "Teamwide", subteamId: null },
      { name: "a", subteamId: "man" },
      { name: "z", subteamId: "des" },
    ];
    expect(sortProjects(projects, subs).map((p) => p.name)).toEqual(["z", "a", "b", "Teamwide"]);
  });
});
