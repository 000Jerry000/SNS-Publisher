import os from "node:os";
import path from "node:path";

const root = process.cwd();

function numberFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${name} must be a non-negative number, got "${raw}"`);
  }
  return value;
}

export const config = {
  databasePath: path.join(root, "data", "sns-publisher.db"),
  workerLockPath: path.join(root, "data", "worker.lock"),
  screenshotsDir: path.join(root, "data", "screenshots"),
  profilesDir: path.join(root, "browser-profiles"),
  /** Outside the project, so a copy of the project folder cannot reveal saved passwords. */
  credentialKeyPath: path.join(os.homedir(), ".config", "sns-publisher", "credential-key.pem"),
  /** "chromium" is Playwright's own build; "chrome" uses the installed Google Chrome. */
  browserChannel: process.env.BROWSER_CHANNEL || "chromium",
  browserSandbox: process.env.BROWSER_SANDBOX !== "false",
  /** How often a logged-in session is re-checked. 0 turns automatic checks off. */
  sessionCheckIntervalMs: numberFromEnv("SESSION_CHECK_INTERVAL_HOURS", 12) * 3_600_000,
};

/** The worker writes a heartbeat every HEARTBEAT_MS and counts as offline after OFFLINE_AFTER_MS. */
export const HEARTBEAT_MS = 2_000;
export const OFFLINE_AFTER_MS = 10_000;
