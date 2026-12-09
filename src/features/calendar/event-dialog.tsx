"use client";

import { Trash2 } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import { createEventAction, deleteEventAction, updateEventAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { formatDate } from "@/lib/dates";
import { EVENT_TYPE_LABELS, EVENT_TYPES, type EventType, type TeamEvent } from "@/lib/domain";

export function EventDialog({ event, defaultDate, defaultEndDate, onClose }: { event: TeamEvent | null; defaultDate: string; defaultEndDate?: string; onClose: () => void }) {
  const canEdit = useCan("event:write");
  if (!canEdit && event) return <EventDetails event={event} onClose={onClose} />;
  if (!canEdit) return null;
  return <EventForm event={event} defaultDate={defaultDate} defaultEndDate={defaultEndDate} onClose={onClose} />;
}

function EventForm({ event, defaultDate, defaultEndDate, onClose }: { event: TeamEvent | null; defaultDate: string; defaultEndDate?: string; onClose: () => void }) {
  const ws = useWorkspace();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [d, setD] = useState({
    title: event?.title ?? "",
    description: event?.description ?? "",
    type: event?.type ?? ("meeting" as EventType),
    startDate: event?.startDate ?? defaultDate,
    endDate: event?.endDate ?? defaultEndDate ?? defaultDate,
    startTime: event?.startTime ?? "",
    location: event?.location ?? "",
    subteamId: event?.subteamId ?? "",
  });
  const set = <K extends keyof typeof d>(k: K, v: (typeof d)[K]) => setD((x) => ({ ...x, [k]: v }));

  function submit(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = event ? await updateEventAction(event.id, d) : await createEventAction(d);
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        return toast(r.error, "error");
      }
      toast(event ? "Event saved" : "Event added");
      onClose();
    });
  }
  function remove() {
    if (!event) return;
    start(async () => {
      const r = await deleteEventAction(event.id);
      if (!r.ok) return toast(r.error, "error");
      toast("Event deleted");
      onClose();
    });
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={event ? "Edit event" : "New event"}
      footer={
        <>
          {event &&
            (confirm ? (
              <span className="mr-auto flex items-center gap-2 text-sm">
                Delete event?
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
          <Button variant="primary" type="submit" form="event-form" disabled={pending}>
            {pending ? "Saving…" : event ? "Save" : "Add event"}
          </Button>
        </>
      }
    >
      <form id="event-form" onSubmit={submit} className="grid grid-cols-2 gap-3" noValidate>
        <Field label="Title" htmlFor="e-title" error={errors.title} className="col-span-2">
          <Input id="e-title" autoFocus value={d.title} onChange={(e) => set("title", e.target.value)} placeholder="Ontario District Event" />
        </Field>
        <Field label="Type" htmlFor="e-type">
          <Select id="e-type" value={d.type} onChange={(e) => set("type", e.target.value as EventType)}>
            {EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {EVENT_TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Subteam" htmlFor="e-subteam" hint="Leave empty for the whole team">
          <Select id="e-subteam" value={d.subteamId} onChange={(e) => set("subteamId", e.target.value)}>
            <option value="">Whole team</option>
            {ws.subteams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Starts" htmlFor="e-start" error={errors.startDate}>
          <DatePicker
            id="e-start"
            label="Starts"
            clearable={false}
            value={d.startDate || null}
            onChange={(v) => v && setD((x) => ({ ...x, startDate: v, endDate: x.endDate < v ? v : x.endDate }))}
          />
        </Field>
        <Field label="Ends" htmlFor="e-end" error={errors.endDate}>
          <DatePicker id="e-end" label="Ends" clearable={false} value={d.endDate || null} min={d.startDate} onChange={(v) => v && set("endDate", v)} />
        </Field>
        <Field label="Time" htmlFor="e-time" error={errors.startTime} hint="Optional">
          <Input id="e-time" type="time" value={d.startTime} onChange={(e) => set("startTime", e.target.value)} />
        </Field>
        <Field label="Location" htmlFor="e-loc">
          <Input id="e-loc" value={d.location} onChange={(e) => set("location", e.target.value)} />
        </Field>
        <Field label="Notes" htmlFor="e-desc" className="col-span-2">
          <Textarea id="e-desc" rows={3} value={d.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
}

function EventDetails({ event, onClose }: { event: TeamEvent; onClose: () => void }) {
  const ws = useWorkspace();
  const when =
    event.startDate === event.endDate
      ? formatDate(event.startDate, "long")
      : `${formatDate(event.startDate, "weekday")} to ${formatDate(event.endDate, "weekday")}`;
  return (
    <Dialog open onClose={onClose} title={EVENT_TYPE_LABELS[event.type]}>
      <h3 className="text-lg font-semibold">{event.title}</h3>
      <dl className="mt-4 grid grid-cols-[88px_1fr] gap-y-2 text-sm">
        <dt className="text-fg-3">When</dt>
        <dd>
          {when}
          {event.startTime && `, ${event.startTime}`}
        </dd>
        {event.location && (
          <>
            <dt className="text-fg-3">Where</dt>
            <dd>{event.location}</dd>
          </>
        )}
        <dt className="text-fg-3">For</dt>
        <dd>{ws.lookup.subteam(event.subteamId)?.name ?? "Whole team"}</dd>
      </dl>
      {event.description && <p className="mt-4 text-sm whitespace-pre-wrap text-fg-2">{event.description}</p>}
    </Dialog>
  );
}
