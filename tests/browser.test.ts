import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BrowserManager,
  BrowserOperationError,
  NotScriptableError,
  ProcessLock,
  ProfileInUseError,
} from "@/modules/browser-manager";
import { NoteBrowserPublisher } from "@/modules/note-browser-publisher";
import { PostManager } from "@/modules/post-manager";
import { PublicationHistory } from "@/modules/publication-history";
import { Scheduler } from "@/modules/scheduler";
import { SessionManager } from "@/modules/session-manager";
import type { PlatformDefinitions } from "@/platforms";
import { CredentialReader } from "@/server/credentials";
import { openDatabase, type Db } from "@/server/db/database";
import { createRepositories, type Repositories } from "@/server/db/repositories";
import { Worker } from "@/worker/worker";
import { startFakeSite, type FakeSite } from "./fake-site";

let dir: string;
let site: FakeSite;
let db: Db;
let repositories: Repositories;
let managers: BrowserManager[];

beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "sns-publisher-"));
  site = await startFakeSite();
  db = openDatabase(":memory:");
  repositories = createRepositories(db);
  managers = [];
});

afterEach(async () => {
  await Promise.all(managers.map((manager) => manager.closeAll()));
  await site.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});

function createBrowser(): BrowserManager {
  const manager = new BrowserManager({
    profilesDir: path.join(dir, "browser-profiles"),
    screenshotsDir: path.join(dir, "screenshots"),
    scriptable: ["note"],
    forceHeadless: true,
  });
  managers.push(manager);
  return manager;
}

function createSessions(browser: BrowserManager): SessionManager {
  const common = { label: "Site", loginUrl: `${site.origin}/login`, homeUrl: `${site.origin}/` };
  const platforms: PlatformDefinitions = {
    note: {
      ...common,
      id: "note",
      scriptable: true,
      detector: { kind: "page", probeUrl: `${site.origin}/settings`, loginPath: "/login" },
      loginForm: {
        login: 'input[name="login"]',
        password: 'input[name="password"]',
        submit: 'button[type="submit"]',
      },
    },
    x: {
      ...common,
      id: "x",
      scriptable: false,
      detector: { kind: "cookie", url: site.origin, cookieName: "auth" },
      loginForm: null,
    },
  };
  const reader = new CredentialReader(repositories.credentials, path.join(dir, "key.pem"));
  return new SessionManager({
    browser,
    platforms,
    store: repositories.sessions,
    notifier: repositories.notifications,
    credentials: {
      read: (platform) => reader.read(platform),
      isPaused: (platform) => Boolean(repositories.credentials.info(platform)?.pausedReason),
      setPaused: (platform, reason) => repositories.credentials.setPaused(platform, reason),
    },
    loginTimeoutMs: 2_000,
    log: (entry) => repositories.logs.add(entry),
    probeTiming: { settleMs: 500, timeoutMs: 5_000 },
  });
}

describe("BrowserManager", () => {
  it("refuses a profile that another owner has open, and frees it on close", async () => {
    const first = createBrowser();
    const second = createBrowser();
    await first.open("note", site.origin);
    expect(first.openPlatforms()).toEqual(["note"]);

    await expect(second.open("note", site.origin)).rejects.toBeInstanceOf(ProfileInUseError);
    await second.open("x", site.origin); // Other profiles are unaffected.

    await first.close("note");
    expect(first.openPlatforms()).toEqual([]);
    await second.open("note", site.origin);
  });

  it("runs operations on one profile one at a time", async () => {
    const browser = createBrowser();
    const events: string[] = [];
    const operation = (name: string) =>
      browser.withPage("note", name, async (page) => {
        events.push(`${name} start`);
        await page.waitForTimeout(200);
        events.push(`${name} end`);
      });
    await Promise.all([operation("a"), operation("b")]);
    expect(events).toEqual(["a start", "a end", "b start", "b end"]);
  });

  it("saves a screenshot when an operation fails, and stays usable", async () => {
    const browser = createBrowser();
    const failure = await browser
      .withPage("note", "Testing", async (page) => {
        await page.goto(site.origin);
        throw new Error("boom");
      })
      .catch((error) => error);
    expect(failure).toBeInstanceOf(BrowserOperationError);
    expect(failure.message).toBe("Testing failed: boom");
    expect(fs.statSync(path.join(dir, "screenshots", failure.screenshot)).size).toBeGreaterThan(0);
    expect(await browser.withPage("note", "Again", async () => "ok")).toBe("ok");
  });

  it("never hands out a page for a human-operated platform", async () => {
    await expect(createBrowser().withPage("x", "Testing", async () => {})).rejects.toBeInstanceOf(
      NotScriptableError,
    );
  });

  it("keeps profiles private and password saving off", async () => {
    const browser = createBrowser();
    await browser.open("note", site.origin);
    await browser.close("note");
    const profile = path.join(dir, "browser-profiles", "note");
    expect(fs.statSync(profile).mode & 0o777).toBe(0o700);
    const preferences = JSON.parse(
      fs.readFileSync(path.join(profile, "Default", "Preferences"), "utf8"),
    );
    expect(preferences.credentials_enable_service).toBe(false);
    expect(preferences.profile.password_manager_enabled).toBe(false);
  });
});

