import { BrowserManager, ProcessLock } from "@/modules/browser-manager";
import { NoteBrowserPublisher } from "@/modules/note-browser-publisher";
import { PostManager } from "@/modules/post-manager";
import { PublicationHistory } from "@/modules/publication-history";
import { Scheduler } from "@/modules/scheduler";
import { SessionManager } from "@/modules/session-manager";
import { platforms } from "@/platforms";
import { config } from "@/server/config";
import { CredentialReader } from "@/server/credentials";
import { openDatabase } from "@/server/db/database";
import { createRepositories } from "@/server/db/repositories";
import { PLATFORMS } from "@/shared/types";
import { Worker } from "./worker";

async function main(): Promise<void> {
  const lock = ProcessLock.tryAcquire(config.workerLockPath);
  if (!lock) {
    console.error("Another SNS Publisher worker is already running.");
    process.exitCode = 1;
    return;
  }

  const db = openDatabase(config.databasePath);
  const repositories = createRepositories(db);
  const credentials = new CredentialReader(repositories.credentials, config.credentialKeyPath);
  const posts = new PostManager(db);
  const browser = new BrowserManager({
    profilesDir: config.profilesDir,
    screenshotsDir: config.screenshotsDir,
    scriptable: PLATFORMS.filter((platform) => platforms[platform].scriptable),
    channel: config.browserChannel,
    sandbox: config.browserSandbox,
  });
  const sessions = new SessionManager({
    browser,
    platforms,
    store: repositories.sessions,
    notifier: repositories.notifications,
    credentials: {
      read: (platform) => credentials.read(platform),
      isPaused: (platform) => Boolean(repositories.credentials.info(platform)?.pausedReason),
      setPaused: (platform, reason) => repositories.credentials.setPaused(platform, reason),
    },
    log: (entry) => repositories.logs.add(entry),
  });
  const worker = new Worker({
    repositories,
    browser,
    sessions,
    posts,
    scheduler: new Scheduler(db),
    history: new PublicationHistory(db),
    notePublisher: new NoteBrowserPublisher({
      browser,
      onBeforeSubmit: (postId, url) => posts.setUrl(postId, url),
    }),
    sessionCheckIntervalMs: config.sessionCheckIntervalMs,
  });

  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.on(signal, () => worker.stop());
  }
  console.log("SNS Publisher worker is running. Press Ctrl+C to stop it.");
  try {
    await worker.run();
  } finally {
    db.close();
    lock.release();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
