"use client";

import { Check, Trash2 } from "lucide-react";
import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { createAgendaItemAction, deleteAgendaItemAction, updateAgendaItemAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { findConflicts, formatRange } from "@/lib/agenda";
import { formatDate } from "@/lib/dates";
import { AGENDA_CATEGORIES, AGENDA_CATEGORY_LABELS, type AgendaCategory, type AgendaItem, type Resource } from "@/lib/domain";

export interface EntryDraft {
  date: string;
  startTime: string;
  endTime: string;
}

/** Executives and up edit in place; everyone else sees the details. */
export function AgendaEntryDialog({
  entry,
  draft,
  dayItems,
  resources,
  onClose,
}: {
  entry: AgendaItem | null;
  draft: EntryDraft;
  /** Everything else on the entry's day, to warn about robot clashes before saving. */
  dayItems: AgendaItem[];
  resources: Resource[];
  onClose: () => void;
}) {
  const canEdit = useCan("agenda:write");
  if (!canEdit) return entry ? <EntryDetails entry={entry} resources={resources} onClose={onClose} /> : null;
  return <EntryForm entry={entry} draft={draft} dayItems={dayItems} resources={resources} onClose={onClose} />;
}

function EntryForm({ entry, draft, dayItems, resources, onClose }: { entry: AgendaItem | null; draft: EntryDraft; dayItems: AgendaItem[]; resources: Resource[]; onClose: () => void }) {
  const ws = useWorkspace();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [d, setD] = useState({
    title: entry?.title ?? "",
    date: entry?.date ?? draft.date,
    startTime: entry?.startTime ?? draft.startTime,
    endTime: entry?.endTime ?? draft.endTime,
    category: entry?.category ?? ("build" as AgendaCategory),
    location: entry?.location ?? "",
    subteamIds: entry?.subteamIds ?? [],
    resourceIds: entry?.resourceIds ?? [],
    description: entry?.description ?? "",
    notes: entry?.notes ?? "",
  });
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));
  const toggle = (k: "subteamIds" | "resourceIds", id: string) => setD((x) => ({ ...x, [k]: x[k].includes(id) ? x[k].filter((y) => y !== id) : [...x[k], id] }));

  // Robots in service, plus any retired ones this entry already holds.
  const bookable = resources.filter((r) => !r.archived || entry?.resourceIds.includes(r.id));
  const validTimes = d.startTime < d.endTime;
  const busy = (resourceId: string) =>
    validTimes ? findConflicts({ id: entry?.id ?? "", date: d.date, startTime: d.startTime, endTime: d.endTime, resourceIds: [resourceId] }, dayItems)[0]?.with : undefined;
  const clash = d.resourceIds.map((r) => ({ r, with: busy(r) })).find((c) => c.with);
  const name = (id: string) => resources.find((r) => r.id === id)?.name ?? "Robot";

  function submit(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = entry ? await updateAgendaItemAction(entry.id, { ...d, rev: entry.rev }) : await createAgendaItemAction(d);
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        return toast(r.error, "error");
      }
      toast(entry ? "Entry saved" : "Added to the agenda");
      onClose();
    });
  }
  function remove() {
    if (!entry) return;
    start(async () => {
      const r = await deleteAgendaItemAction(entry.id);
      if (!r.ok) return toast(r.error, "error");
      toast("Entry deleted");
      onClose();
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={entry ? "Edit agenda entry" : "New agenda entry"}
      footer={
        <>
          {entry &&
            (confirm ? (
              <span className="mr-auto flex items-center gap-2 text-sm">
                Delete entry?
                <Button size="sm" variant="danger" onClick={remove} disabled={pending}>
                  Delete
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
                  Keep
                </Button>
              </span>
            ) : (
              <Button size="sm" variant="ghost" className="mr-auto text-danger" onClick={() => setConfirm(true)}>
                <Trash2 />
                Delete
              </Button>
            ))}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="agenda-form" disabled={pending}>
            {pending ? "Saving…" : entry ? "Save" : "Add entry"}
          </Button>
        </>
      }
    >
      <form id="agenda-form" onSubmit={submit} className="grid grid-cols-2 gap-3 sm:grid-cols-4" noValidate>
        <Field label="Title" htmlFor="a-title" error={errors.title} className="col-span-2 sm:col-span-4">
          <Input id="a-title" autoFocus value={d.title} onChange={(e) => set("title", e.target.value)} placeholder="Drive practice" />
        </Field>
        <Field label="Date" htmlFor="a-date" error={errors.date} className="col-span-2">
          <DatePicker id="a-date" label="Date" clearable={false} value={d.date} onChange={(v) => v && set("date", v)} />
        </Field>
        <Field label="Starts" htmlFor="a-start" error={errors.startTime}>
          <Input id="a-start" type="time" step={300} value={d.startTime} onChange={(e) => set("startTime", e.target.value)} />
        </Field>
        <Field label="Ends" htmlFor="a-end" error={errors.endTime ?? (!validTimes && d.endTime ? "Ends before it starts" : undefined)}>
          <Input id="a-end" type="time" step={300} value={d.endTime} onChange={(e) => set("endTime", e.target.value)} aria-invalid={!validTimes} />
        </Field>
        <Field label="Category" htmlFor="a-cat" className="col-span-2">
          <Select id="a-cat" value={d.category} onChange={(e) => set("category", e.target.value as AgendaCategory)}>
            {AGENDA_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {AGENDA_CATEGORY_LABELS[c]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Location" htmlFor="a-loc" className="col-span-2">
          <Input id="a-loc" value={d.location} onChange={(e) => set("location", e.target.value)} placeholder="Shop" />
        </Field>

        <ChipField label="Robots" error={errors.resourceIds ?? (clash?.with ? `${name(clash.r)} is booked ${formatRange(clash.with)} for "${clash.with.title}"` : undefined)}>
          {bookable.length === 0 && <span className="text-xs text-fg-3">No robots yet. Add them from the robot column in the Day view.</span>}
          {bookable.map((r) => {
            const other = busy(r.id);
            const on = d.resourceIds.includes(r.id);
            return (
              <Chip key={r.id} on={on} danger={on && !!other} onClick={() => toggle("resourceIds", r.id)} title={other ? `Booked ${formatRange(other)} for ${other.title}` : "Free at this time"}>
                {r.name}
                <span className={cn("text-2xs", other ? "text-danger" : "text-fg-3")}>{other ? `Busy until ${formatRange(other).split(" to ")[1]}` : "Free"}</span>
              </Chip>
            );
          })}
        </ChipField>

        {ws.subteams.length > 0 && (
          <ChipField label="Subteams" error={errors.subteamIds}>
            {ws.subteams.map((s) => (
              <Chip key={s.id} on={d.subteamIds.includes(s.id)} onClick={() => toggle("subteamIds", s.id)}>
                <span aria-hidden className="size-2 rounded-full" style={{ background: `var(--sub-${s.color})` }} />
                {s.name}
              </Chip>
            ))}
          </ChipField>
        )}

        <Field label="Description" htmlFor="a-desc" className="col-span-2 sm:col-span-4">
          <Textarea id="a-desc" rows={2} value={d.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
        <Field label="Notes" htmlFor="a-notes" hint="Optional" className="col-span-2 sm:col-span-4">
          <Textarea id="a-notes" rows={2} value={d.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Bring spare batteries" />
        </Field>
      </form>
    </Dialog>
  );
}

function ChipField({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <fieldset className="col-span-2 flex flex-col gap-1.5 sm:col-span-4">
      <legend className="mb-1.5 text-xs font-medium text-fg-2">{label}</legend>
      <div className="flex flex-wrap gap-1.5">{children}</div>
      {error && (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      )}
    </fieldset>
  );
}

function Chip({ on, danger, onClick, title, children }: { on: boolean; danger?: boolean; onClick: () => void; title?: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      title={title}
      className={cn(
        "flex h-7 items-center gap-1.5 rounded-md border px-2 text-sm transition-colors",
        on ? "border-accent bg-accent-soft text-fg" : "border-line-strong text-fg-2 hover:bg-hover hover:text-fg",
        danger && "border-danger bg-danger-soft",
      )}
    >
      {on && <Check className="size-3.5" />}
      {children}
    </button>
  );
}

function EntryDetails({ entry, resources, onClose }: { entry: AgendaItem; resources: Resource[]; onClose: () => void }) {
  const ws = useWorkspace();
  const robots = entry.resourceIds.map((id) => resources.find((r) => r.id === id)?.name).filter(Boolean);
  const subteams = entry.subteamIds.map((id) => ws.lookup.subteam(id)?.name).filter(Boolean);
  const rows: [string, string][] = [
    ["When", `${formatDate(entry.date, "long")}, ${formatRange(entry)}`],
    ["Category", AGENDA_CATEGORY_LABELS[entry.category]],
    ["Where", entry.location],
    ["Robots", robots.join(", ")],
    ["Subteams", subteams.length ? subteams.join(", ") : "Whole team"],
  ];
  return (
    <Dialog open onClose={onClose} title="Agenda entry">
      <h3 className="text-lg font-semibold">{entry.title}</h3>
      <dl className="mt-4 grid grid-cols-[88px_1fr] gap-y-2 text-sm">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-fg-3">{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
      {entry.description && <p className="mt-4 text-sm whitespace-pre-wrap text-fg-2">{entry.description}</p>}
      {entry.notes && (
        <div className="mt-4 rounded-md bg-sidebar px-3 py-2 text-sm">
          <div className="mb-0.5 text-xs font-medium text-fg-3">Notes</div>
          <p className="whitespace-pre-wrap text-fg-2">{entry.notes}</p>
        </div>
      )}
    </Dialog>
  );
}
