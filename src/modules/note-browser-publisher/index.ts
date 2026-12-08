import type { Page } from "playwright";
import { BrowserOperationError, ProfileInUseError } from "@/modules/browser-manager";
import type { Post } from "@/modules/post-manager";
import type { PublicationOutcome } from "@/modules/publication-history";
import type { Platform } from "@/shared/types";

export interface NotePublisherDeps {
  browser: {
    withPage<T>(platform: Platform, operation: string, task: (page: Page) => Promise<T>): Promise<T>;
    withAnonymousPage<T>(
      platform: Platform,
      operation: string,
      task: (page: Page) => Promise<T>,
    ): Promise<T>;
  };
  /** Called with the post's future address just before it is made public. */
  onBeforeSubmit(postId: number, url: string): void;
  origin?: string;
  stepTimeoutMs?: number;
  verifyAttempts?: number;
  verifyDelayMs?: number;
}

const collapse = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * Writes an article in NOTE's editor and publishes it. The session must be logged in.
 *
 * Everything up to the last click can fail safely. From that click on the article may be
 * live, so every problem is reported as "unverified" and never as "failed".
 */
export class NoteBrowserPublisher {
  private readonly origin: string;
  private readonly stepTimeoutMs: number;

  constructor(private readonly deps: NotePublisherDeps) {
    this.origin = deps.origin ?? "https://note.com";
    this.stepTimeoutMs = deps.stepTimeoutMs ?? 30_000;
  }

  async publish(post: Post, accountName: string): Promise<PublicationOutcome> {
    let submittedUrl: string | null = null;
    try {
      await this.deps.browser.withPage("note", "Publishing to NOTE", async (page) => {
        page.setDefaultTimeout(this.stepTimeoutMs);
        const noteId = await this.write(page, post);

        await page.getByRole("button", { name: "公開に進む" }).click();
        const submit = page.getByRole("button", { name: "投稿する", exact: true });
        await submit.waitFor();

        const url = `${this.origin}/${encodeURIComponent(accountName)}/n/${noteId}`;
        this.deps.onBeforeSubmit(post.id, url);
        submittedUrl = url;
        await submit.click();
        // Leave the page alone until its request is through; closing it could cancel it.
        await page.waitForTimeout(3_000);
        await page.waitForLoadState("networkidle").catch(() => {});
      });
    } catch (error) {
      if (!(error instanceof BrowserOperationError || error instanceof ProfileInUseError)) throw error;
      const screenshot = error instanceof BrowserOperationError ? error.screenshot : null;
      if (submittedUrl === null) return { kind: "failed", reason: error.message, screenshot };
    }
    return this.verify(post.title, submittedUrl);
  }

  /** Looks at the public page as a stranger would, so a draft only the author sees does not count. */
  async verify(title: string, url: string | null): Promise<PublicationOutcome> {
    if (!url) return { kind: "unverified", url, reason: "The article's address is not known", screenshot: null };
    const { verifyAttempts = 4, verifyDelayMs = 5_000 } = this.deps;
    try {
      await this.deps.browser.withAnonymousPage("note", "Checking the published article", async (page) => {
        for (let attempt = 1; ; attempt++) {
          const response = await page.goto(url, { waitUntil: "domcontentloaded" });
          const heading = page.getByRole("heading", { level: 1 }).filter({ hasText: collapse(title) });
          const found =
            response?.ok() &&
            (await heading.first().waitFor({ timeout: 5_000 }).then(() => true, () => false));
          if (found) return;
          if (attempt >= verifyAttempts) {
            throw new Error(
              response?.ok()
                ? "the public page does not show this title"
                : `the public page answered with status ${response?.status()}`,
            );
          }
          await page.waitForTimeout(verifyDelayMs);
        }
      });
      return { kind: "published", evidence: { url, verifiedAt: Date.now() } };
    } catch (error) {
      if (!(error instanceof BrowserOperationError)) throw error;
      return { kind: "unverified", url, reason: error.message, screenshot: error.screenshot };
    }
  }

  /** Fills in the editor, reads it back, and returns the article's id. */
  private async write(page: Page, post: Post): Promise<string> {
    await page.goto(`${this.origin}/notes/new`, { waitUntil: "domcontentloaded" });
    const title = page.getByPlaceholder("記事タイトル");
    const body = page.locator('.ProseMirror[contenteditable="true"]');
    await title.fill(post.title);
    await body.click();
    const paragraphs = post.body.split(/\n+/).filter((line) => line.trim() !== "");
    for (const [index, paragraph] of paragraphs.entries()) {
      if (index > 0) await page.keyboard.press("Enter");
      await page.keyboard.insertText(paragraph);
    }

    if (collapse(await title.inputValue()) !== collapse(post.title)) {
      throw new Error("the editor did not take the title");
    }
    if (collapse(await body.innerText()) !== collapse(paragraphs.join(" "))) {
      throw new Error("the text in the editor differs from the post");
    }
    // The editor gets its own address, with the article's id, once the draft exists.
    const idPattern = /\/notes\/(n(?!ew(?:\/|$))[0-9a-z]+)(?:\/|$)/;
    await page.waitForURL((url) => idPattern.test(url.pathname), { waitUntil: "commit" });
    return idPattern.exec(new URL(page.url()).pathname)![1];
  }
}