describe("ProcessLock", () => {
  it("is freed when its holder is killed", async () => {
    const file = path.join(dir, "test.lock");
    const script = `
      const db = new (require("better-sqlite3"))(${JSON.stringify(file)});
      db.exec("BEGIN EXCLUSIVE");
      console.log("locked");
      setInterval(() => db.open, 1000);`;
    const holder = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "inherit"] });
    await once(holder.stdout, "data");
    expect(ProcessLock.tryAcquire(file)).toBeNull();

    holder.kill("SIGKILL");
    await once(holder, "exit");
    const lock = ProcessLock.tryAcquire(file);
    expect(lock).not.toBeNull();
    lock?.release();
  });
});

describe("SessionManager", () => {
  /** Stands in for the user logging in by hand in the open window. */
  async function logIn(browser: BrowserManager, platform: "note" | "x") {
    await browser.open(platform, `${site.origin}/do-login`);
  }

  it("is not fooled by an anonymous cookie or by a 200 before the redirect", async () => {
    const browser = createBrowser();
    const sessions = createSessions(browser);
    await sessions.startLogin("note");
    expect((await sessions.check("note")).status).toBe("logged_out");
    expect(repositories.notifications.open()).toEqual([]);
  });

  it("keeps the login after a restart, then reports expiry once", async () => {
    const before = createBrowser();
    await logIn(before, "note");
    expect((await createSessions(before).check("note")).status).toBe("logged_in");
    await before.closeAll();

    const sessions = createSessions(createBrowser());
    expect((await sessions.check("note")).status).toBe("logged_in");

    site.expireSessions();
    expect((await sessions.check("note")).status).toBe("expired");
    expect((await sessions.check("note")).status).toBe("expired");
    expect(repositories.notifications.open()).toHaveLength(1);
  });

  it("clears the notification after logging in again", async () => {
    const browser = createBrowser();
    const sessions = createSessions(browser);
    await logIn(browser, "note");
    await sessions.check("note");
    site.expireSessions();
    await sessions.check("note");
    await logIn(browser, "note");
    expect((await sessions.check("note")).status).toBe("logged_in");
    expect(repositories.notifications.open()).toEqual([]);
  });

  it.each(["down", "challenge"] as const)(
    "keeps the previous status when the site is in mode %s",
    async (mode) => {
      const browser = createBrowser();
      const sessions = createSessions(browser);
      await logIn(browser, "note");
      const confirmed = await sessions.check("note");

      site.setMode(mode);
      const state = await sessions.check("note");
      expect(state.status).toBe("logged_in");
      expect(state.lastError).toMatch(mode === "down" ? /503/ : /are-you-human/);
      expect(state.lastConfirmedAt).toBe(confirmed.lastConfirmedAt);
      expect(repositories.logs.recent(1)[0].screenshot).toMatch(/\.png$/);
    },
  );

  it("checks a human-operated platform without contacting the site", async () => {
    const browser = createBrowser();
    const sessions = createSessions(browser);
    expect((await sessions.check("x")).status).toBe("logged_out");
    await logIn(browser, "x");
    await browser.close("x");

    const requestsBefore = site.requests.length;
    expect((await sessions.check("x")).status).toBe("logged_in");
    expect(site.requests.length).toBe(requestsBefore);
  });
});

