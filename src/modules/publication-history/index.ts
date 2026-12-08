// Contract only. Not implemented yet.

/** Proof that a post is live. Clicking a button is not proof. */
export interface PublicationEvidence {
  url: string;
  verifiedAt: number;
  /** `page`: we loaded the public URL and found the post. `user`: the user confirmed it. */
  verifiedBy: "page" | "user";
}

export type PublicationOutcome =
  | { kind: "published"; evidence: PublicationEvidence }
  | { kind: "unverified"; reason: string }
  | { kind: "failed"; reason: string; screenshot: string | null };

export interface PublicationHistory {
  record(postId: number, outcome: PublicationOutcome): void;
  forPost(postId: number): PublicationOutcome[];
}
