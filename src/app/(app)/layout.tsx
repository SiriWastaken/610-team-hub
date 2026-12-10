import { CommandPalette } from "@/components/shell/command-palette";
import { NavStateProvider } from "@/components/shell/nav-state";
import { Sidebar } from "@/components/shell/sidebar";
import { LiveUpdates } from "@/components/shell/live-updates";
import { WorkspaceProvider } from "@/components/shell/workspace";
import { MentionTones } from "@/features/mentions/tones";
import { FeedbackFooter } from "@/features/feedback/feedback-footer";
import { TaskDialogProvider } from "@/features/tasks/task-dialog";
import { todayIn } from "@/lib/dates";
import { getPhases, listAllTasks, listMentions, listProjects, listSubteams, listUsers } from "@/server/queries";
import { requireUser } from "@/server/session";

export default async function AppLayout({ children }: LayoutProps<"/">) {
  const { profile, actor } = await requireUser();
  const [subteams, projects, users, tasks, mentions, phases] = await Promise.all([
    listSubteams(actor),
    listProjects(actor),
    listUsers(actor),
    listAllTasks(actor),
    listMentions(actor),
    getPhases(actor),
  ]);
  const openCounts: Record<string, number> = {};
  for (const t of tasks) if (t.status !== "completed") openCounts[t.subteamId] = (openCounts[t.subteamId] ?? 0) + 1;

  return (
    <WorkspaceProvider
      value={{
        me: { uid: profile.uid, displayName: profile.displayName, email: profile.email, photoURL: profile.photoURL, role: profile.role, admin: actor.admin ?? false, discord: { enabled: Boolean(process.env.DISCORD_BOT_TOKEN && process.env.DISCORD_PUBLIC_KEY), linked: profile.discordId !== null } },
        subteams,
        projects,
        // Only what pickers and labels need; emails stay on the server except on the Admin page.
        users: users.map(({ uid, displayName, photoURL, role, disabled }) => ({ uid, displayName, photoURL, role, disabled })),
        tasks,
        mentions,
        phases,
        today: todayIn(),
      }}
    >
      <NavStateProvider>
        <TaskDialogProvider>
        <div className="flex min-h-dvh">
          <Sidebar openCounts={openCounts} />
          <main className="flex min-w-0 flex-1 flex-col">
            {children}
            <FeedbackFooter />
          </main>
        </div>
        <CommandPalette />
        <LiveUpdates />
        <MentionTones />
        </TaskDialogProvider>
      </NavStateProvider>
    </WorkspaceProvider>
  );
}
