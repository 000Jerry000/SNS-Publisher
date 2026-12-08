import type { Page } from "playwright";
import { BrowserOperationError, ProfileInUseError, type CookieInfo } from "@/modules/browser-manager";
import type { PlatformDefinitions } from "@/platforms";
import type { LogLevel, Platform, SessionStatus } from "@/shared/types";
import { detectByCookie, detectByPage, type Detection } from "./detectors";
import { submitLogin } from "./login";

export interface SessionState {
  platform: Platform;
  status: SessionStatus;
  lastCheckedAt: number | null;
  lastConfirmedAt: number | null;
  lastError: string | null;
}

/** The parts of BrowserManager that sessions need. */
export interface SessionBrowser {
  open(platform: Platform, url: string): Promise<void>;
  withPage<T>(platform: Platform, operation: string, task: (page: Page) => Promise<T>): Promise<T>;
  cookieInfo(platform: Platform, url: string): Promise<CookieInfo[]>;
}

export interface SessionManagerDeps {
  browser: SessionBrowser;
  platforms: PlatformDefinitions;
  store: { get(platform: Platform): SessionState; save(state: SessionState): void };
  notifier: {
    add(platform: Platform, message: string): void;
    dismissAll(platform: Platform): void;
  };
  credentials: {
    read(platform: Platform): { login: string; password: string } | null;
    isPaused(platform: Platform): boolean;
    setPaused(platform: Platform, reason: string | null): void;
  };
  log(entry: {
    level: LogLevel;
    platform: Platform;
    message: string;
    screenshot?: string | null;
  }): void;
  now?: () => number;
  /** Overrides for the page probe's timing. */
  probeTiming?: { settleMs?: number; timeoutMs?: number };
  loginTimeoutMs?: number;
}

/**
 * Knows whether each platform is logged in, and asks the user to act when it is not.
 *
 * `ensureLoggedIn` logs in with the saved credentials where the platform allows it.
 * Otherwise the user logs in by hand, in the window `startLogin` opens.
 */
export class SessionManager {
  private readonly now: () => number;

  constructor(private readonly deps: SessionManagerDeps) {
    this.now = deps.now ?? Date.now;
  }

  async startLogin(platform: Platform): Promise<void> {
    const { label, loginUrl } = this.deps.platforms[platform];
    await this.deps.browser.open(platform, loginUrl);
    this.deps.log({ level: "info", platform, message: `Opened the ${label} login page` });
  }

  async openHome(platform: Platform): Promise<void> {
    const { label, homeUrl } = this.deps.platforms[platform];
    await this.deps.browser.open(platform, homeUrl);
    this.deps.log({ level: "info", platform, message: `Opened ${label}` });
  }

  /**
   * Checks the session and, if it is gone, logs in with the saved credentials. One failed
   * login pauses automatic login, because repeated attempts can lock the account. `force`
   * tries again anyway; use it only when the user asked.
   */
  async ensureLoggedIn(platform: Platform, { force = false } = {}): Promise<SessionState> {
    const { label, loginForm, loginUrl } = this.deps.platforms[platform];
    const { browser, credentials } = this.deps;
    const state = await this.check(platform);
    // Without a clear "logged out", logging in would be a guess.
    if (state.lastError !== null || !loginForm) return state;
    if (state.status === "logged_in") {
      credentials.setPaused(platform, null);
      return state;
    }
    if (credentials.isPaused(platform) && !force) return state;
    const saved = credentials.read(platform);
    if (!saved) return state;

    try {
      await browser.withPage(platform, `Logging in to ${label}`, (page) =>
        submitLogin(page, loginUrl, loginForm, saved, this.deps.loginTimeoutMs),
      );
    } catch (error) {
      if (!(error instanceof BrowserOperationError || error instanceof ProfileInUseError)) throw error;
      const screenshot = error instanceof BrowserOperationError ? error.screenshot : null;
      this.pauseAutoLogin(platform, error.message, screenshot);
      return state;
    }

    const after = await this.check(platform);
    if (after.status === "logged_in") credentials.setPaused(platform, null);
    else this.pauseAutoLogin(platform, `${label} wants another step, such as a verification code`, null);
    return after;
  }

  private pauseAutoLogin(platform: Platform, reason: string, screenshot: string | null): void {
    const { label } = this.deps.platforms[platform];
    this.deps.credentials.setPaused(platform, reason);
    this.deps.notifier.dismissAll(platform);
    this.deps.notifier.add(
      platform,
      `Automatic login to ${label} stopped. Check the saved login, or log in by hand once.`,
    );
    this.deps.log({ level: "error", platform, message: reason, screenshot });
  }

  /**
   * Finds out whether the platform is logged in, and records the answer. When the check
   * cannot decide, the previous status stays and `lastError` says why.
   */
  async check(platform: Platform): Promise<SessionState> {
    const { label } = this.deps.platforms[platform];
    const previous = this.deps.store.get(platform);
    let detection: Detection;
    try {
      detection = await this.detect(platform);
    } catch (error) {
      if (!(error instanceof BrowserOperationError || error instanceof ProfileInUseError)) throw error;
      const state = { ...previous, lastCheckedAt: this.now(), lastError: error.message };
      this.deps.store.save(state);
      this.deps.log({
        level: "warn",
        platform,
        message: `Could not tell whether ${label} is logged in. ${error.message}`,
        screenshot: error instanceof BrowserOperationError ? error.screenshot : null,
      });
      return state;
    }
    const checkedAt = this.now();

    if (detection === "logged_in") {
      const state: SessionState = {
        platform,
        status: "logged_in",
        lastCheckedAt: checkedAt,
        lastConfirmedAt: checkedAt,
        lastError: null,
      };
      this.deps.store.save(state);
      this.deps.notifier.dismissAll(platform);
      this.deps.log({ level: "info", platform, message: `${label} is logged in` });
      return state;
    }

    // "Expired" means it worked before; "logged out" means it was never set up.
    const status = previous.lastConfirmedAt === null ? "logged_out" : "expired";
    const state: SessionState = { ...previous, status, lastCheckedAt: checkedAt, lastError: null };
    this.deps.store.save(state);
    if (status === "expired" && previous.status !== "expired") {
      this.deps.notifier.add(platform, `Your ${label} session has expired. Please log in again.`);
    }
    this.deps.log({
      level: status === "expired" ? "warn" : "info",
      platform,
      message: status === "expired" ? `The ${label} session has expired` : `${label} is not logged in`,
    });
    return state;
  }

  private async detect(platform: Platform): Promise<Detection> {
    const { detector, label } = this.deps.platforms[platform];
    const { browser, probeTiming } = this.deps;
    if (detector.kind === "cookie") {
      const cookies = await browser.cookieInfo(platform, detector.url);
      return detectByCookie(cookies, detector.cookieName, this.now());
    }
    return browser.withPage(platform, `Checking the ${label} session`, (page) =>
      detectByPage(page, { ...detector, ...probeTiming }),
    );
  }
}
