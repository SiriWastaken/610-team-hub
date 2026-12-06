import { CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { CalendarView } from "@/features/calendar/calendar-view";
import { addDays, isDateString, monthGridDays, startOfWeek, todayIn } from "@/lib/dates";
import { listEvents } from "@/server/queries";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Calendar" };

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const { actor } = await requireUser();
  const sp = await searchParams;
  const view = sp.view === "week" ? "week" : "month";
  const anchor = typeof sp.date === "string" && isDateString(sp.date) ? sp.date : todayIn();
  const days =
    view === "month" ? monthGridDays(anchor) : Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i));
  const events = await listEvents(actor, days[0], days[days.length - 1]);

  return (
    <>
      <PageHeader title="Calendar" icon={<CalendarDays />} />
      <CalendarView
        view={view}
        anchor={anchor}
        days={days}
        events={events}
        openEventId={typeof sp.event === "string" ? sp.event : null}
      />
    </>
  );
}
