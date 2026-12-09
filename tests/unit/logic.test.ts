import { describe, expect, it } from "vitest";
import { checkOff, columnAt, orderBetween, slotIndex } from "@/lib/board";
import { applyChecklistOp, checklistProgress } from "@/lib/checklists";
import { calendarItems } from "@/lib/calendar";
import { addDays, addMonths, diffDays, isDateString, monthGridDays, parseDateInput, relativeDay, startOfWeek, todayIn } from "@/lib/dates";
import { generateKeyPairSync, sign } from "node:crypto";
import { verifyDiscordSignature } from "@/lib/discord-signature";
import { formatDueSoon, formatTaskSummary, splitForDiscord } from "@/lib/discord-format";
import { formatReminder, nextExecMeeting, reminderDue } from "@/lib/exec-reminder";
import type { Project, TeamEvent } from "@/lib/domain";
import { arrowPath, barLabel, buildGantt, fitRange, moveTo, withGanttOrder } from "@/lib/gantt";
import { buildOverview } from "@/lib/overview";
import { can } from "@/lib/permissions";
import { DEFAULT_FILTER, filterTasks, sortTasks } from "@/lib/task-filters";
import { eventInput, parse, phasesInput, taskInput } from "@/lib/validation";
import { task } from "./fixtures";

const TODAY = "2027-01-10";

describe("permissions", () => {
  it("orders member < executive < mentor", () => {
    expect(can("member", "task:write")).toBe(false);
    expect(can("executive", "task:write")).toBe(true);
    // ADMIN_EMAILS admins pass every permission check; the mentor carve-out lives in the user services.
    expect(can("member", "subteam:delete", true)).toBe(true);
    expect(can("executive", "audit:read", true)).toBe(true);
    expect(can("executive", "subteam:delete")).toBe(false);
    expect(can("executive", "user:manage")).toBe(false);
    expect(can("mentor", "user:manage")).toBe(true);
    expect(can("mentor", "discord:send")).toBe(true);
  });
});

describe("dates", () => {
  it("does calendar arithmetic without timezone drift", () => {
    expect(addDays("2027-03-13", 1)).toBe("2027-03-14"); // US/Canada DST weekend
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(diffDays("2027-01-01", "2027-12-31")).toBe(364);
    expect(addMonths("2027-01-31", 1)).toBe("2027-02-01");
    expect(startOfWeek("2027-01-13")).toBe("2027-01-10");
    expect(monthGridDays("2027-01-15")).toHaveLength(42);
    expect(monthGridDays("2027-01-15")[0]).toBe("2026-12-27");
  });
  it("validates real dates only", () => {
    expect(isDateString("2027-02-28")).toBe(true);
    expect(isDateString("2027-02-29")).toBe(false);
    expect(isDateString("27-2-1")).toBe(false);
  });
  it("computes today in Toronto, not UTC", () => {
    expect(todayIn("America/Toronto", new Date("2027-01-11T03:00:00Z"))).toBe("2027-01-10");
  });
  it("describes relative days", () => {
    expect(relativeDay(TODAY, TODAY)).toBe("Today");
    expect(relativeDay("2027-01-11", TODAY)).toBe("Tomorrow");
    expect(relativeDay("2027-01-08", TODAY)).toBe("2 days ago");
  });
});

describe("validation", () => {
  it("normalizes empty form values to null", () => {
    const t = parse(taskInput, { title: " Wire PDH ", subteamId: "electrical", dueDate: "", projectId: "" });
    expect(t).toMatchObject({ title: "Wire PDH", dueDate: null, projectId: null, status: "not_started", priority: "medium" });
  });
  it("defaults event end date to start date", () => {
    expect(parse(eventInput, { title: "Kickoff", type: "meeting", startDate: "2027-01-09" }).endDate).toBe("2027-01-09");
    expect(() => parse(eventInput, { title: "X", type: "meeting", startDate: "2027-01-09", endDate: "2027-01-08" })).toThrow();
  });
});

