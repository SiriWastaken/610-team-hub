"use client";

import { ChevronRight, Trash2 } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useState, useTransition, type FormEvent, type ReactNode } from "react";
import { createTaskAction, deleteTaskAction, updateTaskAction } from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Avatar, PriorityIcon, StatusIcon, SubteamDot } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { formatDate, formatTimestamp } from "@/lib/dates";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type Task,
  type TaskPriority,
  type TaskStatus,
} from "@/lib/domain";

type Draft = {
  title: string;
  description: string;
  subteamId: string;
  status: TaskStatus;
  priority: TaskPriority;
  startDate: string;
  dueDate: string;
  projectId: string;
  assigneeId: string;
  dependsOn: string[];
};
export type TaskDefaults = Partial<Pick<Draft, "subteamId" | "projectId" | "dueDate" | "status">>;

type State = { mode: "closed" } | { mode: "new"; defaults: TaskDefaults } | { mode: "edit"; taskId: string };

const Ctx = createContext<{ openTask: (id: string) => void; newTask: (defaults?: TaskDefaults) => void }>({
  openTask: () => {},
  newTask: () => {},
});
export const useTaskDialog = () => useContext(Ctx);

/** One task dialog for the whole app, so every view opens and edits tasks the same way. */
export function TaskDialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ mode: "closed" });
  const api = useMemo(
    () => ({
      openTask: (taskId: string) => setState({ mode: "edit", taskId }),
      newTask: (defaults: TaskDefaults = {}) => setState({ mode: "new", defaults }),
    }),
    [],
  );
  return (
    <Ctx value={api}>
      {children}
      {state.mode !== "closed" && (
        <TaskDialog
          key={state.mode === "edit" ? state.taskId : "new"}
          taskId={state.mode === "edit" ? state.taskId : null}
          defaults={state.mode === "new" ? state.defaults : {}}
          onClose={() => setState({ mode: "closed" })}
        />
      )}
    </Ctx>
  );
}

function toDraft(t: Task): Draft {
  return {
    title: t.title,
    description: t.description,
    subteamId: t.subteamId,
    status: t.status,
    priority: t.priority,
    startDate: t.startDate ?? "",
    dueDate: t.dueDate ?? "",
    projectId: t.projectId ?? "",
    assigneeId: t.assigneeId ?? "",
    dependsOn: t.dependsOn,
  };
}

function TaskDialog({ taskId, defaults, onClose }: { taskId: string | null; defaults: TaskDefaults; onClose: () => void }) {
  const ws = useWorkspace();
  const canEdit = useCan("task:write");
  const task = ws.lookup.task(taskId);

  if (taskId && !task) {
    return (
      <Dialog open onClose={onClose} title="Task not found" size="sm">
        <p className="text-sm text-fg-2">This task no longer exists. It may have been deleted.</p>
      </Dialog>
    );
  }
  if (!canEdit && task) return <TaskDetails task={task} onClose={onClose} />;
  if (!canEdit) return null;
  return <TaskForm task={task ?? null} defaults={defaults} onClose={onClose} />;
}

