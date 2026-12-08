import fs from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import type { Platform } from "@/shared/types";
import { BrowserOperationError, NotScriptableError, ProfileInUseError } from "./errors";
import { ProcessLock } from "./process-lock";

export interface BrowserManagerOptions {
  profilesDir: string;
  screenshotsDir: string;
  /** Platforms whose pages may be scripted through `withPage`. */
  scriptable: readonly Platform[];
  channel?: string;
  sandbox?: boolean;
  /** Runs even the user-facing windows without a display. For tests. */
  forceHeadless?: boolean;
  navigationTimeoutMs?: number;
  closeTimeoutMs?: number;
}

/** Cookie facts without the value: values never leave the browser profile. */
export interface CookieInfo {
  name: string;
  /** Milliseconds since the epoch, or null for a cookie that ends with the browser. */
  expiresAt: number | null;
}

interface RunningBrowser {
  context: BrowserContext;
  closed: Promise<void>;
}

/**
 * Owns every browser and every profile folder.
 *
 * - Each platform has its own persistent profile, which is what keeps logins.
 * - Within this process, operations on one profile run one at a time.
 * - Across processes, a ProcessLock keeps a profile to a single owner.
 * - A window opened with `open` stays up for the user until it is closed. Other
 *   operations share it, or start a temporary headless browser if there is none.
 */
export class BrowserManager {
  private readonly windows = new Map<Platform, RunningBrowser>();
  private readonly queues = new Map<Platform, Promise<unknown>>();
  private readonly navigationTimeoutMs: number;
  private readonly closeTimeoutMs: number;

  constructor(private readonly options: BrowserManagerOptions) {
    this.navigationTimeoutMs = options.navigationTimeoutMs ?? 30_000;
    this.closeTimeoutMs = options.closeTimeoutMs ?? 15_000;
  }

  openPlatforms(): Platform[] {
    return [...this.windows.keys()];
  }

  /** Shows `url` to the user in a visible window, and leaves the window open. */
  open(platform: Platform, url: string): Promise<void> {
    return this.exclusive(platform, async () => {
      const existing = this.windows.get(platform);
      const browser = existing ?? (await this.launch(platform, this.options.forceHeadless ?? false));
      if (!existing) this.trackWindow(platform, browser);

      // A fresh browser starts with one blank tab. In a window the user is already
      // working in, use a new tab so nothing they are typing is lost.
      const blank = existing ? undefined : browser.context.pages()[0];
      let page: Page | undefined;
      try {
        page = blank ?? (await browser.context.newPage());
        await page.goto(url, {
          waitUntil: "domcontentloaded",
          timeout: this.navigationTimeoutMs,
        });
        await page.bringToFront();
      } catch (error) {
        const screenshot = await this.screenshot(platform, page);
        if (!existing) await this.shutDown(browser);
        throw new BrowserOperationError(`Opening ${new URL(url).host}`, screenshot, error);
      }
    });
  }

  /**
   * Runs `task` with a new tab in the platform's profile and closes the tab afterwards.
   * If `task` throws, a screenshot is taken first. `task` must not call this manager
   * for the same platform: it would wait for itself.
   */
  withPage<T>(platform: Platform, operation: string, task: (page: Page) => Promise<T>): Promise<T> {
    if (!this.options.scriptable.includes(platform)) {
      return Promise.reject(new NotScriptableError(platform));
    }
    return this.withContext(platform, (context) => this.runTask(platform, context, operation, task));
  }

  /** Like `withPage`, but in a throwaway browser without the profile: what a stranger sees. */
  async withAnonymousPage<T>(
    platform: Platform,
    operation: string,
    task: (page: Page) => Promise<T>,
  ): Promise<T> {
    if (!this.options.scriptable.includes(platform)) throw new NotScriptableError(platform);
    let browser: Browser;
    try {
      browser = await chromium.launch({
        channel: this.options.channel ?? "chromium",
        chromiumSandbox: this.options.sandbox ?? true,
        headless: true,
      });
    } catch (error) {
      throw new BrowserOperationError("Starting the browser", null, error);
    }
    try {
      return await this.runTask(platform, await browser.newContext(), operation, task);
    } finally {
      await browser.close();
    }
  }

  private async runTask<T>(
    platform: Platform,
    context: BrowserContext,
    operation: string,
    task: (page: Page) => Promise<T>,
  ): Promise<T> {
    const page = await context.newPage();
    page.setDefaultNavigationTimeout(this.navigationTimeoutMs);
    try {
      return await task(page);
    } catch (error) {
      throw new BrowserOperationError(operation, await this.screenshot(platform, page), error);
    } finally {
      await page.close().catch(() => {});
    }
  }

  /** Lists the cookies the profile would send to `url`. Makes no request to the site. */
  cookieInfo(platform: Platform, url: string): Promise<CookieInfo[]> {
    return this.withContext(platform, async (context) =>
      (await context.cookies(url)).map(({ name, expires }) => ({
        name,
        expiresAt: expires === -1 ? null : expires * 1_000,
      })),
    );
  }

