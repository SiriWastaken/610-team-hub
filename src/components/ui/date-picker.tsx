"use client";

import { CalendarDays, ChevronLeft, ChevronRight, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { addDays, addMonths, dayOfWeek, formatDate, isDateString, monthGridDays, parseDateInput, startOfMonth, todayIn } from "@/lib/dates";
import type { DateString } from "@/lib/domain";
import { cn } from "./cn";
import { Popover } from "./popover";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** The same day of the month in the month starting at `monthStart`, or that month's last day when it is shorter. */
function sameDayIn(monthStart: DateString, from: DateString): DateString {
  const target = monthStart.slice(0, 8) + from.slice(8);
  const last = addDays(addMonths(monthStart, 1), -1);
  return isDateString(target) && target <= last ? target : last;
}

/** "Fri, Dec 11", with the year only when it is not this year. */
function label(date: DateString, today: DateString) {
  return date.slice(0, 4) === today.slice(0, 4) ? formatDate(date, "weekday") : `${formatDate(date, "weekday")}, ${date.slice(0, 4)}`;
}

/**
 * The app's date field: a button showing the date in words that opens a month calendar. Type a date
 * ("Jan 9", "1/9", "tomorrow") or pick a day; arrow keys move between days, Page Up and Page Down
 * between months. The trigger carries the value in data-value as YYYY-MM-DD.
 */
export function DatePicker({
  id,
  label: name,
  value,
  onChange,
  disabled,
  autoFocus,
  min,
  clearable = true,
  placeholder = "Pick a date",
  className,
  variant = "field",
}: {
  id?: string;
  /** Accessible name of the field and its calendar. */
  label: string;
  value: DateString | null;
  onChange: (date: DateString | null) => void;
  disabled?: boolean;
  autoFocus?: boolean;
  min?: DateString;
  clearable?: boolean;
  placeholder?: string;
  className?: string;
  /** "quiet" drops the border, for headers. */
  variant?: "field" | "quiet";
}) {
  const popId = `date-${useId().replace(/[^a-zA-Z0-9]/g, "")}`;
  const trigger = useRef<HTMLButtonElement>(null);
  const today = todayIn();
  // After a frame, so a modal opening around it (which focuses its first control) does not take the focus back.
  useEffect(() => {
    if (autoFocus) requestAnimationFrame(() => trigger.current?.focus());
  }, [autoFocus]);

  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        popoverTarget={popId}
        aria-label={name}
        aria-haspopup="dialog"
        data-value={value ?? ""}
        disabled={disabled}
        className={cn(
          "flex h-8 min-w-0 items-center gap-2 rounded-md text-left text-sm whitespace-nowrap transition-colors disabled:opacity-60",
          variant === "field"
            ? "w-full border border-line-strong bg-surface px-2.5 enabled:hover:border-fg-3/50 focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/15 focus-visible:outline-none"
            : "-mx-1 h-6 px-1 text-xs text-fg-2 enabled:hover:bg-hover",
          className,
        )}
      >
        <CalendarDays className={cn("shrink-0 text-fg-3", variant === "field" ? "size-4" : "size-3.5")} />
        <span className={cn("truncate", !value && "text-fg-3")}>{value ? label(value, today) : placeholder}</span>
      </button>
      <Popover id={popId} anchor={() => trigger.current} role="dialog" aria-label="Calendar" className="w-[17.5rem] p-3">
        {(close) => (
          <Calendar
            value={value}
            today={today}
            min={min}
            clearable={clearable}
            onPick={(d) => {
              if (d !== value) onChange(d);
              close();
            }}
          />
        )}
      </Popover>
    </>
  );
}

