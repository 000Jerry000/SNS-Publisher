import { setTimeout as sleep } from "node:timers/promises";
import { BrowserOperationError, type BrowserManager } from "@/modules/browser-manager";
import type { SessionManager } from "@/modules/session-manager";
import { HEARTBEAT_MS } from "@/server/config";
import type { CommandRecord, Repositories } from "@/server/db/repositories";
import { PLATFORMS } from "@/shared/types";

export interface WorkerDeps {
  repositories: Repositories;
  browser: BrowserManager;
  sessions: SessionManager;
  /** 0 turns automatic session checks off. */
  sessionCheckIntervalMs: number;
  pollMs?: number;
}

/** Takes commands from the database one at a time and runs them. */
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
    beat();
    const heartbeat = setInterval(beat, HEARTBEAT_MS);
    this.log("info", "The worker started");
    try {
      while (!this.stopping) {
        this.queueDueChecks();
        const command = repositories.commands.claimNext();
        if (!command) {
          await sleep(pollMs);
          continue;
        }
        await this.execute(command);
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
        await sessions.check(platform);
        return;
      case "browser.close":
        await browser.close(platform);
        repositories.logs.add({ level: "info", platform, message: "Closed the browser" });
        return;
    }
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
