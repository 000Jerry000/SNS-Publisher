import type { Db } from "@/server/db/database";

/** Proof that a post is live: its public page was loaded and showed the post. */
export interface PublicationEvidence {
  url: string;
  verifiedAt: number;
}

export type PublicationOutcome =
  | { kind: "published"; evidence: PublicationEvidence }
  /** The post may be live. */
  | { kind: "unverified"; url: string | null; reason: string; screenshot: string | null }
  /** The post is certainly not live. */
  | { kind: "failed"; reason: string; screenshot: string | null };

export interface PublicationAttempt {
  at: number;
  kind: PublicationOutcome["kind"];
  url: string | null;
  reason: string | null;
  screenshot: string | null;
}

/** Keeps every attempt, including those of posts that were deleted later. */
export class PublicationHistory {
  constructor(private readonly db: Db) {}

  record(postId: number, outcome: PublicationOutcome, now = Date.now()): void {
    const published = outcome.kind === "published";
    this.db
      .prepare(
        `INSERT INTO publication_attempts (post_id, at, kind, url, reason, screenshot)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        postId,
        published ? outcome.evidence.verifiedAt : now,
        outcome.kind,
        published ? outcome.evidence.url : outcome.kind === "unverified" ? outcome.url : null,
        published ? null : outcome.reason,
        published ? null : outcome.screenshot,
      );
  }

  forPost(postId: number): PublicationAttempt[] {
    return this.db
      .prepare(
        "SELECT at, kind, url, reason, screenshot FROM publication_attempts WHERE post_id = ? ORDER BY id",
      )
      .all(postId) as PublicationAttempt[];
  }
}