describe("task filters", () => {
  const list = [
    task({ title: "B", priority: "low", dueDate: "2027-01-12" }),
    task({ title: "A", priority: "urgent", dueDate: "2027-01-20", assigneeIds: ["me"] }),
    task({ title: "C", status: "completed" }),
  ];
  it("hides completed work by default and filters by assignee", () => {
    expect(filterTasks(list, DEFAULT_FILTER).map((t) => t.title)).toEqual(["B", "A"]);
    expect(filterTasks(list, { ...DEFAULT_FILTER, assigneeId: "me" }).map((t) => t.title)).toEqual(["A"]);
    expect(filterTasks(list, { ...DEFAULT_FILTER, status: "all", query: "c" }).map((t) => t.title)).toEqual(["C"]);
  });
  it("sorts by due date or priority", () => {
    expect(sortTasks(list, "due").map((t) => t.title)).toEqual(["B", "A", "C"]);
    expect(sortTasks(list, "priority").map((t) => t.title)[0]).toBe("A");
  });
});

describe("gantt layout", () => {
  const project: Project = { id: "p1", name: "Drivetrain", description: "", subteamId: null, archived: false, createdBy: "u", createdAt: 0, updatedAt: 0 };
  it("places bars on the day grid, groups by project, and links dependencies", () => {
    const a = task({ title: "Build", startDate: "2027-01-05", dueDate: "2027-01-12", projectId: "p1" });
    const b = task({ title: "Test", startDate: "2027-01-13", dueDate: "2027-01-15", projectId: "p1", dependsOn: [a.id] });
    const m = task({ title: "Order parts", dueDate: "2027-01-09" });
    const none = task({ title: "Someday" });
    const far = task({ title: "Later", dueDate: "2027-06-01" });
    const g = buildGantt([b, a, m, none, far], [project], "2027-01-03", 28, TODAY);
    expect(g.groups.map((x) => x.name)).toEqual(["Drivetrain", "No project"]);
    const [build, test] = g.groups[0].bars;
    expect(build).toMatchObject({ start: 2, end: 9, milestone: false, overdue: false, row: 1 });
    expect(test).toMatchObject({ start: 10, end: 12, row: 2 });
    expect(g.groups[1].bars[0]).toMatchObject({ milestone: true, start: 6, end: 6, row: 4 });
    expect(g.dependencies).toHaveLength(1);
    expect(g.dependencies[0].from.task.id).toBe(a.id);
    expect(g.unscheduled).toBe(1);
    expect(g.outOfRange).toBe(1);
  });
  it("puts each task right under the task it depends on, so arrows skip no unrelated rows", () => {
    const design = task({ title: "Design", startDate: "2027-01-03", dueDate: "2027-01-05" });
    const wiring = task({ title: "Wiring", startDate: "2027-01-04", dueDate: "2027-01-08" });
    const build = task({ title: "Build", startDate: "2027-01-06", dueDate: "2027-01-07", dependsOn: [design.id] });
    const test = task({ title: "Test", startDate: "2027-01-09", dueDate: "2027-01-09", dependsOn: [build.id, wiring.id] });
    const order = (ts: typeof design[]) => buildGantt(ts, [], "2027-01-03", 14, TODAY).groups[0].bars.map((b) => b.task.title);
    expect(order([test, wiring, build, design])).toEqual(["Design", "Build", "Wiring", "Test"]);
    // A cycle still shows every task.
    const x = task({ title: "X", startDate: "2027-01-03", dependsOn: ["y"] });
    const y = task({ id: "y", title: "Y", startDate: "2027-01-04", dependsOn: [x.id] });
    expect(order([x, y])).toEqual(["X", "Y"]);
  });
  it("keeps rows where someone dragged them, and puts never-moved rows after their default neighbour", () => {
    const a = task({ title: "A", startDate: "2027-01-03" });
    const b = task({ title: "B", startDate: "2027-01-04" });
    const c = task({ title: "C", startDate: "2027-01-05" });
    const order = (ts: typeof a[]) => buildGantt(ts, [], "2027-01-03", 14, TODAY).groups[0].bars.map((x) => x.task.title);
    const dragged = withGanttOrder([a, b, c], moveTo([a.id, b.id, c.id], c.id, 0));
    expect(order(dragged)).toEqual(["C", "A", "B"]);
    // A new task that depends on A lands right under A, not at the end.
    const d = task({ title: "D", startDate: "2027-01-06", dependsOn: [a.id] });
    expect(order([...dragged, d])).toEqual(["C", "A", "D", "B"]);
    expect(buildGantt([...dragged, d], [], "2027-01-03", 14, TODAY).groups[0].bars.map((x) => x.row)).toEqual([1, 2, 3, 4]);
  });
  it("draws dependency arrows with at most one bend and never back to the left", () => {
    const a = task({ startDate: "2027-01-03", dueDate: "2027-01-05" });
    const later = task({ startDate: "2027-01-07", dueDate: "2027-01-08", dependsOn: [a.id] });
    const overlap = task({ startDate: "2027-01-04", dueDate: "2027-01-09", dependsOn: [a.id] });
    const [from, over, to] = buildGantt([a, later, overlap], [], "2027-01-03", 14, TODAY).groups[0].bars;
    // Right from the end of A, two rows down (the overlapping task sits between), one curve, then straight down onto the top of the next bar.
    expect(arrowPath(from, to, 36, 32)).toBe("M107 48 H149 Q153 48 153 52 V103");
    // Overlapping: a single vertical line from A's bottom into the next bar.
    expect(arrowPath(from, over, 36, 32)).toMatch(/^M(\d+) \d+ V\d+$/);
    for (const d of [arrowPath(from, to, 36, 32), arrowPath(from, over, 36, 32)]) expect(d).not.toMatch(/H\d+ V\d+ H/);
  });
  it("draws only tasks an executive marked as critical in red, and counts unfinished tasks waiting on each", () => {
    const design = task({ title: "Design", startDate: "2027-01-03", dueDate: "2027-01-06", critical: true });
    const build = task({ title: "Build", startDate: "2027-01-07", dueDate: "2027-01-10", dependsOn: [design.id] });
    const wire = task({ title: "Wire", startDate: "2027-01-07", dueDate: "2027-01-08", dependsOn: [design.id] });
    const bars = (ts: typeof design[]) => Object.fromEntries(buildGantt(ts, [], "2027-01-03", 14, TODAY).groups[0].bars.map((b) => [b.task.title, b]));
    let b = bars([design, build, wire]);
    // Nothing is worked out automatically: Build and Wire depend on Design but stay unmarked.
    expect([b.Design.critical, b.Build.critical, b.Wire.critical]).toEqual([true, false, false]);
    expect([b.Design.dependents, b.Build.dependents]).toEqual([2, 0]);
    // Finished work stops counting.
    b = bars([design, { ...build, status: "completed" }, wire]);
    expect(b.Design.dependents).toBe(1);
  });
  it("draws a task that starts and ends on the same day as a one-day bar, and only a lone date as a milestone", () => {
    const same = task({ startDate: "2027-01-05", dueDate: "2027-01-05" });
    const due = task({ dueDate: "2027-01-06" });
    const start = task({ startDate: "2027-01-07" });
    const bars = buildGantt([same, due, start], [], "2027-01-03", 7, TODAY).groups[0].bars;
    expect(bars.map((b) => [b.start, b.end, b.milestone])).toEqual([[2, 2, false], [3, 3, true], [4, 4, true]]);
  });
  it("shrinks a title to fit its bar, and puts it beside the bar when it cannot fit", () => {
    expect(barLabel("Build", 200)).toEqual({ inside: true, fontSize: 11 });
    expect(barLabel("Tune swerve module", 115)).toEqual({ inside: true, fontSize: 10 });
    expect(barLabel("Tune swerve module PID constants", 36)).toEqual({ inside: false, fontSize: 11 });
  });
  it("clips bars that extend past the range and does not mark completed work overdue", () => {
    const t = task({ startDate: "2026-12-01", dueDate: "2027-01-05", status: "completed" });
    const bar = buildGantt([t], [], "2027-01-03", 7, TODAY).groups[0].bars[0];
    expect(bar).toMatchObject({ start: 0, end: 2, clippedStart: true, clippedEnd: false, overdue: false });
  });
});

