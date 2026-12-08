const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

function hostname(host: string | null): string | null {
  try {
    return host && new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

/**
 * This app has no accounts: being on this machine is the permission. That leaves other
 * websites open in the user's browser as the threat, so refuse requests that were not
 * addressed to localhost (DNS rebinding) or that another site sent (CSRF).
 */
export function rejectForeignRequest(request: Request): Response | null {
  const host = request.headers.get("host");
  const origin = request.headers.get("origin");
  const local = LOCAL_HOSTS.has(hostname(host) ?? "");
  const sameOrigin = origin === null || origin === `http://${host}`;
  const fetchSite = request.headers.get("sec-fetch-site");
  const sameSite = fetchSite === null || fetchSite === "same-origin" || fetchSite === "none";
  if (local && sameOrigin && sameSite) return null;
  return Response.json({ error: "Only requests from this app are accepted" }, { status: 403 });
}
