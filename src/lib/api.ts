import type { StatusView } from "@/shared/types";

/** Sends a change to the server and refreshes the page. Resolves to whether it worked. */
export type Send = (method: "POST" | "PUT" | "DELETE", url: string, body?: unknown) => Promise<boolean>;

export async function fetchStatus(): Promise<StatusView> {
  const response = await fetch("/api/status", { cache: "no-store" });
  if (!response.ok) throw new Error(`Status request failed (${response.status})`);
  return response.json();
}

export async function request(method: string, url: string, body: unknown = {}): Promise<void> {
  const response = await fetch(url, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({ error: null }));
    throw new Error(error ?? `Request failed (${response.status})`);
  }
}
