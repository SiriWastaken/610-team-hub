import Link from "next/link";
import { formatDate, relativeDay } from "@/lib/dates";
import { EVENT_TYPE_LABELS, type TeamEvent } from "@/lib/domain";

export function EventLink({ event, today }: { event: TeamEvent; today: string }) {
  const multi = event.endDate !== event.startDate;
  return (
    <Link
      href={`/calendar?date=${event.startDate}&event=${event.id}`}
      className="-mx-2 flex items-start gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-hover"
    >
      <span className="tabular min-w-14 shrink-0 pt-px text-xs whitespace-nowrap text-fg-3">{relativeDay(event.startDate, today)}</span>
      <span className="min-w-0">
        <span className={`block truncate ${event.type === "competition" ? "font-medium" : ""}`}>{event.title}</span>
        <span className="block truncate text-xs text-fg-3">
          {EVENT_TYPE_LABELS[event.type]}
          {multi && `, until ${formatDate(event.endDate)}`}
          {event.startTime && `, ${event.startTime}`}
        </span>
      </span>
    </Link>
  );
}
