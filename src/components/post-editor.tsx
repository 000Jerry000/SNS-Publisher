"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Send } from "@/lib/api";
import type { PostView } from "@/shared/types";

/** Writes a new post, or edits `post`. Mount it with a new key to switch posts. */
export function PostEditor({
  post,
  send,
  onDone,
}: {
  post: PostView | null;
  send: Send;
  onDone: () => void;
}) {
  const [title, setTitle] = useState(post?.title ?? "");
  const [body, setBody] = useState(post?.body ?? "");

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const saved = post
      ? await send("PUT", `/api/posts/${post.id}`, { title, body })
      : await send("POST", "/api/posts", { title, body });
    if (!saved) return;
    setTitle("");
    setBody("");
    onDone();
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{post ? "Edit article" : "New NOTE article"}</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="flex flex-col gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="post-title">Title</Label>
            <Input id="post-title" required value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="post-body">Text</Label>
            <Textarea
              id="post-body"
              required
              className="min-h-40"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <p className="text-sm text-muted-foreground">Plain text. Each line becomes a paragraph.</p>
          </div>
          <div className="flex gap-2">
            <Button type="submit">{post ? "Save changes" : "Save draft"}</Button>
            {post && (
              <Button type="button" variant="ghost" onClick={onDone}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
