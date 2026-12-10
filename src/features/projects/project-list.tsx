"use client";

import { Archive, ArchiveRestore, ChartGantt, Pencil, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { archiveProjectAction, createProjectAction, deleteProjectAction, updateProjectAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button, buttonClass } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { SubteamDot } from "@/components/ui/icons";
import { EmptyState, SectionHeading } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { relativeDay } from "@/lib/dates";
import type { Project } from "@/lib/domain";
import { buildOverview } from "@/lib/overview";

export function ProjectList() {
  const ws = useWorkspace();
  const canEdit = useCan("project:write");
  const [editing, setEditing] = useState<Project | "new" | null>(null);
  const position = new Map(ws.projects.map((p, i) => [p.id, i]));
  // Same logical order as everywhere else, not whichever deadline is nearest.
  const progress = buildOverview(ws.tasks, ws.projects, ws.today, ws.me.uid).progress.sort((a, b) => (position.get(a.project.id) ?? 0) - (position.get(b.project.id) ?? 0));
  const archived = ws.projects.filter((p) => p.archived);

  return (
    <div className="mx-auto w-full max-w-4xl py-6">
      {canEdit && (
        <div className="flex justify-end px-3 pb-3 md:px-5">
          <Button size="sm" variant="primary" onClick={() => setEditing("new")}>
            <Plus />
            New project
          </Button>
        </div>
      )}
      {progress.length === 0 ? (
        <EmptyState
          className="px-3 md:px-5"
          title="No active projects"
          body="Projects group related tasks across subteams, like a drivetrain build or a sponsorship drive, and show up as sections on the timeline."
        />
      ) : (
        <ul className="border-y border-line md:mx-5 md:rounded-md md:border-x">
          {progress.map(({ project, total, completed, overdue, nextDue }) => {
            const sub = ws.lookup.subteam(project.subteamId);
            return (
              <li key={project.id} className="group flex items-center gap-4 border-b border-line px-3 py-3 last:border-b-0 md:px-4">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Link href={`/projects/${project.id}`} className="truncate text-sm font-medium hover:underline">
                      {project.name}
                    </Link>
                    {sub && (
                      <span className="hidden items-center gap-1.5 text-xs text-fg-3 sm:flex">
                        <SubteamDot color={sub.color} />
                        {sub.name}
                      </span>
                    )}
                  </div>
                  {project.description && <p className="mt-0.5 truncate text-xs text-fg-3">{project.description}</p>}
                </div>
                <div className="hidden w-40 shrink-0 sm:block">
                  <div className="flex justify-between text-xs text-fg-3">
                    <span className="tabular">
                      {completed}/{total} done
                    </span>
                    {overdue > 0 ? <span className="text-danger">{overdue} overdue</span> : nextDue && <span>{relativeDay(nextDue, ws.today)}</span>}
                  </div>
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-active">
                    <div className="h-full bg-accent" style={{ width: `${total ? (completed / total) * 100 : 0}%` }} />
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-0.5">
                  <Link href={`/timeline?project=${project.id}`} className={buttonClass("ghost", "icon")} aria-label={`${project.name} timeline`} title="Timeline">
                    <ChartGantt />
                  </Link>
                  {canEdit && (
                    <Button size="icon" variant="ghost" aria-label={`Edit ${project.name}`} onClick={() => setEditing(project)}>
                      <Pencil />
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {archived.length > 0 && (
        <section className="mt-8 px-3 md:px-5">
          <SectionHeading>Archived</SectionHeading>
          <ul>
            {archived.map((p) => (
              <li key={p.id} className="flex h-9 items-center gap-2 text-sm text-fg-2">
                <span className="truncate">{p.name}</span>
                {canEdit && (
                  <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setEditing(p)}>
                    Edit
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {editing && <ProjectDialog project={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function ProjectDialog({ project, onClose }: { project: Project | null; onClose: () => void }) {
  const ws = useWorkspace();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false);
  const [d, setD] = useState({ name: project?.name ?? "", description: project?.description ?? "", subteamId: project?.subteamId ?? "" });
  const taskCount = project ? ws.tasks.filter((t) => t.projectId === project.id).length : 0;

  const run = (fn: () => Promise<{ ok: boolean; error?: string; fieldErrors?: Record<string, string> }>, done: string) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        return toast(r.error ?? "Failed", "error");
      }
      toast(done);
      onClose();
    });

  function submit(e: FormEvent) {
    e.preventDefault();
    run(() => (project ? updateProjectAction(project.id, d) : createProjectAction(d)), project ? "Project saved" : "Project created");
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title={project ? "Edit project" : "New project"}
      footer={
        <>
          {project && !confirm && (
            <span className="mr-auto flex gap-1">
              <Button size="sm" variant="ghost" onClick={() => run(() => archiveProjectAction(project.id, !project.archived), project.archived ? "Project restored" : "Project archived")}>
                {project.archived ? <ArchiveRestore /> : <Archive />}
                {project.archived ? "Restore" : "Archive"}
              </Button>
              <Button size="sm" variant="ghost" className="text-danger" onClick={() => setConfirm(true)}>
                <Trash2 />
                Delete
              </Button>
            </span>
          )}
          {project && confirm && (
            <span className="mr-auto flex items-center gap-2 text-sm">
              Delete? {taskCount} tasks stay on their boards.
              <Button size="sm" variant="danger" disabled={pending} onClick={() => run(() => deleteProjectAction(project.id), "Project deleted")}>
                Delete
              </Button>
            </span>
          )}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="project-form" disabled={pending}>
            {project ? "Save" : "Create project"}
          </Button>
        </>
      }
    >
      <form id="project-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <Field label="Name" htmlFor="p-name" error={errors.name}>
          <Input id="p-name" autoFocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Swerve drivetrain" />
        </Field>
        <Field label="Lead subteam" htmlFor="p-subteam" hint="Optional. Projects can include tasks from any subteam.">
          <Select id="p-subteam" value={d.subteamId} onChange={(e) => setD({ ...d, subteamId: e.target.value })}>
            <option value="">Cross-team</option>
            {ws.subteams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Description" htmlFor="p-desc">
          <Textarea id="p-desc" rows={3} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
        </Field>
      </form>
    </Dialog>
  );
}
