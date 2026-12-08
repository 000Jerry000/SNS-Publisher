import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

/**
 * A lock that at most one holder on this machine can have.
 *
 * It is an exclusive SQLite transaction on a small file, so the operating system
 * drops it when the holder exits, even after a crash. There are no stale lock
 * files to detect or clean up.
 */
export class ProcessLock {
  private constructor(private db: Database.Database | null) {}

  /** Returns null when someone else holds the lock. */
  static tryAcquire(file: string): ProcessLock | null {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const db = new Database(file, { timeout: 0 });
    try {
      db.exec("BEGIN EXCLUSIVE");
      return new ProcessLock(db);
    } catch (error) {
      db.close();
      if ((error as { code?: string }).code?.startsWith("SQLITE_BUSY")) return null;
      throw error;
    }
  }

  release(): void {
    this.db?.close();
    this.db = null;
  }
}
