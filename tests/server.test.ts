import { beforeEach, describe, expect, it } from "vitest";
import { PostManager } from "@/modules/post-manager";
import { MAX_DELAY_MS, Scheduler } from "@/modules/scheduler";
import { openDatabase } from "@/server/db/database";
import { createRepositories, type Repositories } from "@/server/db/repositories";
import { rejectForeignRequest } from "@/server/request-guard";
import { buildStatus } from "@/server/status";

let repositories: Repositories;
let posts: PostManager;
let scheduler: Scheduler;
beforeEach(() => {
  const db = openDatabase(":memory:");
  repositories = createRepositories(db);
  posts = new PostManager(db);
  scheduler = new Scheduler(db);
});

describe("command queue", () => {
  it("does not queue the same command twice while it is active", () => {
    const first = repositories.commands.enqueue("note", "session.check");
    expect(repositories.commands.enqueue("note", "session.check").id).toBe(first.id);
    expect(repositories.commands.claimNext()?.id).toBe(first.id);
    expect(repositories.commands.enqueue("note", "session.check").id).toBe(first.id);
    repositories.commands.finish(first.id, null);
    expect(repositories.commands.enqueue("note", "session.check").id).not.toBe(first.id);
  });

  it("drops commands that an earlier worker left behind", () => {
    repositories.commands.enqueue("note", "login.start");
    expect(repositories.commands.failAbandoned()).toBe(1);
    expect(repositories.commands.claimNext()).toBeUndefined();
  });
});

describe("buildStatus", () => {
  it("reports the worker as offline, with no open browsers, once its heartbeat is old", () => {
    repositories.worker.beat(["note"], 1_000);
    expect(buildStatus(repositories, posts, 2_000).sessions[0].browserOpen).toBe(true);
    const late = buildStatus(repositories, posts, 60_000);
    expect(late.workerOnline).toBe(false);
    expect(late.sessions[0].browserOpen).toBe(false);
  });

  it("does not reveal where screenshots are", () => {
    repositories.logs.add({ level: "error", platform: "note", message: "m", screenshot: "secret.png" });
    const status = buildStatus(repositories, posts);
    expect(status.logs[0].hasScreenshot).toBe(true);
    expect(JSON.stringify(status)).not.toContain("secret.png");
  });
});

describe("rejectForeignRequest", () => {
  const check = (headers: Record<string, string>) =>
    rejectForeignRequest(new Request("http://localhost/api", { headers }))?.status ?? 200;

  it("accepts only this app's own requests", () => {
    expect(check({ host: "localhost:3000" })).toBe(200);
    expect(check({ host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" })).toBe(200);
    expect(check({ host: "evil.example:3000" })).toBe(403);
    expect(check({ host: "localhost:3000", origin: "https://evil.example" })).toBe(403);
    expect(check({ host: "localhost:3000", "sec-fetch-site": "cross-site" })).toBe(403);
    expect(check({})).toBe(403);
  });
});

describe("posts and schedule", () => {
  const create = () => posts.create({ platform: "note", title: "t", body: "b" }).id;

  it("hands out a due post once, and not before its time", () => {
    const id = create();
    scheduler.schedule(id, 1_000);
    expect(scheduler.claimDue(999)).toBeUndefined();
    expect(scheduler.claimDue(1_000)).toBe(id);
    expect(scheduler.claimDue(1_000)).toBeUndefined();
    expect(posts.update(id, { title: "x", body: "y" })).toBe(false);
    expect(posts.delete(id)).toBe(false);
  });

  it("does not publish a post whose time passed long ago", () => {
    const id = create();
    scheduler.schedule(id, 1_000);
    expect(scheduler.claimDue(1_001 + MAX_DELAY_MS)).toBeUndefined();
    expect(posts.get(id)?.status).toBe("failed");
  });

  it("never sends an interrupted post again unless the user says it is not public", () => {
    const id = create();
    scheduler.schedule(id, 1_000);
    scheduler.claimDue(1_000);
    expect(posts.recoverInterrupted()).toBe(1);
    expect(scheduler.schedule(id, 2_000)).toBe(false);
    expect(posts.confirmNotPublished(id)).toBe(true);
    expect(scheduler.schedule(id, 2_000)).toBe(true);
  });
});
