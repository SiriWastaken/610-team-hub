import { Wrench } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { IssuesView } from "@/features/issues/issues-view";
import { listResources } from "@/server/queries";
import { listIssues } from "@/server/services/issues";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Issues" };

export default async function IssuesPage() {
  const { actor } = await requireUser();
  const [issues, resources] = await Promise.all([listIssues(actor), listResources(actor)]);
  const robots = resources.filter((r) => r.kind === "robot").map(({ id, name, archived }) => ({ id, name, archived }));
  return (
    <>
      <PageHeader title="Issues" icon={<Wrench />} meta="Robot issue log" />
      <IssuesView issues={issues} robots={robots} />
    </>
  );
}
