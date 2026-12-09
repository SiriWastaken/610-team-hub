import type { Metadata } from "next";
import { ProjectTasks } from "@/features/projects/project-tasks";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Project" };

export default async function ProjectPage({ params }: PageProps<"/projects/[projectId]">) {
  await requireUser();
  return <ProjectTasks projectId={(await params).projectId} />;
}
