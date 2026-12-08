import { setTimeout as sleep } from "node:timers/promises";
import { BrowserOperationError, type BrowserManager } from "@/modules/browser-manager";
import type { NoteBrowserPublisher } from "@/modules/note-browser-publisher";
import type { Post, PostManager } from "@/modules/post-manager";
import type { PublicationHistory, PublicationOutcome } from "@/modules/publication-history";
import type { Scheduler } from "@/modules/scheduler";
import type { SessionManager } from "@/modules/session-manager";
import { HEARTBEAT_MS } from "@/server/config";
import type { CommandRecord, Repositories } from "@/server/db/repositories";
import { PLATFORMS } from "@/shared/types";

export interface WorkerDeps {
  repositories: Repositories;
  browser: BrowserManager;
  sessions: SessionManager;
  posts: PostManager;
  scheduler: Scheduler;
  history: PublicationHistory;
  notePublisher: NoteBrowserPublisher;
  /** 0 turns automatic session checks off. */
  sessionCheckIntervalMs: number;
  pollMs?: number;
}

/** Runs commands, due posts and verifications from the database, one at a time. */
export class Worker {
  private stopping = false;

  constructor(private readonly deps: WorkerDeps) {}

  stop(): void {
    this.stopping = true;
  }

  /** Runs until `stop` is called, then closes the browsers so that sessions are saved. */
  async run(): Promise<void> {
    const { repositories, browser, pollMs = 500 } = this.deps;
    const beat = () => repositories.worker.beat(browser.openPlatforms());
    const abandoned = repositories.commands.failAbandoned();
    if (abandoned > 0) {
      this.log("warn", `Dropped ${abandoned} command(s) left over from an earlier run`);
    }
    const interrupted = this.deps.posts.recoverInterrupted();
    if (interrupted > 0) {
      this.log("warn", `${interrupted} post(s) were interrupted while publishing and need a check`);
    }
    beat();
    const heartbeat = setInterval(beat, HEARTBEAT_MS);
    this.log("info", "The worker started");
    try {
      while (!this.stopping) {
        this.queueDueChecks();
        const command = repositories.commands.claimNext();
        if (command) await this.execute(command);
        else if (!(await this.handleNextPost())) await sleep(pollMs);
        beat();
      }
    } finally {
      clearInterval(heartbeat);
      try {
        await browser.closeAll();
        this.log("info", "The worker stopped");
      } finally {
        repositories.worker.clear();
      }
    }
  }

  private async execute(command: CommandRecord): Promise<void> {
    const { repositories } = this.deps;
    try {
      await this.dispatch(command);
      repositories.commands.finish(command.id, null);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      repositories.commands.finish(command.id, message);
      repositories.logs.add({
        level: "error",
        platform: command.platform,
        message,
        screenshot: error instanceof BrowserOperationError ? error.screenshot : null,
      });
    }
  }

  private async dispatch({ platform, type }: CommandRecord): Promise<void> {
    const { sessions, browser, repositories } = this.deps;
    switch (type) {
      case "login.start":
        return sessions.startLogin(platform);
      case "browser.open":
        return sessions.openHome(platform);
      case "session.check":
        await sessions.ensureLoggedIn(platform);
        return;
      case "login.auto":
        await sessions.ensureLoggedIn(platform, { force: true });
        return;
      case "browser.close":
        await browser.close(platform);
        repositories.logs.add({ level: "info", platform, message: "Closed the browser" });
        return;
    }
  }

  /** Returns false when there was nothing to do. */
  private async handleNextPost(): Promise<boolean> {
    const { posts, scheduler, notePublisher } = this.deps;
    const toVerify = posts.nextToVerify();
    if (toVerify) {
      await this.finishPost(toVerify, () => notePublisher.verify(toVerify.title, toVerify.url));
      return true;
    }
    const dueId = scheduler.claimDue();
    const due = dueId === undefined ? undefined : posts.get(dueId);
    if (!due) return false;
    await this.finishPost(due, () => this.publish(due));
    return true;
  }

  private async publish(post: Post): Promise<PublicationOutcome> {
    const { sessions, notePublisher, repositories } = this.deps;
    const failed = (reason: string): PublicationOutcome => ({ kind: "failed", reason, screenshot: null });
    if (post.platform !== "note") return failed("Publishing is only available for NOTE");
    const account = repositories.credentials.info("note");
    if (!account) return failed("Save your NOTE login first");
    const session = await sessions.ensureLoggedIn("note");
    if (session.status !== "logged_in" || session.lastError !== null) {
      return failed(session.lastError ?? "NOTE is not logged in");
    }
    return notePublisher.publish(post, account.accountName);
  }

  private async finishPost(post: Post, run: () => Promise<PublicationOutcome>): Promise<void> {
    const { posts, history, repositories } = this.deps;
    let outcome: PublicationOutcome;
    try {
      outcome = await run();
    } catch (error) {
      // An error nobody expected proves nothing about whether the post is live.
      const reason = error instanceof Error ? error.message : String(error);
      outcome = { kind: "unverified", url: posts.get(post.id)?.url ?? null, reason, screenshot: null };
    }
    posts.applyOutcome(post.id, outcome);
    history.record(post.id, outcome);
    repositories.logs.add(
      outcome.kind === "published"
        ? { level: "info", platform: post.platform, message: `Published "${post.title}"` }
        : {
            level: "error",
            platform: post.platform,
            message: `"${post.title}" ${outcome.kind === "failed" ? "was not published" : "could not be confirmed"}. ${outcome.reason}`,
            screenshot: outcome.screenshot,
          },
    );
  }

  private queueDueChecks(): void {
    const { repositories, browser, sessionCheckIntervalMs } = this.deps;
    if (sessionCheckIntervalMs === 0) return;
    const openWindows = browser.openPlatforms();
    for (const platform of PLATFORMS) {
      const session = repositories.sessions.get(platform);
      const due = (session.lastCheckedAt ?? 0) + sessionCheckIntervalMs <= Date.now();
      // Leave a window the user has open alone; a check would open a tab in it.
      if (session.status === "logged_in" && due && !openWindows.includes(platform)) {
        repositories.commands.enqueue(platform, "session.check");
      }
    }
  }

  private log(level: "info" | "warn", message: string): void {
    this.deps.repositories.logs.add({ level, platform: null, message });
  }
}
