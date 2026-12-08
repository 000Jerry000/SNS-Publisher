"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Send } from "@/lib/api";
import type { PostStatus, PostView } from "@/shared/types";

const STATUS: Record<
  PostStatus,
  { text: string; variant: "default" | "secondary" | "destructive" | "outline" }
> = {
  draft: { text: "Draft", variant: "outline" },
  scheduled: { text: "Scheduled", variant: "secondary" },
  publishing: { text: "Publishing…", variant: "secondary" },
  verifying: { text: "Checking…", variant: "secondary" },
  needs_verification: { text: "Not confirmed", variant: "destructive" },
  published: { text: "Published", variant: "default" },
  failed: { text: "Failed", variant: "destructive" },
};

export function PostList({
  posts,
  send,
  onEdit,
}: {
  posts: PostView[];
  send: Send;
  onEdit: (id: number) => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Articles</CardTitle>
      </CardHeader>
      <CardContent>
        {posts.length === 0 ? (
          <p className="text-sm text-muted-foreground">No articles yet.</p>
        ) : (
          <ul className="flex flex-col divide-y">
            {posts.map((post) => (
              <PostItem key={post.id} post={post} send={send} onEdit={() => onEdit(post.id)} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function PostItem({ post, send, onEdit }: { post: PostView; send: Send; onEdit: () => void }) {
  const [time, setTime] = useState("");
  const status = STATUS[post.status];
  const act = (action: string, extra = {}) =>
    send("POST", `/api/posts/${post.id}/actions`, { action, ...extra });
  const editable = ["draft", "scheduled", "failed"].includes(post.status);
  const busy = post.status === "publishing" || post.status === "verifying";

  return (
    <li className="flex flex-col gap-2 py-3 text-sm first:pt-0 last:pb-0">
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate font-medium">{post.title}</span>
        <Badge variant={status.variant}>{status.text}</Badge>
      </div>
      {post.status === "scheduled" && post.scheduledAt && (
        <p className="text-muted-foreground">Goes out {new Date(post.scheduledAt).toLocaleString()}</p>
      )}
      {post.error && <p className="text-destructive">{post.error}</p>}
      {post.status === "needs_verification" && (
        <p>This article may already be public. Look on NOTE before you publish it again.</p>
      )}
      {post.url && (
        <a className="truncate underline" href={post.url} target="_blank" rel="noreferrer">
          {post.url}
        </a>
      )}
      {!busy && (
        <div className="flex flex-wrap items-center gap-2">
          {editable && (
            <>
              <Button size="sm" onClick={() => act("publish")}>
                Publish now
              </Button>
              <Input
                type="datetime-local"
                aria-label={`Publishing time for ${post.title}`}
                className="h-7 w-auto"
                value={time}
                onChange={(e) => setTime(e.target.value)}
              />
              <Button
                size="sm"
                variant="outline"
                disabled={time === ""}
                onClick={() => act("schedule", { at: new Date(time).getTime() })}
              >
                Schedule
              </Button>
              <Button size="sm" variant="outline" onClick={onEdit}>
                Edit
              </Button>
            </>
          )}
          {post.status === "scheduled" && (
            <Button size="sm" variant="outline" onClick={() => act("cancel")}>
              Cancel schedule
            </Button>
          )}
          {post.status === "needs_verification" && (
            <>
              <Button size="sm" onClick={() => act("verify")}>
                Check again
              </Button>
              <Button size="sm" variant="outline" onClick={() => act("not-published")}>
                It is not public
              </Button>
            </>
          )}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              if (window.confirm(`Delete "${post.title}" from this app? Nothing changes on NOTE.`)) {
                void send("DELETE", `/api/posts/${post.id}`);
              }
            }}
          >
            Delete
          </Button>
        </div>
      )}
    </li>
  );
}
