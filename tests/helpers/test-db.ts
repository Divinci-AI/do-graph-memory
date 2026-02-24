/**
 * Test helper: creates an in-memory better-sqlite3 adapter for tests.
 */

import Database from "better-sqlite3";
import { createBetterSqlite3Adapter } from "../../src/adapters/better-sqlite3.js";
import { runMigrations, coreMigrations } from "../../src/core/schema.js";
import type { SqlAdapter } from "../../src/adapters/types.js";

export interface TestDb {
  adapter: SqlAdapter;
  db: InstanceType<typeof Database>;
  close(): void;
}

/**
 * Create a fresh in-memory database with all core migrations applied.
 */
export function createTestDb(options?: { skipMigrations?: boolean }): TestDb {
  const db = new Database(":memory:");
  const adapter = createBetterSqlite3Adapter(db);

  if (!options?.skipMigrations) {
    runMigrations(adapter, coreMigrations);
  }

  return {
    adapter,
    db,
    close() {
      db.close();
    },
  };
}
