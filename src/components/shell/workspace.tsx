"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Mention, Phase, Project, Role, Subteam, Task, UserProfile } from "@/lib/domain";
import { can, type Permission } from "@/lib/permissions";

export interface Workspace {
  me: Pick<UserProfile, "uid" | "displayName" | "email" | "photoURL" | "role"> & {
    admin: boolean;
    /** Whether the bot is set up, and whether this person has linked their Discord account. */
    discord: { enabled: boolean; linked: boolean };
  };
  subteams: Subteam[];
  projects: Project[];
  users: Pick<UserProfile, "uid" | "displayName" | "photoURL" | "role" | "disabled">[];
  tasks: Task[];
  /** Unread @mentions of the signed-in person. */
  mentions: Mention[];
  /** Season phases, earliest first. */
  phases: Phase[];
  today: string;
}

export type FullWorkspace = Workspace & { lookup: Lookup };
const Ctx = createContext<FullWorkspace | null>(null);

interface Lookup {
  subteam: (id: string | null) => Subteam | undefined;
  project: (id: string | null) => Project | undefined;
  user: (id: string | null) => Workspace["users"][number] | undefined;
  task: (id: string | null) => Task | undefined;
}

/** Shared, already-authorized reference data for client components (pickers, labels). */
export function WorkspaceProvider({ value, children }: { value: Workspace; children: ReactNode }) {
  const full = useMemo(() => {
    const s = new Map(value.subteams.map((x) => [x.id, x]));
    const p = new Map(value.projects.map((x) => [x.id, x]));
    const u = new Map(value.users.map((x) => [x.uid, x]));
    const t = new Map(value.tasks.map((x) => [x.id, x]));
    const lookup: Lookup = {
      subteam: (id) => (id ? s.get(id) : undefined),
      project: (id) => (id ? p.get(id) : undefined),
      user: (id) => (id ? u.get(id) : undefined),
      task: (id) => (id ? t.get(id) : undefined),
    };
    return { ...value, lookup };
  }, [value]);
  return <Ctx value={full}>{children}</Ctx>;
}

export function useWorkspace() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWorkspace must be used inside WorkspaceProvider");
  return v;
}

/** UI hint only. The server enforces the same rule on every action. */
export function useCan(permission: Permission): boolean {
  const { me } = useWorkspace();
  return can(me.role as Role, permission, me.admin);
}
