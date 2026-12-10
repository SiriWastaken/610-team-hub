import { describe, expect, it } from "vitest";
import { groupAudit } from "@/lib/audit-groups";
import type { AuditLogEntry } from "@/lib/domain";

const min = 60_000;
const entry = (id: string, at: number, o: Partial<AuditLogEntry> = {}): AuditLogEntry => ({
  id, action: "task.delete", actorId: "a", actorName: "Ann", targetType: "task", targetId: id, summary: `Deleted task "${id}"`, createdAt: at * min, ...o,
});

describe("groupAudit", () => {
  it("merges a person's same action within 15 minutes, even with others between", () => {
    const g = groupAudit([entry("3", 100), entry("x", 99, { actorId: "b", actorName: "Bo", action: "user.role", summary: "Changed A" }), entry("2", 95), entry("1", 90)]);
    expect(g.map((x) => x.entries.length)).toEqual([3, 1]);
    expect(g[0].summary).toBe("deleted 3 tasks");
  });
  it("starts a new group after a long gap", () => {
    expect(groupAudit([entry("2", 100), entry("1", 50)])).toHaveLength(2);
  });
  it("collapses repeats on one target to one line", () => {
    const g = groupAudit([entry("p", 10, { id: "2", targetId: "t", summary: "Saved 5 season phases" }), entry("p", 9, { id: "1", targetId: "t", summary: "Saved 5 season phases" })]);
    expect(g[0].summary).toBe("saved 5 season phases (×2)");
  });
});
