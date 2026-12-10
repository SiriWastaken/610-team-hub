"use client";

import { projectsForSubteam } from "@/lib/ordering";
import { CalendarDays, Check, SquareCheckBig, FileText, FolderKanban, GitBranch, Link2, MessageSquare, Paperclip, Plus, Trash2, UserPlus, X } from "lucide-react";
import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useOptimistic,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import {
  addAttachmentAction,
  addCommentAction,
  createTaskAction,
  deleteCommentAction,
  editCommentAction,
  deleteTaskAction,
  joinTaskAction,
  listCommentsAction,
  markTaskMentionsReadAction,
  removeAttachmentAction,
  setTaskStatusAction,
  updateChecklistAction,
  updateTaskAction,
} from "@/app/actions";
import { applyChecklistOp } from "@/lib/checklists";
import type { ChecklistOp } from "@/lib/validation";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/field";
import { MentionInput, MentionText } from "@/features/mentions/mention-text";
import { Avatar, SubteamDot } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { checkOff } from "@/lib/board";
import { drivePickerEnabled, pickDriveFiles, preloadDrivePicker } from "./drive-picker";
import { formatDate, formatTimestamp } from "@/lib/dates";
import {
  PRIORITY_LABELS,
  STATUS_LABELS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  type ActionResult,
  type Checklist,
  type Task,
  type TaskComment,
  type TaskStatus,
} from "@/lib/domain";

export type TaskDefaults = {
  subteamId?: string;
  projectId?: string;
  startDate?: string;
  dueDate?: string;
  status?: TaskStatus;
  title?: string;
  /** Instead of opening the new card, hand it back (the journal links it in place). */
  onCreated?: (id: string, title: string) => void;
};

/** A part of the card to open straight to, from a card's menu. */
export type CardSection = "members" | "dates";
type State = { mode: "closed" } | { mode: "new"; defaults: TaskDefaults } | { mode: "edit"; taskId: string; section?: CardSection };

const Ctx = createContext<{ openTask: (id: string, section?: CardSection) => void; newTask: (defaults?: TaskDefaults) => void }>({
  openTask: () => {},
  newTask: () => {},
});
export const useTaskDialog = () => useContext(Ctx);

/** One card view for the whole app, so every page opens and edits tasks the same way. */
export function TaskDialogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ mode: "closed" });
  const canCreate = useCan("task:create");
  const api = useMemo(
    () => ({
      openTask: (taskId: string, section?: CardSection) => setState({ mode: "edit", taskId, section }),
      newTask: (defaults: TaskDefaults = {}) => setState({ mode: "new", defaults }),
    }),
    [],
  );
  const close = () => setState({ mode: "closed" });
  // A copied card link (?task=<id>) opens that card once the page is up, then leaves the address clean.
  useEffect(() => {
    const url = new URL(location.href);
    const id = url.searchParams.get("task");
    if (!id) return;
    api.openTask(id);
    url.searchParams.delete("task");
    history.replaceState(history.state, "", url);
  }, [api]);
  // C or N anywhere starts a new task. On a board the same keys open its inline composer instead.
  useEffect(() => {
    if (!canCreate) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || (e.key !== "c" && e.key !== "n")) return;
      const t = e.target as HTMLElement;
      if (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || document.querySelector("dialog[open], [data-column]")) return;
      e.preventDefault();
      api.newTask();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canCreate, api]);
  return (
    <Ctx value={api}>
      {children}
      {state.mode === "new" && <NewTask defaults={state.defaults} onCreated={api.openTask} onClose={close} />}
      {state.mode === "edit" && <CardDialog key={state.taskId + (state.section ?? "")} taskId={state.taskId} section={state.section} onClose={close} />}
    </Ctx>
  );
}

