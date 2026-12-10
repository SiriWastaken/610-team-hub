"use client";

import { Pencil, Plus, Trash2 } from "lucide-react";
import { useState, useTransition, type FormEvent } from "react";
import {
  changeRoleAction,
  createSubteamAction,
  deleteSubteamAction,
  deleteUserAction,
  inviteAction,
  saveDiscordSettingsAction,
  savePhasesAction,
  renameUserAction,
  revokeInviteAction,
  setUserDisabledAction,
  updateSubteamAction,
} from "@/app/actions";
import { useCan, useWorkspace } from "@/components/shell/workspace";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Dialog } from "@/components/ui/dialog";
import { DatePicker } from "@/components/ui/date-picker";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Avatar, SubteamDot } from "@/components/ui/icons";
import { SectionHeading } from "@/components/ui/misc";
import { useToast } from "@/components/ui/toast";
import { formatDate, formatTimestamp } from "@/lib/dates";
import { groupAudit, type AuditGroup } from "@/lib/audit-groups";
import {
  ROLE_LABELS,
  ROLES,
  SUBTEAM_COLORS,
  type ActionResult,
  type AuditLogEntry,
  type DiscordSettings,
  type Invitation,
  type Phase,
  type Role,
  type Subteam,
  type SubteamColor,
  type UserProfile,
} from "@/lib/domain";

function useRun() {
  const toast = useToast();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult<unknown>>, done: string, after?: () => void) =>
    start(async () => {
      const r = await fn();
      if (!r.ok) return toast(r.error, "error");
      toast(done);
      after?.();
    });
  return { pending, run };
}