  /** Closes the platform's window, letting the browser write its session to disk. */
  close(platform: Platform): Promise<void> {
    return this.exclusive(platform, async () => {
      const browser = this.windows.get(platform);
      if (browser) await this.shutDown(browser);
    });
  }

  async closeAll(): Promise<void> {
    const platforms = new Set([...this.windows.keys(), ...this.queues.keys()]);
    const results = await Promise.allSettled([...platforms].map((p) => this.close(p)));
    const failed = results.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
  }

  private exclusive<T>(platform: Platform, task: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(platform) ?? Promise.resolve();
    const result = previous.then(task, task);
    this.queues.set(platform, result.catch(() => {}));
    return result;
  }

  private withContext<T>(
    platform: Platform,
    task: (context: BrowserContext) => Promise<T>,
  ): Promise<T> {
    return this.exclusive(platform, async () => {
      const window = this.windows.get(platform);
      if (window) return task(window.context);

      const temporary = await this.launch(platform, true);
      try {
        return await task(temporary.context);
      } finally {
        await this.shutDown(temporary);
      }
    });
  }

  private async launch(platform: Platform, headless: boolean): Promise<RunningBrowser> {
    const lock = ProcessLock.tryAcquire(
      path.join(this.options.profilesDir, ".locks", `${platform}.lock`),
    );
    if (!lock) throw new ProfileInUseError(platform);

    try {
      const profileDir = await this.prepareProfile(platform);
      const context = await chromium.launchPersistentContext(profileDir, {
        channel: this.options.channel ?? "chromium",
        chromiumSandbox: this.options.sandbox ?? true,
        headless,
        viewport: headless ? { width: 1280, height: 800 } : null,
        // The worker closes browsers itself on a signal, so sessions reach the disk.
        handleSIGINT: false,
        handleSIGTERM: false,
        handleSIGHUP: false,
      });
      // The lock lives exactly as long as the browser, whoever closes it.
      const closed = new Promise<void>((resolve) => {
        context.once("close", () => {
          lock.release();
          resolve();
        });
      });
      return { context, closed };
    } catch (error) {
      lock.release();
      // A browser we do not control has the profile, e.g. one started by hand.
      if (/ProcessSingleton|existing browser session/i.test(String(error))) {
        throw new ProfileInUseError(platform, { cause: error });
      }
      // Error messages reach the UI, and this one can contain the profile's location.
      const reason = error instanceof Error ? error.message : String(error);
      throw new BrowserOperationError(
        "Starting the browser",
        null,
        new Error(reason.replaceAll(this.options.profilesDir, "<profiles>"), { cause: error }),
      );
    }
  }

  private trackWindow(platform: Platform, browser: RunningBrowser): void {
    this.windows.set(platform, browser);
    void browser.closed.then(() => this.windows.delete(platform));

    // Closing the last tab by hand means the user is done with the window.
    const watch = (page: Page) =>
      page.once("close", () => {
        if (browser.context.pages().length === 0) browser.context.close().catch(() => {});
      });
    browser.context.pages().forEach(watch);
    browser.context.on("page", watch);
  }

  private async shutDown(browser: RunningBrowser): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      // The lock stays held: a browser that has not exited still owns its profile.
      timer = setTimeout(
        () => reject(new Error("The browser did not close in time; close its window by hand")),
        this.closeTimeoutMs,
      );
    });
    try {
      await Promise.race([browser.context.close().then(() => browser.closed), timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Creates the profile folder for this user only, and turns off password saving in it. */
  private async prepareProfile(platform: Platform): Promise<string> {
    const profileDir = path.join(this.options.profilesDir, platform);
    const preferencesFile = path.join(profileDir, "Default", "Preferences");
    await fs.mkdir(path.dirname(preferencesFile), { recursive: true, mode: 0o700 });
    await fs.chmod(this.options.profilesDir, 0o700);
    await fs.chmod(profileDir, 0o700);

    let preferences: Record<string, unknown> = {};
    try {
      preferences = JSON.parse(await fs.readFile(preferencesFile, "utf8"));
    } catch (error) {
      const isNew = (error as NodeJS.ErrnoException).code === "ENOENT";
      // Chromium replaces a damaged preferences file itself, so start over like it does.
      if (!isNew && !(error instanceof SyntaxError)) throw error;
    }
    preferences.credentials_enable_service = false;
    preferences.profile = {
      ...(preferences.profile as object | undefined),
      password_manager_enabled: false,
    };
    await fs.writeFile(preferencesFile, JSON.stringify(preferences), { mode: 0o600 });
    return profileDir;
  }

  /** Best effort: a failed screenshot must not hide the error that led to it. */
  private async screenshot(platform: Platform, page: Page | undefined): Promise<string | null> {
    if (!page || page.isClosed()) return null;
    try {
      const image = await page.screenshot({ timeout: 5_000 });
      const name = `${new Date().toISOString().replace(/[:.]/g, "-")}-${platform}.png`;
      await fs.mkdir(this.options.screenshotsDir, { recursive: true, mode: 0o700 });
      await fs.writeFile(path.join(this.options.screenshotsDir, name), image, { mode: 0o600 });
      return name;
    } catch {
      return null;
    }
  }
}
