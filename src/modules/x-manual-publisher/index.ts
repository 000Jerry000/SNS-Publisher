import type { Post } from "@/modules/post-manager";
import type { PublicationOutcome } from "@/modules/publication-history";

// Contract only. Not implemented yet. The user pastes, checks and posts by hand;
// this module must never touch X's page.

export interface XManualPublisher {
  /** Shows the user the text to copy and opens X for them. */
  prepare(post: Post): Promise<void>;
  /** Records the link the user gives after posting. */
  confirm(post: Post, url: string): PublicationOutcome;
}
