import type { PublicationOutcome } from "@/modules/publication-history";
import type { Db } from "@/server/db/database";
import type { Platform, PostStatus, PostView } from "@/shared/types";

export type Post = PostView;

const COLUMNS = "id, platform, title, body, status, scheduled_at AS scheduledAt, url, error";

/** Stores posts. Every change names the statuses it is allowed from, so races cannot undo one. */
export class PostManager {
  constructor(private readonly db: Db) {}

  create(input: { platform: Platform; title: string; body: string }): Post {
    return this.db
      .prepare(`INSERT INTO posts (platform, title, body) VALUES (@platform, @title, @body) RETURNING ${COLUMNS}`)
      .get(input) as Post;
  }

  get(id: number): Post | undefined {
    return this.db.prepare(`SELECT ${COLUMNS} FROM posts WHERE id = ?`).get(id) as Post | undefined;
  }

  list(limit = 100): Post[] {
    return this.db.prepare(`SELECT ${COLUMNS} FROM posts ORDER BY id DESC LIMIT ?`).all(limit) as Post[];
  }

  /** Returns false when the post is gone, or already on its way out. */
  update(id: number, changes: { title: string; body: string }): boolean {
    return (
      this.db
        .prepare(
          `UPDATE posts SET title = @title, body = @body
           WHERE id = @id AND status IN ('draft', 'scheduled', 'failed')`,
        )
        .run({ id, ...changes }).changes === 1
    );
  }

  /** Removes the post from this app only, never from the platform. */
  delete(id: number): boolean {
    return (
      this.db.prepare("DELETE FROM posts WHERE id = ? AND status NOT IN ('publishing', 'verifying')").run(id)
        .changes === 1
    );
  }

  /** Asks the worker to look for the post on the platform again. */
  requestVerification(id: number): boolean {
    return this.move(id, "needs_verification", "verifying");
  }

  /** The user looked and the post is not live, so it may be published again. */
  confirmNotPublished(id: number): boolean {
    return (
      this.db
        .prepare(
          `UPDATE posts SET status = 'draft', url = NULL, error = NULL, scheduled_at = NULL
           WHERE id = ? AND status = 'needs_verification'`,
        )
        .run(id).changes === 1
    );
  }

  nextToVerify(): Post | undefined {
    return this.db
      .prepare(`SELECT ${COLUMNS} FROM posts WHERE status = 'verifying' ORDER BY id LIMIT 1`)
      .get() as Post | undefined;
  }

  /** Remembers where the post will be, before the step that makes it public. */
  setUrl(id: number, url: string): void {
    this.db.prepare("UPDATE posts SET url = ? WHERE id = ?").run(url, id);
  }

  applyOutcome(id: number, outcome: PublicationOutcome): void {
    const [status, url, error]: [PostStatus, string | null, string | null] =
      outcome.kind === "published"
        ? ["published", outcome.evidence.url, null]
        : outcome.kind === "unverified"
          ? ["needs_verification", outcome.url, outcome.reason]
          : ["failed", null, outcome.reason];
    this.db.prepare("UPDATE posts SET status = ?, url = ?, error = ? WHERE id = ?").run(status, url, error, id);
  }

  /** After a crash nobody knows whether the post went out, so it must not be sent again. */
  recoverInterrupted(): number {
    return this.db
      .prepare(
        `UPDATE posts SET status = 'needs_verification', error = 'The worker stopped while publishing'
         WHERE status = 'publishing'`,
      )
      .run().changes;
  }

  private move(id: number, from: PostStatus, to: PostStatus): boolean {
    return (
      this.db.prepare("UPDATE posts SET status = ? WHERE id = ? AND status = ?").run(to, id, from).changes === 1
    );
  }
}
