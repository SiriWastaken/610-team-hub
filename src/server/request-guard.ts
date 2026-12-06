import "server-only";

/**
 * Reject cross-site POSTs to auth endpoints. Browsers always send Origin on fetch POSTs.
 * The Origin may match either the forwarded host or the Host header: VS Code dev tunnels rewrite
 * Origin and Host to localhost and put the public tunnel host in x-forwarded-host. A cross-site page
 * cannot set either header, so accepting both keeps the check.
 */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = [request.headers.get("x-forwarded-host")?.split(",")[0].trim(), request.headers.get("host")];
  return hosts.some((h) => h && h === originHost);
}