/** Only a title is needed. The card opens right after, for anything else. */
function NewTask({ defaults, onCreated, onClose }: { defaults: TaskDefaults; onCreated: (id: string) => void; onClose: () => void }) {
  const ws = useWorkspace();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const { onCreated: handBack, title: initialTitle = "", ...fields } = defaults;
  const [title, setTitle] = useState(initialTitle);
  const [subteamId, setSubteamId] = useState(defaults.subteamId ?? ws.lookup.project(defaults.projectId ?? null)?.subteamId ?? ws.subteams[0]?.id ?? "");
  const [projectId, setProjectId] = useState(defaults.projectId ?? "");
  const [dueDate, setDueDate] = useState(defaults.dueDate ?? "");

  if (ws.subteams.length === 0) {
    return (
      <Dialog open onClose={onClose} title="New task" size="sm">
        <p className="text-sm text-fg-2">Tasks belong to a subteam board. A mentor needs to create a subteam first, in Admin.</p>
      </Dialog>
    );
  }
  return (
    <Dialog open onClose={onClose} title="New task" size="sm">
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!title.trim()) return;
          startTransition(async () => {
            const r = await createTaskAction({ ...fields, title: title.trim(), subteamId, projectId: projectId || null, dueDate: dueDate || null });
            if (!r.ok) return toast(r.error, "error");
            if (!handBack) return onCreated(r.data);
            handBack(r.data, title.trim());
            onClose();
          });
        }}
      >
        <Input autoFocus aria-label="Task title" placeholder="What needs doing?" value={title} onChange={(e) => setTitle(e.target.value)} />
        <div className="grid grid-cols-2 gap-3">
          {!defaults.subteamId && (
            <Field label="Board" htmlFor="new-subteam" className="col-span-2">
              <Select id="new-subteam" value={subteamId} onChange={(e) => setSubteamId(e.target.value)}>
                {ws.subteams.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Project" htmlFor="new-project">
            <Select id="new-project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">No project</option>
              {projectsForSubteam(ws.projects, subteamId)
                .filter((p) => !p.archived)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Due date" htmlFor="new-due">
            <DatePicker id="new-due" label="Due date" placeholder="No due date" value={dueDate || null} onChange={(d) => setDueDate(d ?? "")} />
          </Field>
        </div>
        <Button variant="primary" type="submit" disabled={pending || !title.trim()} className="self-end">
          Add task
        </Button>
      </form>
    </Dialog>
  );
}

function CardDialog({ taskId, section, onClose }: { taskId: string; section?: CardSection; onClose: () => void }) {
  const ws = useWorkspace();
  const task = ws.lookup.task(taskId);
  // A card created a moment ago may not be in the workspace until the refresh lands.
  const [seen, setSeen] = useState(Boolean(task));
  if (task && !seen) setSeen(true);
  if (!task) {
    if (!seen) return null;
    return (
      <Dialog open onClose={onClose} title="Task not found" size="sm">
        <p className="text-sm text-fg-2">This task no longer exists. It may have been deleted.</p>
      </Dialog>
    );
  }
  return <Card task={task} section={section} onClose={onClose} />;
}

type Patch = Partial<Pick<Task, "title" | "description" | "status" | "priority" | "critical" | "startDate" | "dueDate" | "projectId" | "subteamId" | "assigneeIds" | "dependsOn" | "checklists">>;

type Section = "members" | "dates" | "project" | "checklist" | "dependencies" | "attachments";
const SECTIONS: { key: Section; label: string; icon: ReactNode }[] = [
  { key: "members", label: "Members", icon: <UserPlus /> },
  { key: "dates", label: "Dates", icon: <CalendarDays /> },
  { key: "project", label: "Project", icon: <FolderKanban /> },
  { key: "checklist", label: "Checklist", icon: <SquareCheckBig /> },
  { key: "dependencies", label: "Dependency", icon: <GitBranch /> },
  { key: "attachments", label: "Attachment", icon: <Paperclip /> },
];

function Card({ task: serverTask, section, onClose }: { task: Task; section?: CardSection; onClose: () => void }) {
  const ws = useWorkspace();
  const toast = useToast();
  const canEdit = useCan("task:write");
  const canJoin = useCan("task:join");
  const { openTask } = useTaskDialog();
  const [, startTransition] = useTransition();
  const [task, apply] = useOptimistic(serverTask, (t, p: Patch) => ({ ...t, ...p }));
  // Opening a card clears the reader's mentions on it.
  const mentioned = ws.mentions.some((m) => m.kind === "task" && m.targetId === serverTask.id);
  useEffect(() => {
    if (mentioned) void markTaskMentionsReadAction(serverTask.id);
  }, [mentioned, serverTask.id]);
  const subteam = ws.lookup.subteam(task.subteamId);

  // Every edit saves on its own, and only the fields it touches, like Trello.
  const save = (patch: Patch, run: () => Promise<ActionResult<unknown>> = () => updateTaskAction(task.id, patch)) =>
    new Promise<boolean>((resolve) =>
      startTransition(async () => {
        apply(patch);
        const r = await run();
        if (!r.ok) toast(r.fieldErrors ? Object.values(r.fieldErrors)[0] ?? r.error : r.error, "error");
        resolve(r.ok);
      }),
    );
  // The picker draws outside this modal, where the page is inert, so the card steps aside and reopens after.
  const pickDrive = async () => {
    onClose();
    try {
      for (const f of await pickDriveFiles(ws.me.email)) {
        const r = await addAttachmentAction(task.id, { url: f.url, title: f.name });
        if (!r.ok) {
          toast(r.error, "error");
          break;
        }
      }
    } catch (e) {
      if (e instanceof Error && e.message) toast(e.message, "error");
    }
    openTask(task.id);
  };
  useEffect(() => {
    if (drivePickerEnabled && canEdit) preloadDrivePicker().catch(() => {});
  }, [canEdit]);

  // Like Trello: empty parts stay out of the way until someone adds them from the bar under the title.
  const [shown, setShown] = useState<Section[]>(section ? [section] : []);
  const blocked = ws.tasks.some((t) => t.dependsOn.includes(task.id));
  const has: Record<Section, boolean> = {
    members: task.assigneeIds.length > 0,
    dates: Boolean(task.startDate || task.dueDate),
    project: Boolean(task.projectId),
    // Each click adds another checklist, so the button stays.
    checklist: false,
    dependencies: task.dependsOn.length > 0 || blocked,
    attachments: task.attachments.length > 0,
  };
  const show = Object.fromEntries(SECTIONS.map(({ key }) => [key, has[key] || shown.includes(key)])) as Record<Section, boolean>;
  // People who can only join a card always see the Join button.
  if (!canEdit && canJoin) show.members = true;
  const opened = (key: Section) => key === section || (shown.includes(key) && !has[key]);
  const addable = canEdit ? SECTIONS.filter(({ key }) => !show[key]) : [];

  // A new checklist opens ready for its first item.
  const [newList, setNewList] = useState<string | null>(null);
  const checklist = (op: ChecklistOp) => save({ checklists: applyChecklistOp(task.checklists, op) }, () => updateChecklistAction(task.id, op));
  const addSection = (key: Section) => {
    if (key !== "checklist") return setShown((s) => [...s, key]);
    const listId = crypto.randomUUID();
    setNewList(listId);
    void checklist({ op: "addList", listId, title: "Checklist" });
  };

  const toggleDone = () => {
    const { status, order } = checkOff(task, ws.tasks.filter((t) => t.subteamId === task.subteamId));
    save({ status }, () => setTaskStatusAction(task.id, status, order));
  };

  return (
    <Dialog open onClose={onClose} title={subteam?.name ?? "Task"} size="xl">
      <div className="flex items-start gap-3">
        <button
          type="button"
          role="checkbox"
          aria-checked={task.status === "completed"}
          aria-label={task.status === "completed" ? "Mark not done" : "Mark done"}
          disabled={!canEdit}
          onClick={toggleDone}
          className={cn(
            "mt-1 grid size-5 shrink-0 place-items-center rounded-full border transition-colors",
            task.status === "completed" ? "border-accent bg-accent text-accent-fg" : "border-line-strong hover:border-accent",
          )}
        >
          {task.status === "completed" && <Check className="size-3.5" strokeWidth={3} />}
        </button>
        <TitleEditor title={task.title} readOnly={!canEdit} onSave={(title) => save({ title })} />
      </div>
      {addable.length > 0 && (
        <div role="toolbar" aria-label="Add to card" className="mt-4 ml-8 flex flex-wrap gap-1.5">
          {addable.map(({ key, label, icon }) => (
            <Button key={key} size="sm" onClick={() => addSection(key)}>
              {icon}
              {label}
            </Button>
          ))}
        </div>
      )}
      <div className="mt-5 flex flex-col gap-6 sm:flex-row">
        <div className="flex min-w-0 flex-1 flex-col gap-6">
          {(show.members || show.dates || show.project) && (
            <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
              {show.members && (
                <Members
                  task={task}
                  canEdit={canEdit}
                  initialOpen={opened("members")}
                  onChange={(assigneeIds) => save({ assigneeIds })}
                  onJoin={canJoin ? () => save({ assigneeIds: [...task.assigneeIds, ws.me.uid] }, () => joinTaskAction(task.id)) : undefined}
                />
              )}
              {show.dates && <Dates task={task} canEdit={canEdit} save={save} autoFocus={opened("dates")} />}
              {show.project && (
                <Field label="Project" htmlFor="card-project" className="w-48">
                  <Select
                    id="card-project"
                    autoFocus={opened("project")}
                    disabled={!canEdit}
                    value={task.projectId ?? ""}
                    onChange={(e) => save({ projectId: e.target.value || null })}
                  >
                    <option value="">No project</option>
                    {projectsForSubteam(ws.projects, task.subteamId)
                      .filter((p) => !p.archived || p.id === task.projectId)
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                  </Select>
                </Field>
              )}
            </div>
          )}
          <Description value={task.description} canEdit={canEdit} onSave={(description) => save({ description })} />
          {task.checklists.map((l) => (
            <ChecklistBlock key={l.id} list={l} canEdit={canEdit} canTick={canEdit || canJoin} autoAdd={l.id === newList} onOp={checklist} />
          ))}
          {show.dependencies && (
            <Dependencies task={task} canEdit={canEdit} initialOpen={opened("dependencies")} onChange={(dependsOn) => save({ dependsOn })} />
          )}
          {show.attachments && (
            <Attachments
              task={task}
              canEdit={canEdit}
              initialOpen={opened("attachments")}
              onPickDrive={drivePickerEnabled && canEdit ? pickDrive : undefined}
            />
          )}
          <Comments task={task} />
        </div>

        <aside className="order-first flex w-full shrink-0 flex-col gap-3 sm:order-none sm:w-44">
          <Field label="Status" htmlFor="card-status">
            <Select id="card-status" disabled={!canEdit} value={task.status} onChange={(e) => save({ status: e.target.value as TaskStatus })}>
              {TASK_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Priority" htmlFor="card-priority">
            <Select id="card-priority" disabled={!canEdit} value={task.priority} onChange={(e) => save({ priority: e.target.value as Task["priority"] })}>
              {[...TASK_PRIORITIES].reverse().map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </Select>
          </Field>
          <button
            type="button"
            aria-pressed={task.critical}
            disabled={!canEdit}
            onClick={() => save({ critical: !task.critical })}
            title={canEdit ? "Shows this task in red on the timeline" : "Executives and mentors decide what is on the critical path"}
            className={cn(
              "h-8 rounded-md border px-2.5 text-left text-sm disabled:cursor-default",
              task.critical ? "border-danger bg-danger-soft font-medium text-danger" : "border-line-strong text-fg-2 enabled:hover:bg-hover disabled:opacity-60",
            )}
          >
            {task.critical ? "On the critical path" : "Critical path"}
          </button>
          <Field label="Board" htmlFor="card-subteam">
            <Select id="card-subteam" disabled={!canEdit} value={task.subteamId} onChange={(e) => save({ subteamId: e.target.value })}>
              {ws.subteams.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </aside>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <p className="text-xs text-fg-3">
          Added {formatTimestamp(task.createdAt)} by {ws.lookup.user(task.createdBy)?.displayName ?? "a former member"}.
        </p>
        {canEdit && <DeleteTask task={task} onDeleted={onClose} />}
      </div>
    </Dialog>
  );
}

/**
 * Start and due date side by side. They may be the same day. Moving one past the other carries the other
 * along, the way a calendar moves an event's end with its start, instead of refusing the change.
 */
function Dates({ task, canEdit, save, autoFocus }: { task: Task; canEdit: boolean; save: (p: Patch) => Promise<boolean>; autoFocus?: boolean }) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-xs font-medium text-fg-2">Dates</legend>
      <div className="grid grid-cols-2 gap-1.5">
        <label className="flex flex-col gap-1 text-2xs text-fg-3">
          Start
          <DatePicker
            id="card-start"
            label="Start date"
            placeholder="No start"
            disabled={!canEdit}
            value={task.startDate}
            onChange={(startDate) => save(startDate && task.dueDate && startDate > task.dueDate ? { startDate, dueDate: startDate } : { startDate })}
          />
        </label>
        <label className="flex flex-col gap-1 text-2xs text-fg-3">
          Due
          <DatePicker
            id="card-due"
            label="Due date"
            placeholder="No due date"
            autoFocus={autoFocus}
            disabled={!canEdit}
            value={task.dueDate}
            onChange={(dueDate) => save(dueDate && task.startDate && dueDate < task.startDate ? { dueDate, startDate: dueDate } : { dueDate })}
          />
        </label>
      </div>
    </fieldset>
  );
}

function TitleEditor({ title, readOnly, onSave }: { title: string; readOnly: boolean; onSave: (t: string) => void }) {
  return (
    <textarea
      key={title}
      aria-label="Title"
      defaultValue={title}
      readOnly={readOnly}
      rows={1}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          e.currentTarget.blur();
        }
      }}
      onBlur={(e) => {
        const next = e.currentTarget.value.trim();
        if (!next) e.currentTarget.value = title;
        else if (next !== title) onSave(next);
      }}
      className="field-sizing-content w-full resize-none rounded-md bg-transparent px-1 -mx-1 text-lg font-semibold outline-none focus:bg-hover focus:ring-2 focus:ring-accent/20"
    />
  );
}

function SectionTitle({ icon, children, action }: { icon: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center gap-2 text-sm font-semibold [&>svg]:size-4 [&>svg]:text-fg-3">
      {icon}
      <h3>{children}</h3>
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
}

function Members({
  task,
  canEdit,
  onChange,
  onJoin,
  initialOpen = false,
}: {
  task: Task;
  canEdit: boolean;
  onChange: (ids: string[]) => void;
  onJoin?: () => void;
  initialOpen?: boolean;
}) {
  const ws = useWorkspace();
  const [open, setOpen] = useState(initialOpen);
  const [query, setQuery] = useState("");
  const people = ws.users
    .filter((u) => !u.disabled || task.assigneeIds.includes(u.uid))
    .filter((u) => !query || u.displayName.toLowerCase().includes(query.toLowerCase()));
  const toggle = (uid: string) =>
    onChange(task.assigneeIds.includes(uid) ? task.assigneeIds.filter((x) => x !== uid) : [...task.assigneeIds, uid]);

  return (
    <section>
      <h3 className="mb-1.5 text-xs font-medium text-fg-2">Members</h3>
      <div className="flex flex-wrap items-center gap-1.5">
        {task.assigneeIds.map((id) => {
          const u = ws.lookup.user(id);
          return (
            <span key={id} className="flex h-7 items-center gap-1.5 rounded-full bg-hover pr-2.5 pl-1 text-sm">
              <Avatar name={u?.displayName ?? "?"} photoURL={u?.photoURL} />
              {u?.displayName ?? "Former member"}
            </span>
          );
        })}
        {task.assigneeIds.length === 0 && !canEdit && !onJoin && <span className="text-sm text-fg-3">No one yet</span>}
        {!canEdit && onJoin && !task.assigneeIds.includes(ws.me.uid) && (
          <button
            type="button"
            onClick={onJoin}
            className="flex h-7 items-center gap-1.5 rounded-full border border-dashed border-line-strong px-2.5 text-sm text-fg-2 hover:bg-hover hover:text-fg"
          >
            <UserPlus className="size-3.5" />
            Join
          </button>
        )}
        {canEdit && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex h-7 items-center gap-1.5 rounded-full border border-dashed border-line-strong px-2.5 text-sm text-fg-2 hover:bg-hover hover:text-fg"
          >
            <UserPlus className="size-3.5" />
            {task.assigneeIds.length ? "Edit" : "Add members"}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2 rounded-lg border border-line p-2 shadow-pop">
          <Input
            autoFocus
            aria-label="Search members"
            placeholder="Search people"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setOpen(false);
              }
            }}
          />
          <ul className="scroll-quiet mt-1 max-h-56 overflow-y-auto">
            {people.map((u) => {
              const on = task.assigneeIds.includes(u.uid);
              return (
                <li key={u.uid}>
                  <button
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={on}
                    onClick={() => toggle(u.uid)}
                    className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-sm hover:bg-hover"
                  >
                    <Avatar name={u.displayName} photoURL={u.photoURL} />
                    <span className="truncate">{u.displayName}</span>
                    {on && <Check className="ml-auto size-4 text-accent" />}
                  </button>
                </li>
              );
            })}
            {people.length === 0 && <li className="px-2 py-1.5 text-sm text-fg-3">No one matches</li>}
          </ul>
        </div>
      )}
    </section>
  );
}

