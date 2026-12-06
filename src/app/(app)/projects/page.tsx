import { FolderKanban } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { ProjectList } from "@/features/projects/project-list";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Projects" };

export default async function ProjectsPage() {
  await requireUser();
  return (
    <>
      <PageHeader title="Projects" icon={<FolderKanban />} />
      <ProjectList />
    </>
  );
}