describe("calendar", () => {
  it("puts tasks on due dates and multi-day events on each day", () => {
    const ev: TeamEvent = {
      id: "e1", title: "District", description: "", type: "competition", startDate: "2027-01-11", endDate: "2027-01-13",
      startTime: null, location: "", subteamId: null, createdBy: "u", createdAt: 0, updatedAt: 0,
    };
    const t = task({ dueDate: "2027-01-12" });
    const days = ["2027-01-10", "2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const m = calendarItems([t, task()], [ev], days);
    expect(m.get("2027-01-10")).toHaveLength(0);
    expect(m.get("2027-01-12")?.map((i) => i.kind)).toEqual(["event", "task"]);
    expect(m.get("2027-01-13")?.[0]).toMatchObject({ kind: "event", first: false });
    expect(m.get("2027-01-14")).toHaveLength(0);
  });
  it("orders a day like Google Calendar: all-day events, then timed events by time, then tasks", () => {
    const ev = (id: string, startTime: string | null, type: TeamEvent["type"] = "meeting"): TeamEvent => ({
      id, title: id, description: "", type, startDate: "2027-01-11", endDate: "2027-01-11",
      startTime, location: "", subteamId: null, createdBy: "u", createdAt: 0, updatedAt: 0,
    });
    const done = task({ title: "A done task", dueDate: "2027-01-11", status: "completed" });
    const open = task({ title: "Z open task", dueDate: "2027-01-11" });
    const list = calendarItems([done, open], [ev("evening", "18:30"), ev("morning", "09:00"), ev("allday", null), ev("comp", null, "competition"), ev("noon", "12:00")], ["2027-01-11"]).get("2027-01-11")!;
    expect(list.map((i) => (i.kind === "event" ? i.event.id : i.task.title))).toEqual(["comp", "allday", "morning", "noon", "evening", "Z open task", "A done task"]);
  });
});

describe("overview", () => {
  it("derives counts only from real tasks", () => {
    const o = buildOverview(
      [
        task({ dueDate: "2027-01-09" }),
        task({ dueDate: "2027-01-15", assigneeIds: ["me"] }),
        task({ dueDate: "2027-01-01", status: "completed" }),
        task({ status: "blocked" }),
      ],
      [],
      TODAY,
      "me",
    );
    expect(o.overdue).toHaveLength(1);
    expect(o.dueSoon).toHaveLength(1);
    expect(o.mine).toHaveLength(1);
    expect(o.blocked).toHaveLength(1);
    expect(o.openCount).toBe(3);
  });
});

describe("discord summary", () => {
  it("groups open tasks by urgency and leaves out completed ones", () => {
    const text = formatTaskSummary({
      subteamName: "Programming",
      today: TODAY,
      tasks: [
        task({ title: "Late", dueDate: "2027-01-08", priority: "urgent", assigneeIds: ["u1"] }),
        task({ title: "Soon", dueDate: "2027-01-12" }),
        task({ title: "Whenever" }),
        task({ title: "Done", status: "completed" }),
      ],
      assigneeNames: { u1: "Ada" },
      projectNames: {},
    });
    expect(text).toContain("**Programming: outstanding tasks**");
    expect(text).toMatch(/__Overdue__\n- \*\*Late\*\* \(due Jan 8, urgent, Ada\)/);
    expect(text).toContain("__Due in the next 7 days__\n- **Soon**");
    expect(text).toContain("__No due date__\n- **Whenever**");
    expect(text).not.toContain("Done");
    expect(text).toContain("3 open tasks");
    expect(text).not.toMatch(/@everyone|—/);
  });
  it("lists only overdue, today and tomorrow for the due-soon post", () => {
    const base = { subteamName: "Build", today: TODAY, assigneeNames: {}, projectNames: {} };
    const text = formatDueSoon({
      ...base,
      tasks: [
        task({ title: "Late", dueDate: "2027-01-09" }),
        task({ title: "Tomorrow", dueDate: "2027-01-11" }),
        task({ title: "Later", dueDate: "2027-01-12" }),
        task({ title: "Done", dueDate: "2027-01-10", status: "completed" }),
      ],
    });
    expect(text).toContain("**Build: due soon**");
    expect(text).toMatch(/Late[\s\S]*Tomorrow/);
    expect(text).not.toMatch(/Later|Done/);
    expect(formatDueSoon({ ...base, tasks: [task({ title: "Later", dueDate: "2027-01-12" })] })).toBe("");
  });
  it("splits long summaries under Discord's 2000 character limit", () => {
    const parts = splitForDiscord(Array.from({ length: 300 }, (_, i) => `line ${i}`).join("\n"));
    expect(parts.length).toBeGreaterThan(1);
    for (const p of parts) expect(p.length).toBeLessThanOrEqual(2000);
    expect(parts.join("\n")).toContain("line 299");
  });
});

describe("board order", () => {
  it("places a checked-off card on top of Completed and a reopened one at the bottom of Not started", () => {
    const open = [task({ order: 10 }), task({ order: 20 })];
    const done = [task({ status: "completed", order: 5 }), task({ status: "completed", order: 50 })];
    const card = open[0];
    expect(checkOff(card, [...open, ...done])).toEqual({ status: "completed", order: 5 - 1024 });
    expect(checkOff(done[1], [...open, ...done])).toEqual({ status: "not_started", order: 20 + 1024 });
    expect(orderBetween(10, 20)).toBe(15);
  });

  it("finds the drop slot from the pointer: by card midpoints, and by column x even outside a column", () => {
    const cards = [{ top: 0, height: 40 }, { top: 50, height: 40 }];
    expect(slotIndex(cards, 10)).toBe(0);
    expect(slotIndex(cards, 30)).toBe(1);
    expect(slotIndex(cards, 200)).toBe(2);
    expect(slotIndex([], 5)).toBe(0);
    const cols = [{ left: 0, right: 100 }, { left: 110, right: 210 }];
    expect(columnAt(cols, 50)).toBe(0);
    expect(columnAt(cols, 108)).toBe(1);
    expect(columnAt(cols, 900)).toBe(1);
    expect(columnAt([], 5)).toBe(-1);
  });
});

describe("checklists", () => {
  it("adds, ticks, edits and removes by id, and ignores changes to lists someone else deleted", () => {
    let lists = applyChecklistOp([], { op: "addList", listId: "a", title: "Wiring" });
    lists = applyChecklistOp(lists, { op: "addItem", listId: "a", itemId: "1", text: "Crimp" });
    lists = applyChecklistOp(lists, { op: "addItem", listId: "a", itemId: "2", text: "Label" });
    lists = applyChecklistOp(lists, { op: "toggleItem", listId: "a", itemId: "2", done: true });
    lists = applyChecklistOp(lists, { op: "editItem", listId: "a", itemId: "1", text: "Crimp PWM" });
    expect(lists).toEqual([{ id: "a", title: "Wiring", items: [{ id: "1", text: "Crimp PWM", done: false }, { id: "2", text: "Label", done: true }] }]);
    expect(checklistProgress(lists)).toEqual({ done: 1, total: 2 });
    expect(applyChecklistOp(lists, { op: "addItem", listId: "gone", itemId: "3", text: "x" })).toEqual(lists);
    expect(applyChecklistOp(lists, { op: "deleteList", listId: "a" })).toEqual([]);
  });
});

describe("typed dates", () => {
  it("reads the ways people write a date, and refuses nonsense", () => {
    const today = "2026-12-06";
    const cases: [string, string | null][] = [
      ["2027-01-09", "2027-01-09"],
      ["today", today],
      ["Tomorrow", "2026-12-07"],
      ["1/9", "2027-01-09"],
      ["12/20", "2026-12-20"],
      ["12/1", "2026-12-01"],
      ["1/9/27", "2027-01-09"],
      ["Jan 9", "2027-01-09"],
      ["january 9th, 2028", "2028-01-09"],
      ["9 Jan", "2027-01-09"],
      ["Feb 30", null],
      ["13/1", null],
      ["soon", null],
      ["", null],
    ];
    for (const [text, want] of cases) expect([text, parseDateInput(text, today)]).toEqual([text, want]);
  });
});

describe("timeline phases", () => {
  const phases = [
    { id: "p1", name: "Prototyping", startDate: "2027-01-04", endDate: "2027-01-17", color: "blue" as const },
    { id: "p2", name: "Build", startDate: "2027-01-18", endDate: "2027-02-23", color: "green" as const },
  ];
  it("groups rows by the phase holding the deadline, in calendar order, with the rest last", () => {
    const tasks = [
      task({ id: "c", title: "C", dueDate: "2027-03-01" }),
      task({ id: "b", title: "B", dueDate: "2027-02-01" }),
      task({ id: "a", title: "A", startDate: "2027-01-02", dueDate: "2027-01-10" }),
    ];
    const layout = buildGantt(tasks, [], "2027-01-01", 60, TODAY, phases);
    expect(layout.groups.map((g) => [g.name, g.bars.map((b) => b.task.id)])).toEqual([
      ["Prototyping", ["a"]],
      ["Build", ["b"]],
      ["No phase", ["c"]],
    ]);
  });
  it("fits every dated task and today into one range", () => {
    const { from, days } = fitRange([task({ startDate: "2027-01-12", dueDate: "2027-02-01" }), task({ dueDate: "2029-01-01" })], TODAY);
    expect(from <= "2027-01-10").toBe(true);
    expect(addDays(from, days - 1) >= "2029-01-01").toBe(true);
    expect(fitRange([task()], TODAY).days).toBe(42);
  });
  it("only accepts phases that end after they start", () => {
    expect(() => parse(phasesInput, [{ name: "Build", startDate: "2027-02-01", endDate: "2027-01-01", color: "green" }])).toThrow();
    expect(parse(phasesInput, [{ name: "Build", startDate: "2027-01-01", endDate: "2027-02-01", color: "green" }])[0].id).toBe("");
  });
  it("lets only admins and mentors change phases", () => {
    expect(can("executive", "settings:manage")).toBe(false);
    expect(can("mentor", "settings:manage")).toBe(true);
    expect(can("member", "settings:manage", true)).toBe(true);
  });
});

describe("exec reminder", () => {
  const reminder = { enabled: true, days: [2], time: "16:00", message: "Fill out the agenda.", agendaUrl: "https://docs.example/agenda", keyword: "exec" };
  const at = (weekday: number, minutes: number, date = "2027-01-12") => ({ date, weekday, minutes });
  const meeting = (over: Partial<import("@/lib/domain").TeamEvent>) =>
    ({ id: "e", title: "Exec meeting", description: "", type: "meeting", startDate: "2027-01-14", endDate: "2027-01-14", startTime: "16:30", location: "", subteamId: null, ...over }) as import("@/lib/domain").TeamEvent;

  it("is due on its days, from its time, and once a day", () => {
    expect(reminderDue(reminder, at(2, 16 * 60), null)).toBe(true);
    expect(reminderDue(reminder, at(2, 16 * 60 - 1), null)).toBe(false);
    expect(reminderDue(reminder, at(3, 16 * 60), null)).toBe(false);
    expect(reminderDue(reminder, at(2, 17 * 60), "2027-01-12")).toBe(false);
    expect(reminderDue(reminder, at(2, 23 * 60), null)).toBe(true);
    expect(reminderDue({ ...reminder, enabled: false }, at(2, 16 * 60), null)).toBe(false);
  });
  it("finds the next meeting matching the keyword", () => {
    const events = [meeting({ id: "a", title: "Build day", startDate: "2027-01-13", endDate: "2027-01-13" }), meeting({ id: "b", startDate: "2027-01-21", endDate: "2027-01-21" }), meeting({ id: "c" })];
    expect(nextExecMeeting(events, "2027-01-12", "exec")?.id).toBe("c");
    expect(nextExecMeeting(events, "2027-01-12", "")?.id).toBe("a");
    expect(nextExecMeeting(events, "2027-02-01", "exec")).toBeUndefined();
  });
  it("posts the ping, the meeting, the message and the agenda link", () => {
    const text = formatReminder({ roleId: "123456789012345678", reminder, meeting: meeting({}) });
    expect(text).toBe("<@&123456789012345678>\nNext exec meeting: **Exec meeting**, Thu, Jan 14 at 4:30 PM.\nFill out the agenda.\nhttps://docs.example/agenda");
    expect(formatReminder({ roleId: null, reminder, meeting: undefined })).toContain("no exec meeting on the calendar");
  });
});

describe("discord signatures", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const key = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
  const signature = sign(null, Buffer.from('1700000000{"type":1}'), privateKey).toString("hex");
  it("accepts a genuine signature over timestamp and body", () => {
    expect(verifyDiscordSignature(key, signature, "1700000000", '{"type":1}')).toBe(true);
  });
  it("rejects a changed body, timestamp, key or signature, and garbage", () => {
    expect(verifyDiscordSignature(key, signature, "1700000000", '{"type":2}')).toBe(false);
    expect(verifyDiscordSignature(key, signature, "1700000001", '{"type":1}')).toBe(false);
    expect(verifyDiscordSignature(generateKeyPairSync("ed25519").publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex"), signature, "1700000000", '{"type":1}')).toBe(false);
    expect(verifyDiscordSignature(key, "zz", "1700000000", '{"type":1}')).toBe(false);
    expect(verifyDiscordSignature("nope", signature, "1700000000", '{"type":1}')).toBe(false);
  });
});
