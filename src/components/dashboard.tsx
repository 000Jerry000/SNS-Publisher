"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fetchStatus, request, type Send } from "@/lib/api";
import type { CommandType, Platform, StatusView } from "@/shared/types";
import { PostEditor } from "./post-editor";
import { PostList } from "./post-list";
import { SessionCard } from "./session-card";

const REFRESH_MS = 2_000;

export function Dashboard() {
  const [status, setStatus] = useState<StatusView | null>(null);
  const [unreachable, setUnreachable] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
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

  const send: Send = async (method, url, body) => {
    setActionError(null);
    try {
      await request(method, url, body);
      return true;
    } catch (error) {
      setActionError(error instanceof Error ? error.message : String(error));
      return false;
    } finally {
      await refresh();
    }
  };
  const run = (platform: Platform, type: CommandType) =>
    send("POST", "/api/commands", { platform, type });

  if (!status) {
    return (
      <p className="text-sm text-muted-foreground">
        {unreachable ? "The app server is not answering." : "Loading…"}
      </p>
    );
  }

  const editing = status.posts.find((post) => post.id === editingId) ?? null;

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
            onClick={() => send("POST", `/api/notifications/${notification.id}/dismiss`)}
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
            send={send}
          />
        ))}
      </div>

      <PostEditor
        key={editing?.id ?? "new"}
        post={editing}
        send={send}
        onDone={() => setEditingId(null)}
      />
      <PostList posts={status.posts} send={send} onEdit={setEditingId} />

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