function Calendar({
  value,
  today,
  min,
  clearable,
  onPick,
}: {
  value: DateString | null;
  today: DateString;
  min?: DateString;
  clearable: boolean;
  onPick: (d: DateString | null) => void;
}) {
  const [focused, setFocused] = useState(value ?? (min && min > today ? min : today));
  const [month, setMonth] = useState(startOfMonth(focused));
  const [typed, setTyped] = useState("");
  const grid = useRef<HTMLDivElement>(null);
  const parsed = typed ? parseDateInput(typed, today) : null;
  const allowed = (d: DateString) => !min || d >= min;

  // Moving the keyboard focus can turn the page; the new day button takes focus once drawn.
  const move = (d: DateString) => {
    setFocused(d);
    setMonth(startOfMonth(d));
    requestAnimationFrame(() => grid.current?.querySelector<HTMLButtonElement>(`[data-day="${d}"]`)?.focus());
  };

  return (
    <div className="flex flex-col gap-2.5">
      <input
        autoFocus
        aria-label="Type a date"
        placeholder="Type a date, like Jan 9"
        value={typed}
        aria-invalid={Boolean(typed) && !parsed}
        onChange={(e) => {
          setTyped(e.target.value);
          const d = parseDateInput(e.target.value, today);
          if (d) {
            setFocused(d);
            setMonth(startOfMonth(d));
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && parsed && allowed(parsed)) {
            e.preventDefault();
            onPick(parsed);
          }
        }}
        className="h-8 w-full rounded-md border border-line-strong bg-surface px-2.5 text-sm outline-none placeholder:text-fg-3 focus:border-accent focus:ring-2 focus:ring-accent/15 aria-[invalid=true]:border-danger"
      />
      <div className="flex items-center justify-between">
        <span className="pl-1 text-sm font-semibold">{formatDate(month, "month")}</span>
        <span className="flex">
          <button type="button" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))} className="grid size-7 place-items-center rounded-md text-fg-2 hover:bg-hover hover:text-fg">
            <ChevronLeft className="size-4" />
          </button>
          <button type="button" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))} className="grid size-7 place-items-center rounded-md text-fg-2 hover:bg-hover hover:text-fg">
            <ChevronRight className="size-4" />
          </button>
        </span>
      </div>
      <div
        ref={grid}
        role="grid"
        aria-label={formatDate(month, "month")}
        className="grid grid-cols-7 gap-y-0.5 text-center"
        onKeyDown={(e) => {
          const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
          if (step) move(addDays(focused, step));
          else if (e.key === "PageUp" || e.key === "PageDown") move(sameDayIn(addMonths(focused, e.key === "PageUp" ? -1 : 1), focused));
          else if (e.key === "Home") move(addDays(focused, -dayOfWeek(focused)));
          else if (e.key === "End") move(addDays(focused, 6 - dayOfWeek(focused)));
          else return;
          e.preventDefault();
        }}
      >
        {WEEKDAYS.map((w) => (
          <span key={w} role="columnheader" className="pb-1 text-2xs font-medium text-fg-3">
            {w}
          </span>
        ))}
        {monthGridDays(month).map((d) => {
          const outside = d.slice(0, 7) !== month.slice(0, 7);
          const selected = d === value;
          const ok = allowed(d);
          return (
            <button
              key={d}
              type="button"
              role="gridcell"
              data-day={d}
              aria-selected={selected}
              aria-label={formatDate(d, "long")}
              aria-current={d === today ? "date" : undefined}
              disabled={!ok}
              tabIndex={d === focused ? 0 : -1}
              onClick={() => onPick(d)}
              className={cn(
                "tabular mx-auto grid size-8 place-items-center rounded-md text-sm transition-colors",
                selected ? "bg-accent font-semibold text-accent-fg" : "hover:bg-hover",
                !selected && d === today && "font-semibold text-accent-text ring-1 ring-accent/40 ring-inset",
                !selected && outside && "text-fg-3",
                d === parsed && !selected && "bg-accent-soft",
                "disabled:pointer-events-none disabled:opacity-35",
              )}
            >
              {+d.slice(8)}
            </button>
          );
        })}
      </div>
      <div className="flex items-center gap-1 border-t border-line pt-2">
        {allowed(today) && (
          <button type="button" onClick={() => onPick(today)} className="h-7 rounded-md px-2 text-xs font-medium text-fg-2 hover:bg-hover hover:text-fg">
            Today
          </button>
        )}
        {allowed(addDays(today, 1)) && (
          <button type="button" onClick={() => onPick(addDays(today, 1))} className="h-7 rounded-md px-2 text-xs font-medium text-fg-2 hover:bg-hover hover:text-fg">
            Tomorrow
          </button>
        )}
        {clearable && value && (
          <button type="button" onClick={() => onPick(null)} className="ml-auto flex h-7 items-center gap-1 rounded-md px-2 text-xs font-medium text-fg-2 hover:bg-hover hover:text-danger">
            <X className="size-3.5" />
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
