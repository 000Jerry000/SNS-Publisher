import { PostManager } from "@/modules/post-manager";
import { Scheduler } from "@/modules/scheduler";
import { config } from "./config";
import { openDatabase } from "./db/database";
import { createRepositories } from "./db/repositories";

function createContext() {
  const db = openDatabase(config.databasePath);
  return {
    repositories: createRepositories(db),
    posts: new PostManager(db),
    scheduler: new Scheduler(db),
  };
}

// Kept on globalThis so that hot reloading does not open a new connection each time.
const cache = globalThis as { snsPublisherContext?: ReturnType<typeof createContext> };

export function getContext() {
  return (cache.snsPublisherContext ??= createContext());
}
