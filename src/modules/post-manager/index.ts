import type { Platform } from "@/shared/types";

// Contract only. Not implemented yet.

/**
 * `needs_verification`: something may have been published, but nobody has seen proof.
 * Such a post must never be retried automatically, because that could publish it twice.
 */
export type PostStatus =
  | "draft"
  | "scheduled"
  | "publishing"
  | "awaiting_user"
  | "needs_verification"
  | "published"
  | "failed";

export interface Post {
  id: number;
  platform: Platform;
  /** Null on platforms without titles. */
  title: string | null;
  body: string;
  status: PostStatus;
  scheduledAt: number | null;
}

export interface PostManager {
  create(input: Pick<Post, "platform" | "title" | "body">): Post;
  update(id: number, changes: Partial<Pick<Post, "title" | "body">>): Post;
  get(id: number): Post | undefined;
  list(): Post[];
}