function Description({ value, canEdit, onSave }: { value: string; canEdit: boolean; onSave: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const commit = () => {
    if (draft !== value) onSave(draft);
    setEditing(false);
  };
  return (
    <section>
      <SectionTitle icon={<FileText />}>Description</SectionTitle>
      {editing ? (
        <div className="flex flex-col gap-2">
          <MentionInput
            autoFocus
            label="Description"
            placeholder="Add more detail. @ to mention someone or a task."
            value={draft}
            className="min-h-28"
            onChange={setDraft}
            onSubmit={commit}
            onEscape={() => setEditing(false)}
          />
          <div className="flex gap-2">
            <Button variant="primary" size="sm" onClick={commit}>
              Save
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : canEdit ? (
        <button
          type="button"
          onClick={() => {
            setDraft(value);
            setEditing(true);
          }}
          className={cn(
            "w-full rounded-md px-3 py-2 text-left text-sm whitespace-pre-wrap",
            value ? "hover:bg-hover" : "min-h-14 bg-hover text-fg-3 hover:bg-hover",
          )}
        >
          {value ? <MentionText text={value} /> : "Add more detail"}
        </button>
      ) : (
        <p className={cn("text-sm", !value && "text-fg-3")}>{value ? <MentionText text={value} /> : "No description."}</p>
      )}
    </section>
  );
}

/** One checklist, like Trello's: a progress bar, items to tick, and "Add an item" that stays open for the next one. */
function ChecklistBlock({
  list,
  canEdit,
  canTick,
  autoAdd,
  onOp,
}: {
  list: Checklist;
  canEdit: boolean;
  canTick: boolean;
  autoAdd: boolean;
  onOp: (op: ChecklistOp) => Promise<boolean>;
}) {
  const [adding, setAdding] = useState(autoAdd);
  const [text, setText] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [hideDone, setHideDone] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const done = list.items.filter((i) => i.done).length;
  const pct = list.items.length ? Math.round((done / list.items.length) * 100) : 0;
  const items = hideDone ? list.items.filter((i) => !i.done) : list.items;
  // Escape closes the field, not the card.
  const escape = (e: React.KeyboardEvent, close: () => void) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    close();
  };
  const add = () => {
    const t = text.trim();
    if (!t) return;
    setText("");
    void onOp({ op: "addItem", listId: list.id, itemId: crypto.randomUUID(), text: t });
  };

  return (
    <section aria-label={list.title}>
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <SquareCheckBig className="size-4 shrink-0 text-fg-3" />
        {renaming ? (
          <Input
            autoFocus
            aria-label="Checklist name"
            defaultValue={list.title}
            className="h-7"
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              escape(e, () => setRenaming(false));
            }}
            onBlur={(e) => {
              const title = e.currentTarget.value.trim();
              if (title && title !== list.title) void onOp({ op: "renameList", listId: list.id, title });
              setRenaming(false);
            }}
          />
        ) : (
          <h3>
            <button type="button" disabled={!canEdit} onClick={() => setRenaming(true)} className="rounded text-left enabled:hover:underline">
              {list.title}
            </button>
          </h3>
        )}
        <span className="ml-auto flex shrink-0 gap-1">
          {done > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setHideDone((h) => !h)}>
              {hideDone ? `Show checked (${done})` : "Hide checked"}
            </Button>
          )}
          {canEdit &&
            (confirmDelete ? (
              <>
                <Button variant="danger" size="sm" onClick={() => void onOp({ op: "deleteList", listId: list.id })}>
                  Delete checklist
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                  Keep
                </Button>
              </>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => (list.items.length ? setConfirmDelete(true) : onOp({ op: "deleteList", listId: list.id }))}>
                Delete
              </Button>
            ))}
        </span>
      </div>
      <div className="flex items-center gap-2.5">
        <span className="tabular w-8 shrink-0 text-right text-xs text-fg-3">{pct}%</span>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-hover" role="progressbar" aria-label={`${list.title} progress`} aria-valuenow={pct}>
          <div className={cn("h-full rounded-full transition-[width] duration-300", pct === 100 ? "bg-accent" : "bg-fg-3")} style={{ width: `${pct}%` }} />
        </div>
      </div>
      <ul className="mt-2 flex flex-col">
        {items.map((item) => (
          <li key={item.id} className="group/item flex min-h-8 items-start gap-2.5 rounded-md py-1 pr-1 pl-2.5 hover:bg-hover">
            <button
              type="button"
              role="checkbox"
              aria-checked={item.done}
              aria-label={item.text}
              disabled={!canTick}
              onClick={() => void onOp({ op: "toggleItem", listId: list.id, itemId: item.id, done: !item.done })}
              className={cn(
                "mt-0.5 grid size-4 shrink-0 place-items-center rounded-[4px] border transition-colors",
                item.done ? "border-accent bg-accent text-accent-fg" : "border-line-strong bg-surface enabled:hover:border-accent",
              )}
            >
              {item.done && <Check className="size-3" strokeWidth={3} />}
            </button>
            {editing === item.id ? (
              <Input
                autoFocus
                aria-label="Edit item"
                defaultValue={item.text}
                className="h-7 flex-1"
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  escape(e, () => setEditing(null));
                }}
                onBlur={(e) => {
                  const t = e.currentTarget.value.trim();
                  if (t && t !== item.text) void onOp({ op: "editItem", listId: list.id, itemId: item.id, text: t });
                  setEditing(null);
                }}
              />
            ) : (
              <button
                type="button"
                disabled={!canEdit}
                onClick={() => setEditing(item.id)}
                className={cn("min-w-0 flex-1 text-left text-sm break-words", item.done && "text-fg-3 line-through")}
              >
                {item.text}
              </button>
            )}
            {canEdit && editing !== item.id && (
              <button
                type="button"
                aria-label={`Delete ${item.text}`}
                onClick={() => void onOp({ op: "deleteItem", listId: list.id, itemId: item.id })}
                className="grid size-6 shrink-0 place-items-center rounded text-fg-3 opacity-0 group-hover/item:opacity-100 hover:text-danger focus-visible:opacity-100"
              >
                <X className="size-3.5" />
              </button>
            )}
          </li>
        ))}
        {hideDone && items.length === 0 && <li className="py-1 pl-2.5 text-sm text-fg-3">Everything here is checked.</li>}
      </ul>
      {canEdit &&
        (adding ? (
          <form
            className="mt-1 flex flex-col gap-2 pl-8"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <Input
              autoFocus
              aria-label="Add an item"
              placeholder="Add an item"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => escape(e, () => setAdding(false))}
            />
            <div className="flex gap-2">
              <Button variant="primary" size="sm" type="submit" disabled={!text.trim()}>
                Add
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setAdding(false)}>
                Cancel
              </Button>
            </div>
          </form>
        ) : (
          <Button size="sm" className="mt-1 ml-8" onClick={() => setAdding(true)}>
            Add an item
          </Button>
        ))}
    </section>
  );
}

