import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/server/db/database";
import { createRepositories, type Repositories } from "@/server/db/repositories";
import { rejectForeignRequest } from "@/server/request-guard";
import { buildStatus } from "@/server/status";

let repositories: Repositories;
beforeEach(() => {
  repositories = createRepositories(openDatabase(":memory:"));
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
    expect(buildStatus(repositories, 2_000).sessions[0].browserOpen).toBe(true);
    const late = buildStatus(repositories, 60_000);
    expect(late.workerOnline).toBe(false);
    expect(late.sessions[0].browserOpen).toBe(false);
  });

  it("does not reveal where screenshots are", () => {
    repositories.logs.add({ level: "error", platform: "note", message: "m", screenshot: "secret.png" });
    const status = buildStatus(repositories);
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
