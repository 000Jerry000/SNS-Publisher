import type { Db } from "@/server/db/database";

/** A post this late, because the worker was off, waits for the user instead of going out. */
export const MAX_DELAY_MS = 3_600_000;

/** Decides when a post goes out. */
export class Scheduler {
  constructor(private readonly db: Db) {}

  /** Use the current time to publish as soon as the worker is free. */
  schedule(postId: number, at: number): boolean {
    return (
      this.db
        .prepare(
          `UPDATE posts SET status = 'scheduled', scheduled_at = ?, error = NULL
           WHERE id = ? AND status IN ('draft', 'scheduled', 'failed')`,
        )
        .run(at, postId).changes === 1
    );
  }

  cancel(postId: number): boolean {
    return (
      this.db
        .prepare("UPDATE posts SET status = 'draft', scheduled_at = NULL WHERE id = ? AND status = 'scheduled'")
        .run(postId).changes === 1
    );
  }

  /** Takes the next due post and marks it as publishing, so it can only be taken once. */
  claimDue(now = Date.now()): number | undefined {
    this.db
      .prepare(
        `UPDATE posts SET status = 'failed', error = 'The app was not running at the scheduled time'
         WHERE status = 'scheduled' AND scheduled_at < ?`,
      )
      .run(now - MAX_DELAY_MS);
    return this.db
      .prepare(
        `UPDATE posts SET status = 'publishing'
         WHERE id = (SELECT id FROM posts WHERE status = 'scheduled' AND scheduled_at <= ?
                     ORDER BY scheduled_at, id LIMIT 1)
         RETURNING id`,
      )
      .pluck()
      .get(now) as number | undefined;
  }
}
