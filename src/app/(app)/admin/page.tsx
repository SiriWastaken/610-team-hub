import { Shield } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { AuditPanel, InvitationsPanel, DiscordPanel, MembersPanel, PhasesPanel, SubteamsPanel } from "@/features/admin/admin-panels";
import { FeedbackPanel } from "@/features/feedback/feedback-panel";
import { can } from "@/lib/permissions";
import { getDiscordSettings, listAuditLog, listInvitations, listUsers } from "@/server/queries";
import { listFeedback } from "@/server/services/feedback";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage() {
  const { actor } = await requireUser();
  if (!can(actor.role, "user:manage", actor.admin)) notFound();
  const [users, invitations, audit, discord, feedback] = await Promise.all([listUsers(actor), listInvitations(actor), listAuditLog(actor), getDiscordSettings(actor), listFeedback(actor)]);
  return (
    <>
      <PageHeader title="Admin" icon={<Shield />} meta="Mentors and admins" />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-3 py-6 md:px-5">
        <SubteamsPanel />
        <PhasesPanel />
        <DiscordPanel settings={discord} />
        <MembersPanel users={users} />
        <InvitationsPanel invitations={invitations} />
        <FeedbackPanel items={feedback} />
        <AuditPanel entries={audit} />
      </div>
    </>
  );
}
