import { platforms } from "@/platforms";
import { PLATFORMS, type StatusView } from "@/shared/types";
import { OFFLINE_AFTER_MS } from "./config";
import type { Repositories } from "./db/repositories";

export function isWorkerOnline(repositories: Repositories, now = Date.now()): boolean {
  const state = repositories.worker.get();
  return state !== undefined && now - state.heartbeatAt < OFFLINE_AFTER_MS;
}

/** Everything the dashboard shows. Fields are picked one by one so nothing leaks by default. */
export function buildStatus(repositories: Repositories, now = Date.now()): StatusView {
  const workerOnline = isWorkerOnline(repositories, now);
  const openBrowsers = workerOnline ? (repositories.worker.get()?.openBrowsers ?? []) : [];
  return {
    workerOnline,
    sessions: PLATFORMS.map((platform) => {
      const session = repositories.sessions.get(platform);
      return {
        platform,
        label: platforms[platform].label,
        status: session.status,
        browserOpen: openBrowsers.includes(platform),
        lastCheckedAt: session.lastCheckedAt,
        lastConfirmedAt: session.lastConfirmedAt,
        lastError: session.lastError,
        activeCommand: workerOnline ? (repositories.commands.active(platform)?.type ?? null) : null,
      };
    }),
    notifications: repositories.notifications
      .open()
      .map(({ id, platform, message, createdAt }) => ({ id, platform, message, createdAt })),
    logs: repositories.logs.recent(30).map(({ id, at, level, platform, message, screenshot }) => ({
      id,
      at,
      level,
      platform,
      message,
      hasScreenshot: screenshot !== null,
    })),
  };
}
