import type { Post } from "@/modules/post-manager";
import type { PublicationOutcome } from "@/modules/publication-history";

// Contract only. Not implemented yet, and not to be enabled until NOTE's terms
// have been read and allow it. See docs/architecture.md.

export interface NoteBrowserPublisher {
  publish(post: Post): Promise<PublicationOutcome>;
}