function TaskForm({ task, defaults, onClose }: { task: Task | null; defaults: TaskDefaults; onClose: () => void }) {
  const ws = useWorkspace();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [draft, setDraft] = useState<Draft>(
    task
      ? toDraft(task)
      : {
          title: "",
          description: "",
          subteamId: defaults.subteamId ?? ws.subteams[0]?.id ?? "",
          status: defaults.status ?? "not_started",
          priority: "medium",
          startDate: "",
          dueDate: defaults.dueDate ?? "",
          projectId: defaults.projectId ?? "",
          assigneeId: "",
          dependsOn: [],
        },
  );
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const [moreOpen, setMoreOpen] = useState(
    Boolean(task && (task.priority !== "medium" || task.startDate || task.projectId || task.dependsOn.length > 0)) ||
      Boolean(defaults.projectId),
  );

  const submit = useCallback(
    (e: FormEvent) => {
      e.preventDefault();
      startTransition(async () => {
        const result = task ? await updateTaskAction(task.id, draft) : await createTaskAction(draft);
        if (!result.ok) {
          setErrors(result.fieldErrors ?? {});
          if (Object.keys(result.fieldErrors ?? {}).some((k) => ["startDate", "subteamId", "projectId", "dependsOn"].includes(k))) setMoreOpen(true);
          toast(result.error, "error");
          return;
        }
        toast(task ? "Task saved" : "Task created");
        onClose();
      });
    },
    [draft, task, toast, onClose],
  );

  function remove() {
    if (!task) return;
    startTransition(async () => {
      const result = await deleteTaskAction(task.id);
      if (!result.ok) return toast(result.error, "error");
      toast("Task deleted");
      onClose();
    });
  }

  if (ws.subteams.length === 0) {
    return (
      <Dialog open onClose={onClose} title="New task" size="sm">
        <p className="text-sm text-fg-2">Tasks belong to a subteam board. A mentor needs to create a subteam first, in Admin.</p>
      </Dialog>
    );
  }

  const err = (k: string) => errors[k];
  const formId = "task-form";
  return (
    <Dialog
      open
      onClose={onClose}
      title={task ? "Edit task" : "New task"}
      size="lg"
      footer={
        <>
          {task &&
            (confirmDelete ? (
              <span className="mr-auto flex items-center gap-2 text-sm">
                Delete this task?
                <Button variant="danger" size="sm" onClick={remove} disabled={pending}>
                  Delete
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </span>
            ) : (
              <Button variant="ghost" size="sm" className="mr-auto text-danger" onClick={() => setConfirmDelete(true)}>
                <Trash2 />
                Delete
              </Button>
            ))}
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form={formId} disabled={pending}>
            {pending ? "Saving…" : task ? "Save" : "Create task"}
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <input
          autoFocus
          aria-label="Title"
          placeholder="Task title"
          value={draft.title}
          onChange={(e) => set("title", e.target.value)}
          aria-invalid={Boolean(err("title"))}
          className="w-full bg-transparent text-lg font-semibold outline-none placeholder:text-fg-3 focus-visible:outline-none"
        />
        {err("title") && <p className="-mt-3 text-xs text-danger">{err("title")}</p>}
        <Textarea
          aria-label="Description"
          placeholder="Details (optional)"
          value={draft.description}
          onChange={(e) => set("description", e.target.value)}
          rows={3}
        />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Status" htmlFor="t-status">
            <Select id="t-status" value={draft.status} onChange={(e) => set("status", e.target.value as TaskStatus)}>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Due date" htmlFor="t-due" error={err("dueDate")}>
            <Input id="t-due" type="date" value={draft.dueDate} onChange={(e) => set("dueDate", e.target.value)} />
          </Field>
          <Field label="Assignee" htmlFor="t-assignee" error={err("assigneeId")} className="col-span-2 sm:col-span-1">
            <Select id="t-assignee" value={draft.assigneeId} onChange={(e) => set("assigneeId", e.target.value)}>
              <option value="">Unassigned</option>
              {ws.users
                .filter((u) => !u.disabled || u.uid === draft.assigneeId)
                .map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.displayName}
                  </option>
                ))}
            </Select>
          </Field>
        </div>

        {/* Everything most tasks never need stays folded away. */}
        <details open={moreOpen} onToggle={(e) => setMoreOpen(e.currentTarget.open)} className="group">
          <summary className="flex w-fit cursor-pointer list-none items-center gap-1 text-xs font-medium text-fg-2 hover:text-fg">
            <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
            More options
          </summary>
          <div className="mt-3 flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label="Priority" htmlFor="t-priority">
                <Select id="t-priority" value={draft.priority} onChange={(e) => set("priority", e.target.value as TaskPriority)}>
                  {TASK_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_LABELS[p]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Start date" htmlFor="t-start" error={err("startDate")}>
                <Input id="t-start" type="date" value={draft.startDate} onChange={(e) => set("startDate", e.target.value)} />
              </Field>
              <Field label="Subteam" htmlFor="t-subteam" error={err("subteamId")} className="col-span-2 sm:col-span-1">
                <Select id="t-subteam" value={draft.subteamId} onChange={(e) => set("subteamId", e.target.value)}>
                  {ws.subteams.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Project" htmlFor="t-project" error={err("projectId")} className="col-span-2 sm:col-span-3">
                <Select id="t-project" value={draft.projectId} onChange={(e) => set("projectId", e.target.value)}>
                  <option value="">No project</option>
                  {ws.projects
                    .filter((p) => !p.archived || p.id === draft.projectId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </Select>
              </Field>
            </div>
            <DependencyPicker
              selfId={task?.id ?? null}
              value={draft.dependsOn}
              onChange={(v) => set("dependsOn", v)}
              error={err("dependsOn")}
            />
          </div>
        </details>

        {task && (
          <p className="text-xs text-fg-3">
            Created {formatTimestamp(task.createdAt)} by {ws.lookup.user(task.createdBy)?.displayName ?? "a former member"}. Last
            changed {formatTimestamp(task.updatedAt)}.
          </p>
        )}
      </form>
    </Dialog>
  );
}

function DependencyPicker({
  selfId,
  value,
  onChange,
  error,
}: {
  selfId: string | null;
  value: string[];
  onChange: (v: string[]) => void;
  error?: string;
}) {
  const ws = useWorkspace();
  const [query, setQuery] = useState("");
  const candidates = ws.tasks
    .filter((t) => t.id !== selfId && !value.includes(t.id))
    .filter((t) => !query || t.title.toLowerCase().includes(query.toLowerCase()))
    .slice(0, 6);
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor="t-deps" className="text-xs font-medium text-fg-2">
        Depends on
      </label>
      {value.length > 0 && (
        <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
          {value.map((id) => {
            const t = ws.lookup.task(id);
            return (
              <li key={id} className="flex h-8 items-center gap-2 px-2.5 text-sm">
                {t && <StatusIcon status={t.status} />}
                <span className="truncate">{t?.title ?? "Deleted task"}</span>
                <button
                  type="button"
                  onClick={() => onChange(value.filter((x) => x !== id))}
                  className="ml-auto text-xs text-fg-3 hover:text-danger"
                >
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <Input id="t-deps" placeholder="Search tasks to add a dependency" value={query} onChange={(e) => setQuery(e.target.value)} />
      {query && (
        <ul className="flex flex-col">
          {candidates.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => {
                  onChange([...value, t.id]);
                  setQuery("");
                }}
                className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-sm hover:bg-hover"
              >
                <SubteamDot color={ws.lookup.subteam(t.subteamId)?.color ?? "slate"} />
                <span className="truncate">{t.title}</span>
                <span className="ml-auto text-xs text-fg-3">{ws.lookup.subteam(t.subteamId)?.name}</span>
              </button>
            </li>
          ))}
          {candidates.length === 0 && <li className="px-2.5 py-1.5 text-sm text-fg-3">No matching tasks</li>}
        </ul>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

/** Read-only view for members. */
function TaskDetails({ task, onClose }: { task: Task; onClose: () => void }) {
  const ws = useWorkspace();
  const subteam = ws.lookup.subteam(task.subteamId);
  const assignee = ws.lookup.user(task.assigneeId);
  const rows: [string, ReactNode][] = [
    ["Status", <span key="s" className="flex items-center gap-2"><StatusIcon status={task.status} />{STATUS_LABELS[task.status]}</span>],
    ["Priority", <span key="p" className="flex items-center gap-2"><PriorityIcon priority={task.priority} />{PRIORITY_LABELS[task.priority]}</span>],
    ["Subteam", <span key="t" className="flex items-center gap-2">{subteam && <SubteamDot color={subteam.color} />}{subteam?.name ?? "Unknown"}</span>],
    ["Assignee", assignee ? <span key="a" className="flex items-center gap-2"><Avatar name={assignee.displayName} photoURL={assignee.photoURL} />{assignee.displayName}</span> : "Unassigned"],
    ["Project", ws.lookup.project(task.projectId)?.name ?? "None"],
    ["Start", task.startDate ? formatDate(task.startDate, "weekday") : "Not set"],
    ["Due", task.dueDate ? formatDate(task.dueDate, "weekday") : "Not set"],
  ];
  return (
    <Dialog open onClose={onClose} title="Task" size="lg">
      <h3 className="text-lg font-semibold">{task.title}</h3>
      {task.description ? (
        <p className="mt-2 text-sm whitespace-pre-wrap text-fg-2">{task.description}</p>
      ) : (
        <p className="mt-2 text-sm text-fg-3">No description.</p>
      )}
      <dl className="mt-5 grid grid-cols-[96px_1fr] gap-y-2.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-fg-3">{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
        {task.dependsOn.length > 0 && (
          <div className="contents">
            <dt className="text-fg-3">Depends on</dt>
            <dd className="flex flex-col gap-1">
              {task.dependsOn.map((id) => (
                <span key={id}>{ws.lookup.task(id)?.title ?? "Deleted task"}</span>
              ))}
            </dd>
          </div>
        )}
      </dl>
      <p className="mt-5 text-xs text-fg-3">Last changed {formatTimestamp(task.updatedAt)}. Only executives and mentors can edit tasks.</p>
    </Dialog>
  );
}
