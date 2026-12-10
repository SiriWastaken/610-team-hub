import type { Project, Subteam } from "./domain";

/** Where a subteam sits in the build workflow: design first, then making, wiring, code, then the non-robot teams. */
const WORKFLOW: [rank: number, pattern: RegExp][] = [
  [0, /design|cad|engineer/i],
  [1, /manufactur|fabricat|machin|build|mechanic|shop/i],
  [2, /electri|wiring/i],
  [3, /program|software|code|control/i],
  [4, /strateg|scout|drive|data/i],
  [5, /sponsor|fundrais|business|outreach|\bpr\b|media|marketing/i],
  [6, /manage|communicat|admin|operation|safety/i],
];
const rankOf = (name: string) => WORKFLOW.find(([, re]) => re.test(name))?.[0] ?? WORKFLOW.length;

/** Workflow order; subteams the rules do not know keep the order they were created in. */
export function sortSubteams<T extends Pick<Subteam, "name" | "order">>(subteams: T[]): T[] {
  return [...subteams].sort((a, b) => rankOf(a.name) - rankOf(b.name) || a.order - b.order || a.name.localeCompare(b.name));
}

/** Projects grouped by their subteam's workflow position, then A to Z. Teamwide projects go last. */
export function sortProjects<T extends Pick<Project, "name" | "subteamId">>(projects: T[], subteams: Pick<Subteam, "id" | "name" | "order">[]): T[] {
  const position = new Map(sortSubteams(subteams).map((s, i) => [s.id, i]));
  const at = (p: T) => (p.subteamId ? (position.get(p.subteamId) ?? subteams.length) : subteams.length + 1);
  return [...projects].sort((a, b) => at(a) - at(b) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
}

/** People A to Z, ignoring case (the database sorts capitals before lowercase). */
export const sortByName = <T extends { displayName: string }>(people: T[]): T[] =>
  [...people].sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" }));

/** For a project picker on a task: the task's own subteam's projects first, then teamwide ones, then the rest (already in workflow order). */
export function projectsForSubteam<T extends Pick<Project, "subteamId">>(projects: T[], subteamId: string | null): T[] {
  const rank = (p: T) => (p.subteamId === subteamId ? 0 : p.subteamId === null ? 1 : 2);
  return [...projects].sort((a, b) => rank(a) - rank(b));
}
