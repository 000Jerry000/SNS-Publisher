/** Types safe to use in every process, including the browser UI. */

export const PLATFORMS = ["note", "x"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const SESSION_STATUSES = ["unknown", "logged_out", "logged_in", "expired"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const COMMAND_TYPES = [
  "login.start",
  "session.check",
  "browser.open",
  "browser.close",
] as const;
export type CommandType = (typeof COMMAND_TYPES)[number];

export type CommandStatus = "pending" | "running" | "succeeded" | "failed";
export type LogLevel = "info" | "warn" | "error";

/** What the UI may know about a session. Never add cookies, paths or profile data here. */
export interface SessionView {
  platform: Platform;
  label: string;
  status: SessionStatus;
  browserOpen: boolean;
  lastCheckedAt: number | null;
  lastConfirmedAt: number | null;
  /** Why the last check could not decide, if it could not. */
  lastError: string | null;
  activeCommand: CommandType | null;
}

export interface LogView {
  id: number;
  at: number;
  level: LogLevel;
  platform: Platform | null;
  message: string;
  hasScreenshot: boolean;
}

export interface NotificationView {
  id: number;
  platform: Platform;
  message: string;
  createdAt: number;
}

export interface StatusView {
  workerOnline: boolean;
  sessions: SessionView[];
  notifications: NotificationView[];
  logs: LogView[];
}
