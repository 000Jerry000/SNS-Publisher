import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

export type Db = Database.Database;

/** Append only: entry N upgrades a database from user_version N to N + 1. */
const migrations: string[] = [
  `
  CREATE TABLE sessions (
    platform          TEXT PRIMARY KEY,
    status            TEXT NOT NULL,
    last_checked_at   INTEGER,
    last_confirmed_at INTEGER,
    last_error        TEXT
  );

  CREATE TABLE commands (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    platform    TEXT NOT NULL,
    type        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'pending',
    error       TEXT,
    created_at  INTEGER NOT NULL,
    started_at  INTEGER,
    finished_at INTEGER
  );
  CREATE UNIQUE INDEX commands_active
    ON commands (platform, type) WHERE status IN ('pending', 'running');

  CREATE TABLE execution_logs (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    at         INTEGER NOT NULL,
    level      TEXT NOT NULL,
    platform   TEXT,
    message    TEXT NOT NULL,
    screenshot TEXT
  );

  CREATE TABLE notifications (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    platform     TEXT NOT NULL,
    message      TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    dismissed_at INTEGER
  );

  CREATE TABLE worker_state (
    id            INTEGER PRIMARY KEY CHECK (id = 1),
    heartbeat_at  INTEGER NOT NULL,
    open_browsers TEXT NOT NULL
  );
  `,
  `
  CREATE TABLE credentials (
    platform      TEXT PRIMARY KEY,
    account_name  TEXT NOT NULL,
    sealed        BLOB NOT NULL,
    paused_reason TEXT
  );

  CREATE TABLE credential_key (
    id         INTEGER PRIMARY KEY CHECK (id = 1),
    public_key TEXT NOT NULL
  );

  CREATE TABLE posts (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    platform     TEXT NOT NULL,
    title        TEXT NOT NULL,
    body         TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'draft',
    scheduled_at INTEGER,
    url          TEXT,
    error        TEXT
  );

  CREATE TABLE publication_attempts (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id    INTEGER NOT NULL,
    at         INTEGER NOT NULL,
    kind       TEXT NOT NULL,
    url        TEXT,
    reason     TEXT,
    screenshot TEXT
  );
  `,
];

export function openDatabase(file: string): Db {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const db = new Database(file, { timeout: 5_000 });
  db.pragma("journal_mode = WAL");
  // The web server and the worker may both start on an old database; IMMEDIATE
  // makes the second one wait, then see that there is nothing left to do.
  db.transaction(() => {
    const version = db.pragma("user_version", { simple: true }) as number;
    for (const sql of migrations.slice(version)) db.exec(sql);
    db.pragma(`user_version = ${migrations.length}`);
  }).immediate();
  return db;
}
