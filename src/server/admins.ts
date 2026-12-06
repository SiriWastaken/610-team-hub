import "server-only";

/** ADMIN_EMAILS: comma-separated Google emails with admin extras (see ADMIN_EXTRAS in permissions.ts). */
export function isAdminEmail(email: string | undefined | null): boolean {
  if (!email) return false;
  const list = (process.env.ADMIN_EMAILS ?? "").split(",").map((e) => e.trim().toLowerCase());
  return list.includes(email.toLowerCase());
}
