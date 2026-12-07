"use client";

import { useState, useTransition, type FormEvent } from "react";
import { createResourceAction, renameResourceAction, setResourceArchivedAction } from "@/app/actions";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import type { ActionResult, Resource } from "@/lib/domain";

/** Add, rename, retire and restore robots. Retired robots keep their bookings but cannot be booked again. */
export function RobotsDialog({ resources, onClose }: { resources: Resource[]; onClose: () => void }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [name, setName] = useState("");
  const robots = resources.filter((r) => r.kind === "robot");

  const run = (fn: () => Promise<ActionResult<unknown>>, done?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return toast(r.error, "error");
      done?.();
    });
  function add(e: FormEvent) {
    e.preventDefault();
    if (name.trim()) run(() => createResourceAction({ name, kind: "robot" }), () => setName(""));
  }

  return (
    <Dialog open onClose={onClose} title="Robots" size="sm">
      <ul className="flex flex-col gap-1">
        {robots.map((r) => (
          <li key={`${r.id}-${r.name}`} className="flex items-center gap-2">
            <Input
              aria-label={`Name of ${r.name}`}
              defaultValue={r.name}
              disabled={r.archived || pending}
              className={r.archived ? "text-fg-3 line-through" : undefined}
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== r.name && run(() => renameResourceAction(r.id, e.target.value))}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => setResourceArchivedAction(r.id, !r.archived))}>
              {r.archived ? "Restore" : "Retire"}
            </Button>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="mt-3 flex gap-2">
        <Input aria-label="New robot name" value={name} onChange={(e) => setName(e.target.value)} placeholder={robots.length ? "Add a robot" : "Name your first robot"} autoFocus />
        <Button type="submit" size="sm" variant="primary" disabled={pending || !name.trim()}>
          Add
        </Button>
      </form>
      <p className="mt-3 text-xs text-fg-3">Retired robots keep their bookings but cannot be booked again.</p>
    </Dialog>
  );
}