describe("automatic login", () => {
  const saveLogin = (password: string) =>
    repositories.credentials.save("note", "my_name", { login: "me@example.com", password });

  it("logs in with the saved credentials, and again after the session expires", async () => {
    const sessions = createSessions(createBrowser());
    saveLogin("correct");
    expect((await sessions.ensureLoggedIn("note")).status).toBe("logged_in");
    site.expireSessions();
    expect((await sessions.ensureLoggedIn("note")).status).toBe("logged_in");
    expect(repositories.notifications.open()).toEqual([]);
  });

  it("tries a refused login only once, and keeps the password out of the records", async () => {
    const sessions = createSessions(createBrowser());
    saveLogin("wrong-secret");
    const attempts = () => site.requests.filter((request) => request === "/rejected-login").length;

    expect((await sessions.ensureLoggedIn("note")).status).toBe("logged_out");
    expect((await sessions.ensureLoggedIn("note")).status).toBe("logged_out");
    expect(attempts()).toBe(1);
    expect(repositories.notifications.open()).toHaveLength(1);
    expect(repositories.credentials.info("note")?.pausedReason).toMatch(/did not accept the login/);

    await sessions.ensureLoggedIn("note", { force: true });
    expect(attempts()).toBe(2);
    expect(db.serialize().includes("wrong-secret")).toBe(false);
  });

  it("does not log in when the session check could not decide", async () => {
    const sessions = createSessions(createBrowser());
    saveLogin("correct");
    site.setMode("down");
    await sessions.ensureLoggedIn("note");
    expect(site.requests).not.toContain("/login");
  });
});

describe("publishing", () => {
  /** Runs a real worker until the post has reached a final status. */
  async function publish(title = "はじめての記事 & more") {
    const browser = createBrowser();
    const sessions = createSessions(browser);
    repositories.credentials.save("note", "my_name", { login: "me@example.com", password: "correct" });
    const posts = new PostManager(db);
    const scheduler = new Scheduler(db);
    const worker = new Worker({
      repositories,
      browser,
      sessions,
      posts,
      scheduler,
      history: new PublicationHistory(db),
      notePublisher: new NoteBrowserPublisher({
        browser,
        origin: site.origin,
        onBeforeSubmit: (id, url) => posts.setUrl(id, url),
        stepTimeoutMs: 2_000,
        verifyAttempts: 2,
        verifyDelayMs: 100,
      }),
      sessionCheckIntervalMs: 0,
      pollMs: 50,
    });
    const { id } = posts.create({ platform: "note", title, body: "一行目\n\n二行目" });
    scheduler.schedule(id, Date.now());
    const running = worker.run();
    await expect
      .poll(() => posts.get(id)?.status, { timeout: 50_000 })
      .toMatch(/published|failed|needs_verification/);
    worker.stop();
    await running;
    return { post: posts.get(id)!, attempts: new PublicationHistory(db).forPost(id) };
  }

  it("logs in, writes, publishes, and confirms on the public page", async () => {
    const { post, attempts } = await publish();
    expect(post).toMatchObject({ status: "published", url: `${site.origin}/my_name/n/n123abc`, error: null });
    expect(attempts.map((attempt) => attempt.kind)).toEqual(["published"]);
  });

  it("does not call a post published when the click had no effect", async () => {
    site.setPublishing("lost");
    const { post } = await publish();
    expect(post.status).toBe("needs_verification");
    expect(post.error).toMatch(/404/);
  });

  it("reports a plain failure, with a screenshot, when it never got to the last click", async () => {
    site.setPublishing("no-button");
    const { post, attempts } = await publish();
    expect(post).toMatchObject({ status: "failed", url: null });
    expect(post.error).toMatch(/waitFor/);
    expect(attempts[0].screenshot).toMatch(/\.png$/);
    expect(site.requests).not.toContain("/publish");
  });
});
