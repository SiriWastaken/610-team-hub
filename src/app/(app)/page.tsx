import { House } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/shell/page-header";
import { buttonClass } from "@/components/ui/button";
import { EmptyState, SectionHeading } from "@/components/ui/misc";
import { EventLink } from "@/features/calendar/event-link";
import { TaskRow } from "@/features/tasks/task-row";
import { formatDate, relativeDay, todayIn } from "@/lib/dates";
import { buildOverview } from "@/lib/overview";
import { can } from "@/lib/permissions";
import { listAllTasks, listProjects, listSubteams, listUpcomingEvents } from "@/server/queries";
import { requireUser } from "@/server/session";
import { APP_NAME } from "@/lib/brand";

export default async function OverviewPage() {
  const { actor, profile } = await requireUser();
  const today = todayIn();
  const [tasks, projects, subteams, events] = await Promise.all([
    listAllTasks(actor),
    listProjects(actor),
    listSubteams(actor),
    listUpcomingEvents(actor, 30),
  ]);
  const o = buildOverview(tasks, projects, today, profile.uid);

  if (subteams.length === 0) {
    return (
      <>
        <PageHeader title="Home" icon={<House />} meta={formatDate(today, "long")} />
        <div className="mx-auto w-full max-w-3xl px-5 py-10">
          <EmptyState
            title={`${APP_NAME} is ready for the season`}
            body={
              can(actor.role, "subteam:manage", actor.admin)
                ? "Start by creating Team 610's subteams, such as Mechanical, Electrical, Programming, and Business. Each subteam gets its own task board, and everything else builds on them."
                : "A mentor still needs to set up the subteams. Once they do, task boards, deadlines, and the calendar will appear here."
            }
            action={
              can(actor.role, "subteam:manage", actor.admin) && (
                <Link href="/admin#subteams" className={buttonClass("primary", "sm")}>
                  Set up subteams
                </Link>
              )
            }
          />
        </div>
      </>
    );
  }

  const attention = [...o.overdue, ...o.dueSoon];
  return (
    <>
      <PageHeader title="Home" icon={<House />} meta={formatDate(today, "long")} />
      <div className="mx-auto grid w-full max-w-6xl gap-x-10 gap-y-8 px-0 py-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:px-5">
        <div className="flex min-w-0 flex-col gap-8">
          <Summary
            items={[
              ["Overdue", o.overdue.length, o.overdue.length > 0 ? "danger" : undefined],
              ["Due this week", o.dueSoon.length],
              ["Blocked", o.blocked.length, o.blocked.length > 0 ? "warning" : undefined],
            ]}
          />

          <TaskSection title="Your tasks" empty="Nothing is assigned to you right now.">
            {o.mine.map((t) => (
              <TaskRow key={t.id} task={t} showSubteam />
            ))}
          </TaskSection>

          <TaskSection title="Needs attention" empty="Nothing is overdue or due in the next week.">
            {attention.map((t) => (
              <TaskRow key={t.id} task={t} showSubteam />
            ))}
          </TaskSection>
        </div>

        <aside className="flex flex-col gap-8 px-3 md:px-5 lg:px-0">
          <section>
            <SectionHeading action={<Link href="/calendar" className="text-xs text-fg-3 hover:text-fg">Calendar</Link>}>
              Upcoming events
            </SectionHeading>
            {events.length === 0 ? (
              <p className="py-2 text-sm text-fg-3">No events in the next 30 days.</p>
            ) : (
              <ul className="flex flex-col">
                {events.slice(0, 6).map((e) => (
                  <li key={e.id}>
                    <EventLink event={e} today={today} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <SectionHeading action={<Link href="/projects" className="text-xs text-fg-3 hover:text-fg">All projects</Link>}>
              Projects
            </SectionHeading>
            {o.progress.length === 0 ? (
              <p className="py-2 text-sm text-fg-3">No active projects.</p>
            ) : (
              <ul className="flex flex-col gap-3 pt-1">
                {o.progress.slice(0, 6).map((p) => (
                  <li key={p.project.id}>
                    <Link href={`/timeline#project-${p.project.id}`} className="group block">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate group-hover:underline">{p.project.name}</span>
                        <span className="tabular shrink-0 text-xs text-fg-3">
                          {p.completed}/{p.total}
                        </span>
                      </div>
                      <Progress value={p.total ? p.completed / p.total : 0} />
                      <p className="mt-1 text-xs text-fg-3">
                        {p.overdue > 0 ? <span className="text-danger">{p.overdue} overdue</span> : p.nextDue ? `Next due ${relativeDay(p.nextDue, today).toLowerCase()}` : p.total === 0 ? "No tasks yet" : "No open deadlines"}
                      </p>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

        </aside>
      </div>
    </>
  );
}

function Summary({ items }: { items: [string, number, ("danger" | "warning")?][] }) {
  return (
    <dl className="grid grid-cols-3 gap-y-4 px-3 md:px-5 lg:px-0">
      {items.map(([label, value, tone]) => (
        <div key={label}>
          <dt className="text-xs text-fg-3">{label}</dt>
          <dd className={`tabular mt-0.5 text-xl font-semibold ${tone === "danger" ? "text-danger" : tone === "warning" ? "text-warning" : ""}`}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function TaskSection({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <section>
      <div className="px-3 md:px-5 lg:px-0">
        <SectionHeading>{title}</SectionHeading>
      </div>
      {children.length === 0 ? (
        <p className="px-3 py-2 text-sm text-fg-3 md:px-5 lg:px-0">{empty}</p>
      ) : (
        <ul className="border-y border-line lg:rounded-md lg:border-x [&>li]:lg:px-3">{children}</ul>
      )}
    </section>
  );
}

function Progress({ value }: { value: number }) {
  return (
    <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-active" role="progressbar" aria-valuenow={Math.round(value * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className="h-full rounded-full bg-accent" style={{ width: `${value * 100}%` }} />
    </div>
  );
}
