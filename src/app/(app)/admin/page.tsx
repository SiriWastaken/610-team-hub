import { Shield } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { AuditPanel, InvitationsPanel, MembersPanel, SubteamsPanel } from "@/features/admin/admin-panels";
import { can } from "@/lib/permissions";
import { listAuditLog, listInvitations, listUsers } from "@/server/queries";
import { requireUser } from "@/server/session";

export const metadata: Metadata = { title: "Admin" };

export default async function AdminPage() {
  const { actor } = await requireUser();
  // Mentors see everything; ADMIN_EMAILS accounts see people and invitations only.
  if (!can(actor.role, "invitation:manage", actor.admin)) notFound();
  const mentor = can(actor.role, "user:manage");
  const [users, invitations, audit] = await Promise.all([listUsers(actor), listInvitations(actor), mentor ? listAuditLog(actor) : []]);
  return (
    <>
      <PageHeader title="Admin" icon={<Shield />} meta={mentor ? "Mentors only" : "Admin access"} />
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-3 py-6 md:px-5">
        {mentor && <SubteamsPanel />}
        <MembersPanel users={users} />
        <InvitationsPanel invitations={invitations} />
        {mentor && <AuditPanel entries={audit} />}
      </div>
    </>
  );
}