export function MembersPanel({ users }: { users: UserProfile[] }) {
  const { me } = useWorkspace();
  const { pending, run } = useRun();
  const canManage = useCan("user:manage");
  // ADMIN_EMAILS admins who are not mentors cannot manage mentors (the server enforces this too).
  const adminOnly = me.admin && me.role !== "mentor";
  const [renaming, setRenaming] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<UserProfile | null>(null);
  return (
    <section id="members">
      <SectionHeading>Members</SectionHeading>
      <ul className="border-y border-line md:rounded-md md:border-x">
        {users.map((u) => (
          <li key={u.uid} className={cn("flex flex-wrap items-center gap-3 border-b border-line px-3 py-2 last:border-b-0", u.disabled && "opacity-60")}>
            <Avatar name={u.displayName} photoURL={u.photoURL} size={24} />
            <div className="min-w-0 flex-1 basis-40">
              {renaming === u.uid ? (
                <form
                  className="flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const name = String(new FormData(e.currentTarget).get("name") ?? "");
                    run(() => renameUserAction(u.uid, name), `Renamed to ${name.trim()}`, () => setRenaming(null));
                  }}
                >
                  <Input
                    autoFocus
                    name="name"
                    aria-label={`New name for ${u.displayName}`}
                    defaultValue={u.displayName}
                    maxLength={80}
                    className="h-7 text-sm"
                    onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), setRenaming(null))}
                  />
                  <Button size="sm" variant="primary" type="submit" disabled={pending}>
                    Save
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setRenaming(null)}>
                    Cancel
                  </Button>
                </form>
              ) : (
                <p className="flex items-center gap-1 truncate text-sm font-medium">
                  {u.displayName}
                  {u.uid === me.uid && <span className="font-normal text-fg-3">(you)</span>}
                  {!(adminOnly && u.role === "mentor") && (
                  <button
                    type="button"
                    aria-label={`Rename ${u.displayName}`}
                    onClick={() => setRenaming(u.uid)}
                    className="grid size-6 place-items-center rounded text-fg-3 hover:bg-hover hover:text-fg"
                  >
                    <Pencil className="size-3.5" />
                  </button>
                  )}
                </p>
              )}
              <p className="truncate text-xs text-fg-3">
                {u.email}
                {u.lastLoginAt ? `, last signed in ${formatTimestamp(u.lastLoginAt)}` : ""}
              </p>
            </div>
            {u.uid === me.uid || !canManage || (adminOnly && u.role === "mentor") ? (
              <span className="text-sm text-fg-2">{ROLE_LABELS[u.role]}</span>
            ) : (
              <>
                <Select
                  aria-label={`Role for ${u.displayName}`}
                  value={u.role}
                  disabled={pending || u.disabled}
                  onChange={(e) => run(() => changeRoleAction(u.uid, e.target.value), `${u.displayName} is now ${ROLE_LABELS[e.target.value as Role]}`)}
                  className="h-7 w-32 text-sm"
                >
                  {ROLES.filter((r) => !adminOnly || r !== "mentor").map((r) => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </Select>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => run(() => setUserDisabledAction(u.uid, !u.disabled), u.disabled ? "Access restored" : "Access removed")}
                >
                  {u.disabled ? "Restore" : "Remove access"}
                </Button>
              </>
            )}
            {u.uid !== me.uid && u.role === "member" && canManage && (
              <Button size="sm" variant="ghost" className="text-danger" aria-label={`Delete ${u.displayName}`} onClick={() => setDeleting(u)}>
                <Trash2 />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {deleting && <DeleteUserDialog user={deleting} onClose={() => setDeleting(null)} />}
    </section>
  );
}

export function InvitationsPanel({ invitations }: { invitations: Invitation[] }) {
  const { pending, run } = useRun();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const pendingInvites = invitations.filter((i) => !i.acceptedAt);

  function submit(e: FormEvent) {
    e.preventDefault();
    run(() => inviteAction({ email, role }), `Invited ${email}`, () => setEmail(""));
  }

  return (
    <section id="invitations">
      <SectionHeading>Invitations</SectionHeading>
      <p className="mb-3 text-sm text-fg-2">
        Invite a Google account by email. The person signs in with Google and receives the role you choose.
      </p>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <Field label="Email" htmlFor="inv-email" className="min-w-56 flex-1">
          <Input id="inv-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="student@example.com" />
        </Field>
        <Field label="Role" htmlFor="inv-role">
          <Select id="inv-role" value={role} onChange={(e) => setRole(e.target.value as Role)} className="w-32">
            <option value="member">Member</option>
            <option value="executive">Executive</option>
            <option value="mentor">Mentor</option>
          </Select>
        </Field>
        <Button type="submit" variant="primary" disabled={pending || !email}>
          <Plus />
          Invite
        </Button>
      </form>
      {pendingInvites.length > 0 && (
        <ul className="mt-4 border-y border-line md:rounded-md md:border-x">
          {pendingInvites.map((i) => (
            <li key={i.email} className="flex h-10 items-center gap-3 border-b border-line px-3 text-sm last:border-b-0">
              <span className="truncate">{i.email}</span>
              <span className="text-xs text-fg-3">{ROLE_LABELS[i.role]}, waiting for first sign-in</span>
              <Button size="sm" variant="ghost" className="ml-auto" disabled={pending} onClick={() => run(() => revokeInviteAction(i.email), "Invitation revoked")}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function SubteamsPanel() {
  const { subteams, tasks } = useWorkspace();
  const [editing, setEditing] = useState<Subteam | "new" | null>(null);
  const [deleting, setDeleting] = useState<Subteam | null>(null);
  return (
    <section id="subteams">
      <SectionHeading
        action={
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus />
            New subteam
          </Button>
        }
      >
        Subteams
      </SectionHeading>
      {subteams.length === 0 ? (
        <p className="py-2 text-sm text-fg-2">No subteams yet. Each subteam gets its own task board and calendar color.</p>
      ) : (
        <ul className="border-y border-line md:rounded-md md:border-x">
          {subteams.map((s) => (
            <li key={s.id} className="flex h-11 items-center gap-3 border-b border-line px-3 text-sm last:border-b-0">
              <SubteamDot color={s.color} className="size-2.5" />
              <span className="font-medium">{s.name}</span>
              <span className="hidden truncate text-xs text-fg-3 sm:inline">
                {tasks.filter((t) => t.subteamId === s.id).length} tasks
                {s.discordChannelId ? ", Discord channel set" : ""}
              </span>
              <span className="ml-auto flex gap-0.5">
                <Button size="icon" variant="ghost" aria-label={`Edit ${s.name}`} onClick={() => setEditing(s)}>
                  <Pencil />
                </Button>
                <Button size="icon" variant="ghost" aria-label={`Delete ${s.name}`} onClick={() => setDeleting(s)}>
                  <Trash2 />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing && <SubteamDialog subteam={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      {deleting && <DeleteSubteamDialog subteam={deleting} onClose={() => setDeleting(null)} />}
    </section>
  );
}

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The exec role and chat, and the bot's scheduled nudge about the next exec meeting. */
export function DiscordPanel({ settings }: { settings: DiscordSettings }) {
  const { pending, run } = useRun();
  const [d, setD] = useState(settings);
  const setReminder = (patch: Partial<DiscordSettings["reminder"]>) => setD({ ...d, reminder: { ...d.reminder, ...patch } });
  const r = d.reminder;
  return (
    <section id="discord">
      <SectionHeading>Discord</SectionHeading>
      <form
        className="flex flex-col gap-3 py-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => saveDiscordSettingsAction(d), "Discord settings saved");
        }}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Exec role ID" htmlFor="d-role" hint="The role the bot pings for exec reminders. Each subteam's role goes on the subteam.">
            <Input id="d-role" inputMode="numeric" value={d.execRoleId ?? ""} onChange={(e) => setD({ ...d, execRoleId: e.target.value })} />
          </Field>
          <Field label="Exec channel ID" htmlFor="d-channel" hint="Where the reminder is posted.">
            <Input id="d-channel" inputMode="numeric" value={d.execChannelId ?? ""} onChange={(e) => setD({ ...d, execChannelId: e.target.value })} />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={r.enabled} onChange={(e) => setReminder({ enabled: e.target.checked })} />
          Remind execs about the next exec meeting
        </label>
        {r.enabled && (
          <>
            <fieldset>
              <legend className="mb-1.5 text-xs font-medium text-fg-2">Days</legend>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAY_NAMES.map((name, day) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={r.days.includes(day)}
                    onClick={() => setReminder({ days: r.days.includes(day) ? r.days.filter((x) => x !== day) : [...r.days, day].sort() })}
                    className={cn(
                      "h-7 rounded-md border px-2.5 text-sm",
                      r.days.includes(day) ? "border-accent bg-accent-soft text-accent-text" : "border-line-strong text-fg-2 hover:bg-hover",
                    )}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </fieldset>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Time" htmlFor="d-time" hint="Toronto time. It posts the first time the scheduled job runs after this, so it cannot be earlier than the job.">
                <Input id="d-time" type="time" value={r.time} onChange={(e) => setReminder({ time: e.target.value })} />
              </Field>
              <Field label="Meeting title contains" htmlFor="d-keyword" hint="The next calendar meeting with this in its title is the exec meeting. Leave empty for any meeting.">
                <Input id="d-keyword" value={r.keyword} onChange={(e) => setReminder({ keyword: e.target.value })} />
              </Field>
            </div>
            <Field label="Message" htmlFor="d-message" hint="Posted under the meeting's date and time.">
              <Textarea id="d-message" rows={2} value={r.message} onChange={(e) => setReminder({ message: e.target.value })} />
            </Field>
            <Field label="Agenda link" htmlFor="d-agenda">
              <Input id="d-agenda" type="url" placeholder="https://docs.google.com/..." value={r.agendaUrl} onChange={(e) => setReminder({ agendaUrl: e.target.value })} />
            </Field>
          </>
        )}
        <Button type="submit" variant="primary" className="self-start" disabled={pending}>
          Save
        </Button>
      </form>
    </section>
  );
}

/** Named stretches of the season. They show as colored bands on the timeline, which can also group by them. */
export function PhasesPanel({ id = "phases" }: { id?: string } = {}) {
  const { phases } = useWorkspace();
  const { pending, run } = useRun();
  const [editing, setEditing] = useState<Phase | "new" | null>(null);
  const save = (next: Phase[], done: string, after?: () => void) => run(() => savePhasesAction(next), done, after);
  return (
    <section id={id}>
      <SectionHeading
        action={
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus />
            New phase
          </Button>
        }
      >
        Season phases
      </SectionHeading>
      {phases.length === 0 ? (
        <p className="py-2 text-sm text-fg-2">No phases yet. Add build season, prototyping and so on to see them on the timeline.</p>
      ) : (
        <ul className="border-y border-line md:rounded-md md:border-x">
          {phases.map((p) => (
            <li key={p.id} className="flex h-11 items-center gap-3 border-b border-line px-3 text-sm last:border-b-0">
              <SubteamDot color={p.color} className="size-2.5" />
              <span className="font-medium">{p.name}</span>
              <span className="tabular truncate text-xs text-fg-3">
                {formatDate(p.startDate)} to {formatDate(p.endDate)}, {p.endDate.slice(0, 4)}
              </span>
              <span className="ml-auto flex gap-0.5">
                <Button size="icon" variant="ghost" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)}>
                  <Pencil />
                </Button>
                <Button size="icon" variant="ghost" aria-label={`Delete ${p.name}`} disabled={pending} onClick={() => save(phases.filter((x) => x.id !== p.id), `Deleted ${p.name}`)}>
                  <Trash2 />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {editing && (
        <PhaseDialog
          phase={editing === "new" ? null : editing}
          pending={pending}
          onClose={() => setEditing(null)}
          onSave={(p) => save(editing === "new" ? [...phases, p] : phases.map((x) => (x.id === p.id ? p : x)), "Phases saved", () => setEditing(null))}
        />
      )}
    </section>
  );
}

function PhaseDialog({ phase, pending, onClose, onSave }: { phase: Phase | null; pending: boolean; onClose: () => void; onSave: (p: Phase) => void }) {
  const { today } = useWorkspace();
  const [d, setD] = useState<Phase>(phase ?? { id: "", name: "", startDate: today, endDate: today, color: "blue" });
  return (
    <Dialog
      open
      onClose={onClose}
      title={phase ? `Edit ${phase.name}` : "New phase"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="phase-form" disabled={pending || !d.name.trim()}>
            {phase ? "Save" : "Add phase"}
          </Button>
        </>
      }
    >
      <form
        id="phase-form"
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ ...d, name: d.name.trim() });
        }}
        className="flex flex-col gap-3"
      >
        <Field label="Name" htmlFor="p-name">
          <Input id="p-name" autoFocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Build season" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Starts" htmlFor="p-start">
            <DatePicker id="p-start" label="Starts" clearable={false} value={d.startDate} onChange={(v) => v && setD({ ...d, startDate: v, endDate: v > d.endDate ? v : d.endDate })} />
          </Field>
          <Field label="Ends" htmlFor="p-end">
            <DatePicker id="p-end" label="Ends" clearable={false} value={d.endDate} min={d.startDate} onChange={(v) => v && setD({ ...d, endDate: v })} />
          </Field>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-fg-2">Color</legend>
          <div className="flex gap-1.5">
            {SUBTEAM_COLORS.map((c) => (
              <label key={c} className="cursor-pointer">
                <input type="radio" name="phase-color" value={c} checked={d.color === c} onChange={() => setD({ ...d, color: c })} className="peer sr-only" />
                <span
                  className="block size-6 rounded-md ring-offset-2 ring-offset-surface peer-checked:ring-2 peer-checked:ring-fg peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
                  style={{ background: `var(--sub-${c})` }}
                  title={c}
                />
                <span className="sr-only">{c}</span>
              </label>
            ))}
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}

function SubteamDialog({ subteam, onClose }: { subteam: Subteam | null; onClose: () => void }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [d, setD] = useState({
    name: subteam?.name ?? "",
    description: subteam?.description ?? "",
    color: subteam?.color ?? ("green" as SubteamColor),
    discordChannelId: subteam?.discordChannelId ?? "",
    discordRoleId: subteam?.discordRoleId ?? "",
  });
  function submit(e: FormEvent) {
    e.preventDefault();
    start(async () => {
      const r = subteam ? await updateSubteamAction(subteam.id, d) : await createSubteamAction(d);
      if (!r.ok) {
        setErrors(r.fieldErrors ?? {});
        return toast(r.error, "error");
      }
      toast(subteam ? "Subteam saved" : `Created ${d.name}`);
      onClose();
    });
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={subteam ? `Edit ${subteam.name}` : "New subteam"}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="subteam-form" disabled={pending}>
            {subteam ? "Save" : "Create subteam"}
          </Button>
        </>
      }
    >
      <form id="subteam-form" onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <Field label="Name" htmlFor="s-name" error={errors.name}>
          <Input id="s-name" autoFocus value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Mechanical" />
        </Field>
        <fieldset>
          <legend className="mb-1.5 text-xs font-medium text-fg-2">Color</legend>
          <div className="flex gap-1.5">
            {SUBTEAM_COLORS.map((c) => (
              <label key={c} className="cursor-pointer">
                <input type="radio" name="color" value={c} checked={d.color === c} onChange={() => setD({ ...d, color: c })} className="peer sr-only" />
                <span
                  className="block size-6 rounded-md ring-offset-2 ring-offset-surface peer-checked:ring-2 peer-checked:ring-fg peer-focus-visible:ring-2 peer-focus-visible:ring-accent"
                  style={{ background: `var(--sub-${c})` }}
                  title={c}
                />
                <span className="sr-only">{c}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Description" htmlFor="s-desc">
          <Textarea id="s-desc" rows={2} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
        </Field>
        <Field
          label="Discord channel ID"
          htmlFor="s-discord"
          error={errors.discordChannelId}
          hint="Optional. In Discord, enable Developer Mode, right-click the channel, and choose Copy Channel ID."
        >
          <Input id="s-discord" inputMode="numeric" value={d.discordChannelId} onChange={(e) => setD({ ...d, discordChannelId: e.target.value })} />
        </Field>
        <Field label="Discord role ID" htmlFor="s-role" error={errors.discordRoleId} hint="Optional. The bot pings this role in the daily due-soon post. Right-click the role in Server Settings, Copy Role ID.">
          <Input id="s-role" inputMode="numeric" value={d.discordRoleId} onChange={(e) => setD({ ...d, discordRoleId: e.target.value })} />
        </Field>
      </form>
    </Dialog>
  );
}

function DeleteUserDialog({ user, onClose }: { user: UserProfile; onClose: () => void }) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [typed, setTyped] = useState("");
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Delete ${user.displayName}`}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={pending || typed !== user.displayName}
            onClick={() =>
              start(async () => {
                const r = await deleteUserAction(user.uid, typed);
                if (!r.ok) return toast(r.error, "error");
                toast(`Deleted ${user.displayName}`);
                onClose();
              })
            }
          >
            Delete account
          </Button>
        </>
      }
    >
      <p className="text-sm text-fg-2">
        This permanently deletes {user.displayName}&apos;s account ({user.email}) and takes them off every task. Tasks, comments and journal
        entries they wrote are kept. This cannot be undone.
      </p>
      {user.email.endsWith("@crescentschool.org") && (
        <p className="mt-2 text-sm text-fg-2">
          School accounts can sign in again and rejoin as a new member. To keep someone out, use Remove access instead.
        </p>
      )}
      <Field label={`Type "${user.displayName}" to confirm`} htmlFor="confirm-user" className="mt-4">
        <Input id="confirm-user" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </Field>
    </Dialog>
  );
}

function DeleteSubteamDialog({ subteam, onClose }: { subteam: Subteam; onClose: () => void }) {
  const { tasks } = useWorkspace();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [typed, setTyped] = useState("");
  const count = tasks.filter((t) => t.subteamId === subteam.id).length;
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Delete ${subteam.name}`}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={pending || typed !== subteam.name}
            onClick={() =>
              start(async () => {
                const r = await deleteSubteamAction(subteam.id, typed);
                if (!r.ok) return toast(r.error, "error");
                toast(`Deleted ${subteam.name}`);
                onClose();
              })
            }
          >
            Delete subteam
          </Button>
        </>
      }
    >
      <p className="text-sm text-fg-2">
        This permanently deletes the {subteam.name} board and its <strong className="text-fg">{count} tasks</strong>. Projects and events linked to it are kept
        and become whole-team items. This cannot be undone.
      </p>
      <Field label={`Type "${subteam.name}" to confirm`} htmlFor="confirm-name" className="mt-4">
        <Input id="confirm-name" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
      </Field>
    </Dialog>
  );
}

export function AuditPanel({ entries }: { entries: AuditLogEntry[] }) {
  const groups = groupAudit(entries);
  return (
    <section id="audit">
      <SectionHeading>Audit log</SectionHeading>
      {groups.length === 0 ? (
        <p className="py-2 text-sm text-fg-2">Administrative actions such as role changes, deletions, and invitations are recorded here.</p>
      ) : (
        <ul className="text-sm">
          {groups.map((g) => (
            <li key={g.key} className="border-b border-line py-1 last:border-b-0">
              {g.entries.length === 1 ? (
                <div className="flex gap-3">
                  <AuditRow g={g} />
                </div>
              ) : (
                <details className="group">
                  <summary className="flex cursor-pointer list-none gap-3">
                    <AuditRow g={g} />
                  </summary>
                  <ul className="mb-1 ml-[6.5rem] text-xs text-fg-3">
                    {g.entries.map((e) => (
                      <li key={e.id} className="truncate">
                        <span className="tabular">{formatTimestamp(e.createdAt)}</span> · {e.summary}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function AuditRow({ g }: { g: AuditGroup }) {
  return (
    <>
      <span className="tabular w-28 shrink-0 text-xs text-fg-3">{formatTimestamp(g.entries[0].createdAt)}</span>
      <span className="min-w-0 truncate">
        <span className="font-medium">{g.actorName}</span> <span className="text-fg-2">{g.summary}</span>
      </span>
    </>
  );
}
