"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { CommandType, Platform, StatusView } from "@/shared/types";
import { SessionCard } from "./session-card";

const REFRESH_MS = 2_000;

async function fetchStatus(): Promise<StatusView> {
  const response = await fetch("/api/status", { cache: "no-store" });
  if (!response.ok) throw new Error(`Status request failed (${response.status})`);
  return response.json();
}

async function post(url: string, body: unknown = {}): Promise<void> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({ error: null }));
    throw new Error(error ?? `Request failed (${response.status})`);
  }
}

export function Dashboard() {
  const [status, setStatus] = useState<StatusView | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const refresh = useCallback(
    () =>
      fetchStatus().then(
        (next) => {
          setStatus(next);
          setUnreachable(false);
        },
        () => setUnreachable(true),
      ),
    [],
  );

  useEffect(() => {
    void refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  const act = async (url: string, body?: unknown) => {
    setActionError(null);
    try {
      await post(url, body);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
    }
    await refresh();
  };
  const run = (platform: Platform, type: CommandType) => act("/api/commands", { platform, type });

  if (!status) {
    return (
      <p className="text-sm text-muted-foreground">
        {unreachable ? "The app server is not answering." : "Loading…"}
      </p>
    );
  }

  return (
    <>
      {unreachable && <Notice>The app server is not answering. What you see may be out of date.</Notice>}
      {!status.workerOnline && (
        <Notice>
          The worker is not running, so browsers cannot be opened. Start it with{" "}
          <code className="font-mono">npm run worker</code>.
        </Notice>
      )}
      {actionError && <Notice>{actionError}</Notice>}
      {status.notifications.map((notification) => (
        <Notice key={notification.id}>
          <span className="flex-1">{notification.message}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => act(`/api/notifications/${notification.id}/dismiss`)}
          >
            Dismiss
          </Button>
        </Notice>
      ))}

      <div className="grid gap-4 md:grid-cols-2">
        {status.sessions.map((session) => (
          <SessionCard
            key={session.platform}
            session={session}
            disabled={!status.workerOnline || session.activeCommand !== null}
            onCommand={(type) => run(session.platform, type)}
          />
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Execution log</CardTitle>
        </CardHeader>
        <CardContent>
          {status.logs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nothing has run yet.</p>
          ) : (
            <ul className="flex flex-col gap-1.5 text-sm">
              {status.logs.map((log) => (
                <li key={log.id} className="flex gap-3">
                  <time className="shrink-0 text-muted-foreground tabular-nums">
                    {new Date(log.at).toLocaleString()}
                  </time>
                  <span className={log.level === "info" ? "" : "text-destructive"}>
                    {log.message}
                    {log.hasScreenshot && " (screenshot saved in data/screenshots)"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-1.5 gap-y-2 rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm"
    >
      {children}
    </div>
  );
}