function Attachments({
  task,
  canEdit,
  onPickDrive,
  initialOpen = false,
}: {
  task: Task;
  canEdit: boolean;
  onPickDrive?: () => void;
  initialOpen?: boolean;
}) {
  const toast = useToast();
  const [adding, setAdding] = useState(initialOpen);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  if (!canEdit && task.attachments.length === 0) return null;

  const add = () =>
    startTransition(async () => {
      const r = await addAttachmentAction(task.id, { url: url.trim(), title: title.trim() });
      if (!r.ok) return setError(r.fieldErrors?.url ?? r.error);
      setUrl("");
      setTitle("");
      setError("");
      setAdding(false);
    });

  return (
    <section>
      <SectionTitle
        icon={<Paperclip />}
        action={
          canEdit &&
          !adding && (
            <span className="flex gap-1">
              {onPickDrive && (
                <Button variant="ghost" size="sm" onClick={onPickDrive}>
                  <FileText />
                  Google Drive
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
                <Plus />
                {onPickDrive ? "Link" : "Add"}
              </Button>
            </span>
          )
        }
      >
        Attachments
      </SectionTitle>
      {task.attachments.length > 0 && (
        <ul className="flex flex-col gap-1">
          {task.attachments.map((a) => (
            <li key={a.id} className="group flex h-9 items-center gap-2.5 rounded-md px-2 hover:bg-hover">
              {a.kind === "drive" ? <FileText className="size-4 shrink-0 text-accent" /> : <Link2 className="size-4 shrink-0 text-fg-3" />}
              <a href={a.url} target="_blank" rel="noreferrer noopener" className="min-w-0 truncate text-sm hover:underline">
                {a.title || a.url}
              </a>
              {a.kind === "drive" && <span className="shrink-0 text-xs text-fg-3">Google Drive</span>}
              {canEdit && (
                <button
                  type="button"
                  aria-label={`Remove ${a.title || "attachment"}`}
                  onClick={() =>
                    startTransition(async () => {
                      const r = await removeAttachmentAction(task.id, a.id);
                      if (!r.ok) toast(r.error, "error");
                    })
                  }
                  className="ml-auto grid size-6 shrink-0 place-items-center rounded text-fg-3 opacity-0 group-hover:opacity-100 hover:text-danger focus-visible:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <form
          className="mt-2 flex flex-col gap-2 rounded-lg border border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <Input
            autoFocus
            aria-label="Link"
            placeholder="Paste a link, such as a Google Drive file"
            value={url}
            aria-invalid={Boolean(error)}
            onChange={(e) => setUrl(e.target.value)}
          />
          <Input aria-label="Link name" placeholder="Name (optional)" value={title} onChange={(e) => setTitle(e.target.value)} />
          {error && <p className="text-xs text-danger">{error}</p>}
          <div className="flex gap-2">
            <Button variant="primary" size="sm" type="submit" disabled={pending || !url.trim()}>
              Attach
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
      {!adding && task.attachments.length === 0 && <p className="text-sm text-fg-3">Link files from Google Drive or anywhere else.</p>}
    </section>
  );
}

function Comments({ task }: { task: Task }) {
  const ws = useWorkspace();
  const toast = useToast();
  const canModerate = useCan("comment:moderate");
  const [comments, setComments] = useState<TaskComment[] | null>(null);
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [pending, startTransition] = useTransition();

  // commentCount rides on the task document, so a new comment from anyone refetches here.
  useEffect(() => {
    let live = true;
    listCommentsAction(task.id).then((r) => {
      if (live && r.ok) setComments(r.data);
    });
    return () => {
      live = false;
    };
  }, [task.id, task.commentCount]);

  const saveEdit = () => {
    if (!editing) return;
    const { id, body: text } = editing;
    if (!text.trim()) return;
    setEditing(null);
    startTransition(async () => {
      const r = await editCommentAction(task.id, id, text);
      if (!r.ok) return toast(r.error, "error");
      const fresh = await listCommentsAction(task.id);
      if (fresh.ok) setComments(fresh.data);
    });
  };

  const post = () => {
    const text = body.trim();
    if (!text) return;
    setBody("");
    startTransition(async () => {
      const r = await addCommentAction(task.id, text);
      if (!r.ok) {
        setBody(text);
        toast(r.error, "error");
      }
    });
  };

  return (
    <section>
      <SectionTitle icon={<MessageSquare />}>Comments</SectionTitle>
      <div className="flex gap-2.5">
        <span className="mt-1 shrink-0"><Avatar name={ws.me.displayName} photoURL={ws.me.photoURL} size={28} /></span>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <MentionInput
            label="Write a comment"
            placeholder="Write a comment. @ to mention someone."
            value={body}
            className="min-h-9"
            onChange={setBody}
            onSubmit={post}
            enterSubmits
          />
          {body.trim() && (
            <Button variant="primary" size="sm" className="self-start" disabled={pending} onClick={post}>
              Comment
            </Button>
          )}
        </div>
      </div>
      <ul className="mt-4 flex flex-col gap-4">
        {comments === null && <li className="text-sm text-fg-3">Loading comments</li>}
        {comments
          ?.toReversed()
          .map((c) => {
            const author = ws.lookup.user(c.authorId);
            const mine = c.authorId === ws.me.uid;
            return (
              <li key={c.id} className="flex gap-2.5">
                <Avatar name={author?.displayName ?? "?"} photoURL={author?.photoURL} size={28} />
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-fg-3">
                    <span className="font-medium text-fg">{author?.displayName ?? "Former member"}</span> {formatTimestamp(c.createdAt)}
                  </p>
                  {editing?.id === c.id ? (
                    <div className="mt-1 flex flex-col gap-2">
                      <MentionInput label="Edit comment" value={editing.body} className="min-h-9" onChange={(v) => setEditing({ id: c.id, body: v })} onSubmit={saveEdit} enterSubmits />
                      <div className="flex gap-1.5">
                        <Button variant="primary" size="sm" disabled={pending || !editing.body.trim()} onClick={saveEdit}>
                          Save
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-1 rounded-md bg-hover px-3 py-2 text-sm">
                      <MentionText text={c.body} />
                      {c.edited && <span className="ml-1 text-xs text-fg-3">(edited)</span>}
                    </p>
                  )}
                  {mine && editing?.id !== c.id && (
                    <button type="button" onClick={() => setEditing({ id: c.id, body: c.body })} className="mt-1 mr-3 text-xs text-fg-3 hover:text-fg hover:underline">
                      Edit
                    </button>
                  )}
                  {(mine || canModerate) && editing?.id !== c.id && (
                    <button
                      type="button"
                      onClick={() =>
                        startTransition(async () => {
                          const r = await deleteCommentAction(task.id, c.id);
                          if (!r.ok) toast(r.error, "error");
                        })
                      }
                      className="mt-1 text-xs text-fg-3 hover:text-danger hover:underline"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </li>
            );
          })}
      </ul>
    </section>
  );
}

/**
 * What this task waits on, and what waits on it. Picking from the list adds a dependency in one click:
 * focusing the search shows likely candidates (same project, then same board, soonest due first)
 * before anything is typed, and arrow keys and Enter work.
 */
function Dependencies({
  task,
  canEdit,
  onChange,
  initialOpen = false,
}: {
  task: Task;
  canEdit: boolean;
  onChange: (ids: string[]) => void;
  initialOpen?: boolean;
}) {
  const ws = useWorkspace();
  const { openTask } = useTaskDialog();
  const [adding, setAdding] = useState(initialOpen);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const blocking = ws.tasks.filter((t) => t.dependsOn.includes(task.id));
  if (!canEdit && task.dependsOn.length === 0 && blocking.length === 0) return null;

  const q = query.trim().toLowerCase();
  const rank = (t: Task) => (task.projectId && t.projectId === task.projectId ? 0 : t.subteamId === task.subteamId ? 1 : 2);
  const candidates = ws.tasks
    .filter((t) => t.id !== task.id && !task.dependsOn.includes(t.id) && !t.dependsOn.includes(task.id))
    .filter((t) => !q || t.title.toLowerCase().includes(q))
    .sort((a, b) => rank(a) - rank(b) || Number(a.status === "completed") - Number(b.status === "completed") || (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"))
    .slice(0, 8);
  const add = (id: string) => {
    onChange([...task.dependsOn, id]);
    setQuery("");
    setActive(0);
  };

  const row = (id: string, remove?: () => void, removeLabel?: string) => {
    const t = ws.lookup.task(id);
    return (
      <li key={id} className="group/dep flex h-8 items-center gap-2 rounded-md px-1.5 text-sm hover:bg-hover">
        <SubteamDot color={(t && ws.lookup.subteam(t.subteamId)?.color) || "slate"} />
        <button type="button" onClick={() => t && openTask(t.id)} className="min-w-0 flex-1 truncate text-left hover:underline" disabled={!t}>
          {t?.title ?? "Deleted task"}
        </button>
        {t && t.status !== "not_started" && (
          <span className={cn("shrink-0 text-xs", t.status === "completed" ? "text-accent-text" : t.status === "blocked" ? "text-danger" : "text-fg-3")}>
            {STATUS_LABELS[t.status]}
          </span>
        )}
        {t?.dueDate && <span className="tabular shrink-0 text-xs text-fg-3">{formatDate(t.dueDate)}</span>}
        {remove && (
          <button type="button" aria-label={removeLabel} onClick={remove} className="shrink-0 text-fg-3 hover:text-danger">
            <X className="size-3.5" />
          </button>
        )}
      </li>
    );
  };

  return (
    <section>
      <SectionTitle
        icon={<GitBranch />}
        action={
          canEdit &&
          !adding && (
            <Button size="sm" variant="ghost" aria-label="Add dependency" onClick={() => setAdding(true)}>
              <Plus />
              Add
            </Button>
          )
        }
      >
        Dependencies
      </SectionTitle>
      {task.dependsOn.length > 0 && (
        <>
          <h4 className="mb-0.5 text-xs text-fg-3">Depends on</h4>
          <ul className="mb-2 flex flex-col">
            {task.dependsOn.map((id) =>
              row(id, canEdit ? () => onChange(task.dependsOn.filter((x) => x !== id)) : undefined, `Stop depending on ${ws.lookup.task(id)?.title ?? "task"}`),
            )}
          </ul>
        </>
      )}
      {blocking.length > 0 && (
        <>
          <h4 className="mb-0.5 text-xs text-fg-3">Blocks</h4>
          <ul className="mb-2 flex flex-col">{blocking.map((t) => row(t.id))}</ul>
        </>
      )}
      {task.dependsOn.length === 0 && blocking.length === 0 && !adding && (
        <p className="text-sm text-fg-3">Nothing yet. Add a task that has to be finished before this one.</p>
      )}
      {adding && (
        <div className="rounded-lg border border-line p-2 shadow-pop">
          <Input
            autoFocus
            role="combobox"
            aria-expanded
            aria-controls="dep-options"
            aria-label="Find a task this depends on"
            placeholder="This task depends on..."
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") setActive((a) => Math.min(a + 1, candidates.length - 1));
              else if (e.key === "ArrowUp") setActive((a) => Math.max(a - 1, 0));
              else if (e.key === "Enter" && candidates[active]) add(candidates[active].id);
              else if (e.key === "Escape") setAdding(false);
              else return;
              e.preventDefault();
              e.stopPropagation();
            }}
          />
          <ul id="dep-options" role="listbox" aria-label="Tasks" className="mt-1 flex flex-col">
            {candidates.map((t, i) => (
              <li key={t.id} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(i)}
                  onClick={() => add(t.id)}
                  className={cn("flex h-8 w-full items-center gap-2 rounded-md px-1.5 text-left text-sm", i === active && "bg-hover")}
                >
                  <SubteamDot color={ws.lookup.subteam(t.subteamId)?.color ?? "slate"} />
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  {t.dueDate && <span className="tabular shrink-0 text-xs text-fg-3">{formatDate(t.dueDate)}</span>}
                </button>
              </li>
            ))}
            {candidates.length === 0 && <li className="px-1.5 py-1 text-sm text-fg-3">No matching tasks</li>}
          </ul>
          <div className="mt-1 flex justify-end">
            <Button size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Done
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}

function DeleteTask({ task, onDeleted }: { task: Task; onDeleted: () => void }) {
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [pending, startTransition] = useTransition();
  if (!confirm)
    return (
      <Button variant="ghost" size="sm" className="text-danger" onClick={() => setConfirm(true)}>
        <Trash2 />
        Delete task
      </Button>
    );
  return (
    <div className="flex items-center gap-2 text-sm">
      Delete this task and its comments?
      <div className="flex gap-2">
        <Button
          variant="danger"
          size="sm"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const r = await deleteTaskAction(task.id);
              if (!r.ok) return toast(r.error, "error");
              toast("Task deleted");
              onDeleted();
            })
          }
        >
          Delete
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setConfirm(false)}>
          Keep
        </Button>
      </div>
    </div>
  );
}
