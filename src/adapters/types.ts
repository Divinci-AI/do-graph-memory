/**
 * SQL Adapter Interfaces
 *
 * Abstracts over Durable Object SQL and better-sqlite3 so the
 * graph memory can run in both Cloudflare Workers and Node.js.
 */

/** A single row returned by a SQL query. */
export type SqlRow = Record<string, string | number | ArrayBuffer | null>;

/**
 * Minimal SQL interface that both DO SQL and better-sqlite3 adapters implement.
 */
export interface SqlAdapter {
  /** Execute SQL and return rows (for SELECTs). Returns [] for writes. */
  exec(query: string, ...bindings: unknown[]): SqlRow[];

  /** Execute a write and return affected row count. */
  run(query: string, ...bindings: unknown[]): { changes: number };

  /** Synchronous transaction. Rolls back if callback throws. */
  transaction<T>(fn: () => T): T;
}

/**
 * Pluggable logger interface. Defaults to noopLogger (silent).
 */
export interface Logger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

/** Silent logger — the default. */
export const noopLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
};
