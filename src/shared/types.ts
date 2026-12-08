/** Types safe to use in every process, including the browser UI. */

export const PLATFORMS = ["note", "x"] as const;
export type Platform = (typeof PLATFORMS)[number];

export const SESSION_STATUSES = ["unknown", "logged_out", "logged_in", "expired"] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];

export const COMMAND_TYPES = [
  "login.start",
  "login.auto",
  "session.check",
  "browser.open",
  "browser.close",
] as const;
export type CommandType = (typeof COMMAND_TYPES)[number];

export type CommandStatus = "pending" | "running" | "succeeded" | "failed";
export const POST_STATUSES = [
  "draft",
  "scheduled",
  "publishing",
  "verifying",
  /** It may be live, but there is no proof. Never published again without the user's say. */
  "needs_verification",
  "published",
  "failed",
] as const;
export type PostStatus = (typeof POST_STATUSES)[number];

export interface PostView {
  id: number;
  platform: Platform;
  title: string;
  body: string;
  status: PostStatus;
  scheduledAt: number | null;
  url: string | null;
  error: string | null;
}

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
  /** Whether the app can log in to this platform by itself. */
  supportsAutoLogin: boolean;
  /** Set once credentials are saved. The login name and password are never sent to the UI. */
  accountName: string | null;
  /** Why automatic login stopped trying, if it did. */
  autoLoginPaused: string | null;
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
  posts: PostView[];
  notifications: NotificationView[];
  logs: LogView[];
}
