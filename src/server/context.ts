import { config } from "./config";
import { openDatabase } from "./db/database";
import { createRepositories, type Repositories } from "./db/repositories";

// Kept on globalThis so that hot reloading does not open a new connection each time.
const cache = globalThis as { snsPublisherRepositories?: Repositories };

export function getRepositories(): Repositories {
  return (cache.snsPublisherRepositories ??= createRepositories(openDatabase(config.databasePath)));
}
