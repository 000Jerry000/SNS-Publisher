import type { CommandStatus, CommandType, LogLevel, Platform, SessionStatus } from "@/shared/types";
import { CredentialRepository } from "../credentials";
import type { Db } from "./database";

export interface SessionRecord {
  platform: Platform;
  status: SessionStatus;
  lastCheckedAt: number | null;
  lastConfirmedAt: number | null;
  lastError: string | null;
}

export class SessionRepository {
  constructor(private readonly db: Db) {}

  get(platform: Platform): SessionRecord {
    const row = this.db
      .prepare(
        `SELECT platform, status, last_checked_at AS lastCheckedAt,
                last_confirmed_at AS lastConfirmedAt, last_error AS lastError
         FROM sessions WHERE platform = ?`,
      )
      .get(platform) as SessionRecord | undefined;
    return (
      row ?? { platform, status: "unknown", lastCheckedAt: null, lastConfirmedAt: null, lastError: null }
    );
  }

  save(record: SessionRecord): void {
    this.db
      .prepare(
        `INSERT INTO sessions (platform, status, last_checked_at, last_confirmed_at, last_error)
         VALUES (@platform, @status, @lastCheckedAt, @lastConfirmedAt, @lastError)
         ON CONFLICT (platform) DO UPDATE SET
           status = excluded.status, last_checked_at = excluded.last_checked_at,
           last_confirmed_at = excluded.last_confirmed_at, last_error = excluded.last_error`,
      )
      .run(record);
  }
}

export interface CommandRecord {
  id: number;
  platform: Platform;
  type: CommandType;
  status: CommandStatus;
  error: string | null;
}

const COMMAND_COLUMNS = "id, platform, type, status, error";

/** The only channel from the web server to the worker. */
export class CommandRepository {
  constructor(private readonly db: Db) {}

  /** Queues a command, or returns the identical one that is already waiting or running. */
  enqueue(platform: Platform, type: CommandType, now = Date.now()): CommandRecord {
    return this.db
      .transaction(() => {
        const active = this.db
          .prepare(
            `SELECT ${COMMAND_COLUMNS} FROM commands
             WHERE platform = ? AND type = ? AND status IN ('pending', 'running')`,
          )
          .get(platform, type) as CommandRecord | undefined;
        if (active) return active;
        return this.db
          .prepare(
            `INSERT INTO commands (platform, type, created_at) VALUES (?, ?, ?)
             RETURNING ${COMMAND_COLUMNS}`,
          )
          .get(platform, type, now) as CommandRecord;
      })
      .immediate();
  }

  claimNext(now = Date.now()): CommandRecord | undefined {
    return this.db
      .prepare(
        `UPDATE commands SET status = 'running', started_at = ?
         WHERE id = (SELECT id FROM commands WHERE status = 'pending' ORDER BY id LIMIT 1)
         RETURNING ${COMMAND_COLUMNS}`,
      )
      .get(now) as CommandRecord | undefined;
  }

  finish(id: number, error: string | null, now = Date.now()): void {
    this.db
      .prepare("UPDATE commands SET status = ?, error = ?, finished_at = ? WHERE id = ?")
      .run(error === null ? "succeeded" : "failed", error, now, id);
  }

  /** The command to show as in progress for a platform, if any. */
  active(platform: Platform): CommandRecord | undefined {
    return this.db
      .prepare(
        `SELECT ${COMMAND_COLUMNS} FROM commands
         WHERE platform = ? AND status IN ('pending', 'running') ORDER BY id LIMIT 1`,
      )
      .get(platform) as CommandRecord | undefined;
  }

  /** Fails whatever an earlier worker left behind, so old clicks never run by surprise. */
  failAbandoned(now = Date.now()): number {
    return this.db
      .prepare(
        `UPDATE commands SET status = 'failed', error = 'The worker stopped first', finished_at = ?
         WHERE status IN ('pending', 'running')`,
      )
      .run(now).changes;
  }
}

export interface LogEntry {
  level: LogLevel;
  platform: Platform | null;
  message: string;
  screenshot?: string | null;
}

export interface LogRecord extends LogEntry {
  id: number;
  at: number;
  screenshot: string | null;
}

export class LogRepository {
  constructor(private readonly db: Db) {}

  add(entry: LogEntry, now = Date.now()): void {
    this.db
      .prepare(
        `INSERT INTO execution_logs (at, level, platform, message, screenshot)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(now, entry.level, entry.platform, entry.message, entry.screenshot ?? null);
  }

  recent(limit: number): LogRecord[] {
    return this.db
      .prepare(
        `SELECT id, at, level, platform, message, screenshot
         FROM execution_logs ORDER BY id DESC LIMIT ?`,
      )
      .all(limit) as LogRecord[];
  }
}

export interface NotificationRecord {
  id: number;
  platform: Platform;
  message: string;
  createdAt: number;
}

export class NotificationRepository {
  constructor(private readonly db: Db) {}

  add(platform: Platform, message: string, now = Date.now()): void {
    this.db
      .prepare("INSERT INTO notifications (platform, message, created_at) VALUES (?, ?, ?)")
      .run(platform, message, now);
  }

  open(): NotificationRecord[] {
    return this.db
      .prepare(
        `SELECT id, platform, message, created_at AS createdAt
         FROM notifications WHERE dismissed_at IS NULL ORDER BY id DESC`,
      )
      .all() as NotificationRecord[];
  }

  dismiss(id: number, now = Date.now()): void {
    this.db
      .prepare("UPDATE notifications SET dismissed_at = ? WHERE id = ? AND dismissed_at IS NULL")
      .run(now, id);
  }

  dismissAll(platform: Platform, now = Date.now()): void {
    this.db
      .prepare("UPDATE notifications SET dismissed_at = ? WHERE platform = ? AND dismissed_at IS NULL")
      .run(now, platform);
  }
}

export class WorkerStateRepository {
  constructor(private readonly db: Db) {}

  beat(openBrowsers: Platform[], now = Date.now()): void {
    this.db
      .prepare(
        `INSERT INTO worker_state (id, heartbeat_at, open_browsers) VALUES (1, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           heartbeat_at = excluded.heartbeat_at, open_browsers = excluded.open_browsers`,
      )
      .run(now, JSON.stringify(openBrowsers));
  }

  clear(): void {
    this.db.prepare("DELETE FROM worker_state").run();
  }

  get(): { heartbeatAt: number; openBrowsers: Platform[] } | undefined {
    const row = this.db.prepare("SELECT heartbeat_at, open_browsers FROM worker_state").get() as
      | { heartbeat_at: number; open_browsers: string }
      | undefined;
    return row && { heartbeatAt: row.heartbeat_at, openBrowsers: JSON.parse(row.open_browsers) };
  }
}

export function createRepositories(db: Db) {
  return {
    sessions: new SessionRepository(db),
    commands: new CommandRepository(db),
    logs: new LogRepository(db),
    notifications: new NotificationRepository(db),
    worker: new WorkerStateRepository(db),
    credentials: new CredentialRepository(db),
  };
}

export type Repositories = ReturnType<typeof createRepositories>;
