/**
 * Durable Object SQL Adapter
 *
 * Wraps the Durable Object Storage SQL API to satisfy SqlAdapter.
 * Uses a structural interface so there's no hard dependency on @cloudflare/workers-types.
 */

import type { SqlAdapter, SqlRow } from "./types.js";

/**
 * Structural interface matching the relevant subset of DurableObjectStorage.
 * Consumers can pass `ctx.storage` without importing Cloudflare types.
 */
export interface DurableObjectStorageLike {
  sql: {
    exec(query: string, ...bindings: unknown[]): Iterable<Record<string, unknown>>;
  };
  transactionSync<T>(closure: () => T): T;
}

/**
 * Create a SqlAdapter from a Durable Object storage handle.
 */
export function createDurableObjectAdapter(storage: DurableObjectStorageLike): SqlAdapter {
  const { sql } = storage;

  return {
    exec(query: string, ...bindings: unknown[]): SqlRow[] {
      const cursor = sql.exec(query, ...bindings);
      return [...cursor] as SqlRow[];
    },

    run(query: string, ...bindings: unknown[]): { changes: number } {
      // Wrap in transaction to ensure changes() reads the correct value atomically
      return storage.transactionSync(() => {
        sql.exec(query, ...bindings);
        const changesResult = sql.exec("SELECT changes() as count");
        const row = [...changesResult][0];
        return { changes: (row?.count as number) ?? 0 };
      });
    },

    transaction<T>(fn: () => T): T {
      return storage.transactionSync(fn);
    },
  };
}
