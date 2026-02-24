/**
 * better-sqlite3 Adapter
 *
 * Wraps better-sqlite3 to satisfy the SqlAdapter interface.
 * Enables foreign keys and WAL mode by default.
 */

import type { SqlAdapter, SqlRow } from "./types.js";

/** Re-export the minimal shape we need from better-sqlite3 so callers don't need the types package. */
export interface BetterSqlite3Database {
  pragma(source: string): unknown;
  prepare(source: string): {
    all(...params: unknown[]): Record<string, unknown>[];
    run(...params: unknown[]): { changes: number };
  };
  transaction<T>(fn: () => T): () => T;
  close(): void;
}

/** Read-producing SQL keywords. */
const READ_KEYWORDS = new Set(["SELECT", "PRAGMA", "EXPLAIN"]);

/** DML keywords that indicate a write even inside a CTE. */
const DML_KEYWORDS = /\b(INSERT|UPDATE|DELETE|REPLACE)\b/i;

/**
 * Detect if a query is a read or write.
 * Handles WITH (CTE) that may wrap an INSERT/UPDATE/DELETE.
 */
function isReadQuery(query: string): boolean {
  const firstWord = query.trimStart().split(/[\s(]/)[0].toUpperCase();
  if (READ_KEYWORDS.has(firstWord)) return true;
  // WITH ... SELECT is a read, but WITH ... INSERT/UPDATE/DELETE is a write
  if (firstWord === "WITH") {
    return !DML_KEYWORDS.test(query);
  }
  return false;
}

/**
 * Create a SqlAdapter from a better-sqlite3 Database instance.
 */
export function createBetterSqlite3Adapter(db: BetterSqlite3Database): SqlAdapter {
  // Enable foreign keys and WAL mode
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");

  return {
    exec(query: string, ...bindings: unknown[]): SqlRow[] {
      if (isReadQuery(query)) {
        const stmt = db.prepare(query);
        return stmt.all(...bindings) as SqlRow[];
      }
      const stmt = db.prepare(query);
      stmt.run(...bindings);
      return [];
    },

    run(query: string, ...bindings: unknown[]): { changes: number } {
      const stmt = db.prepare(query);
      const result = stmt.run(...bindings);
      return { changes: result.changes };
    },

    transaction<T>(fn: () => T): T {
      const wrapped = db.transaction(fn);
      return wrapped();
    },
  };
}

/**
 * Detect whether the linked SQLite build supports FTS5.
 * Useful for deciding whether to create FTS5 virtual tables.
 */
export function hasFts5(db: BetterSqlite3Database): boolean {
  try {
    db.prepare("CREATE VIRTUAL TABLE IF NOT EXISTS _fts5_test USING fts5(content)").run();
    db.prepare("DROP TABLE IF EXISTS _fts5_test").run();
    return true;
  } catch {
    return false;
  }
}
