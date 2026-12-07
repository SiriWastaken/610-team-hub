import { describe, expect, it } from "vitest";
import { allConflicts, findConflicts, formatRange, formatTime, fromMinutes, layoutDay, minutesNow, resourceDay, snap, toMinutes, visibleHours, type Booking } from "@/lib/agenda";
import { can } from "@/lib/permissions";
import { agendaItemInput, parse, revInput, ValidationError } from "@/lib/validation";

const D = "2027-01-09";
const b = (id: string, startTime: string, endTime: string, resourceIds: string[] = [], date = D) => ({ id, date, startTime, endTime, resourceIds, title: id });

describe("agenda permissions", () => {
  it("lets executives, mentors and admins manage agendas and robots, not members", () => {
    for (const p of ["agenda:write", "resource:manage"] as const) {
      expect(can("member", p)).toBe(false);
      expect(can("executive", p)).toBe(true);
      expect(can("mentor", p)).toBe(true);
      expect(can("member", p, true)).toBe(true);
    }
  });
});

describe("robot conflicts", () => {
  const day = [b("drive", "15:00", "17:00", ["alpha"]), b("tune", "09:00", "10:00", ["alpha", "beta"])];
  it("finds an overlapping booking of the same robot", () => {
    expect(findConflicts(b("new", "16:30", "18:00", ["alpha"]), day)).toEqual([{ resourceId: "alpha", with: day[0] }]);
    expect(findConflicts(b("new", "09:30", "15:30", ["alpha", "beta"]), day).map((c) => `${c.with.id}:${c.resourceId}`)).toEqual([
      "drive:alpha",
      "tune:alpha",
      "tune:beta",
    ]);
  });
  it("allows back-to-back bookings, since intervals are half-open", () => {
    expect(findConflicts(b("new", "10:00", "15:00", ["alpha", "beta"]), day)).toEqual([]);
    expect(findConflicts(b("new", "17:00", "17:15", ["alpha"]), day)).toEqual([]);
    expect(findConflicts(b("new", "08:59", "09:01", ["beta"]), day)).toHaveLength(1);
  });
  it("ignores other robots, other days, and the entry itself when it is being moved", () => {
    expect(findConflicts(b("new", "15:00", "17:00", ["beta"]), day)).toEqual([]);
    expect(findConflicts(b("new", "15:00", "17:00", ["alpha"], "2027-01-10"), day)).toEqual([]);
    expect(findConflicts(b("drive", "14:00", "16:00", ["alpha"]), day)).toEqual([]);
    expect(findConflicts(b("new", "15:00", "17:00", []), day)).toEqual([]);
  });
  it("flags existing double bookings", () => {
    expect([...allConflicts([...day, b("x", "16:00", "16:30", ["alpha"])])].sort()).toEqual(["drive", "x"]);
    expect(allConflicts(day).size).toBe(0);
  });
});

describe("time boundaries", () => {
  const valid = { date: D, title: "Drive practice", startTime: "15:00", endTime: "17:00" };
  it("requires end after start on the same day", () => {
    expect(parse(agendaItemInput, valid)).toMatchObject({ category: "build", subteamIds: [], resourceIds: [], notes: "" });
    expect(parse(agendaItemInput, { ...valid, startTime: "00:00", endTime: "23:59" }).endTime).toBe("23:59");
    for (const [startTime, endTime] of [["17:00", "17:00"], ["17:00", "15:00"], ["23:00", "01:00"]]) {
      expect(() => parse(agendaItemInput, { ...valid, startTime, endTime })).toThrow("End time must be after the start time");
    }
  });
  it("rejects malformed times, dates and duplicate picks", () => {
    for (const bad of [{ startTime: "7:00" }, { endTime: "24:00" }, { endTime: "12:60" }, { date: "2027-02-30" }, { resourceIds: ["a", "a"] }, { title: " " }]) {
      expect(() => parse(agendaItemInput, { ...valid, ...bad })).toThrow(ValidationError);
    }
    expect(() => parse(agendaItemInput, { ...valid, resourceIds: Array.from({ length: 11 }, (_, i) => `r${i}`) })).toThrow(ValidationError);
    expect(() => parse(revInput, -1)).toThrow(ValidationError);
  });
  it("converts and formats times", () => {
    expect(toMinutes("15:45")).toBe(945);
    expect(fromMinutes(945)).toBe("15:45");
    expect(fromMinutes(-20)).toBe("00:00");
    expect(fromMinutes(24 * 60 + 30)).toBe("23:59");
    expect(minutesNow("America/Toronto", new Date("2027-01-09T20:30:00Z"))).toBe(15 * 60 + 30);
    expect(minutesNow("America/Toronto", new Date("2027-07-09T04:05:00Z"))).toBe(5);
    expect(snap(52)).toBe(45);
    expect(snap(53)).toBe(60);
    expect(formatTime("00:30")).toBe("12:30 AM");
    expect(formatTime("12:00")).toBe("12 PM");
    expect(formatTime("24:00")).toBe("12 AM");
    expect(formatRange({ startTime: "09:00", endTime: "11:30" })).toBe("9 to 11:30 AM");
    expect(formatRange({ startTime: "11:00", endTime: "13:00" })).toBe("11 AM to 1 PM");
  });
});

describe("day layout", () => {
  it("puts overlapping entries side by side and the rest full width", () => {
    const placed = layoutDay([b("a", "09:00", "11:00"), b("b", "10:00", "12:00"), b("c", "11:00", "12:30"), b("d", "13:00", "14:00")]);
    expect(placed.map((p) => `${p.item.id}${p.col}/${p.cols}`)).toEqual(["a0/2", "b1/2", "c0/2", "d0/1"]);
  });
  it("widens the visible hours to fit early and late entries", () => {
    expect(visibleHours([])).toEqual([8, 18]);
    expect(visibleHours([b("a", "06:30", "07:00"), b("b", "20:00", "21:15")])).toEqual([6, 22]);
  });
  it("lists each robot's bookings and free time", () => {
    const items: (Booking & { title: string })[] = [b("x", "13:00", "15:00", ["alpha"]), b("y", "09:00", "10:00", ["alpha"]), b("z", "09:00", "18:00", ["beta"])];
    const day = resourceDay("alpha", items, 8, 18);
    expect(day.busy.map((i) => i.id)).toEqual(["y", "x"]);
    expect(day.free).toEqual([
      { startTime: "08:00", endTime: "09:00" },
      { startTime: "10:00", endTime: "13:00" },
      { startTime: "15:00", endTime: "18:00" },
    ]);
    expect(resourceDay("gamma", items).free).toEqual([{ startTime: "00:00", endTime: "24:00" }]);
  });
});
