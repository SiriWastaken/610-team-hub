import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { SubteamDot } from "@/components/ui/icons";
import { DiscordShareButton } from "@/features/discord/share-button";
import { NewTaskButton } from "@/features/tasks/new-task-button";
import { TaskBoard } from "@/features/tasks/task-board";
import { can } from "@/lib/permissions";
import { getSubteam } from "@/server/queries";
import { requireUser } from "@/server/session";

export async function generateMetadata({ params }: PageProps<"/subteams/[subteamId]">): Promise<Metadata> {
  const { actor } = await requireUser();
  const subteam = await getSubteam(actor, (await params).subteamId);
  return { title: subteam?.name ?? "Subteam" };
}

export default async function SubteamPage({ params }: PageProps<"/subteams/[subteamId]">) {
  const { actor } = await requireUser();
  const subteam = await getSubteam(actor, (await params).subteamId);
  if (!subteam) notFound();
  const canWrite = can(actor.role, "task:write", actor.admin);

  return (
    <>
      <PageHeader title={subteam.name} icon={<SubteamDot color={subteam.color} className="size-2.5" />} meta={subteam.description}>
        {canWrite && <DiscordShareButton subteamId={subteam.id} subteamName={subteam.name} />}
        {can(actor.role, "task:create", actor.admin) && <NewTaskButton defaults={{ subteamId: subteam.id }} />}
      </PageHeader>
      <TaskBoard subteamId={subteam.id} initialView={(await cookies()).get("task-view")?.value === "list" ? "list" : "board"} />
    </>
  );
}
