import { describe, it, expect, afterEach } from "vitest";
import Database from "better-sqlite3";
import { createBetterSqlite3Adapter } from "../../src/adapters/better-sqlite3.js";
import { createDurableObjectAdapter } from "../../src/adapters/durable-object.js";
import type { SqlAdapter } from "../../src/adapters/types.js";
import type { DurableObjectStorageLike } from "../../src/adapters/durable-object.js";

/**
 * Contract tests that both adapters must satisfy.
 * The DO adapter is tested with a mock that mimics DurableObjectStorage.
 */

function createMockDOStorage(): DurableObjectStorageLike & { close(): void } {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");

  return {
    sql: {
      exec(query: string, ...bindings: unknown[]) {
        const stmt = db.prepare(query);
        const firstWord = query.trimStart().split(/[\s(]/)[0].toUpperCase();
        if (["SELECT", "WITH", "PRAGMA", "EXPLAIN"].includes(firstWord)) {
          const rows = stmt.all(...bindings);
          return rows[Symbol.iterator]() as IterableIterator<Record<string, unknown>>;
        }
        stmt.run(...bindings);
        // Return empty iterator for writes
        return [][Symbol.iterator]() as IterableIterator<Record<string, unknown>>;
      },
    },
    transactionSync<T>(fn: () => T): T {
      const txn = db.transaction(fn);
      return txn();
    },
    close() {
      db.close();
    },
  };
}

describe("SqlAdapter Contract Tests", () => {
  const adapters: Array<{ name: string; create: () => { adapter: SqlAdapter; close: () => void } }> = [
    {
      name: "better-sqlite3",
      create() {
        const db = new Database(":memory:");
        return {
          adapter: createBetterSqlite3Adapter(db),
          close: () => db.close(),
        };
      },
    },
    {
      name: "durable-object (mock)",
      create() {
        const mock = createMockDOStorage();
        return {
          adapter: createDurableObjectAdapter(mock),
          close: () => mock.close(),
        };
      },
    },
  ];

  for (const { name, create } of adapters) {
    describe(name, () => {
      let adapter: SqlAdapter;
      let close: () => void;

      afterEach(() => {
        close?.();
      });

      function setup() {
        const result = create();
        adapter = result.adapter;
        close = result.close;
      }

      it("exec() returns rows for SELECT", () => {
        setup();
        adapter.exec("CREATE TABLE t (id TEXT)");
        adapter.exec("INSERT INTO t (id) VALUES (?)", "a");
        const rows = adapter.exec("SELECT * FROM t");
        expect(rows).toHaveLength(1);
        expect(rows[0].id).toBe("a");
      });

      it("exec() returns [] for INSERT", () => {
        setup();
        adapter.exec("CREATE TABLE t (id TEXT)");
        const result = adapter.exec("INSERT INTO t (id) VALUES (?)", "a");
        expect(result).toEqual([]);
      });

      it("run() returns changes count", () => {
        setup();
        adapter.exec("CREATE TABLE t (id TEXT)");
        adapter.exec("INSERT INTO t (id) VALUES (?)", "a");
        const result = adapter.run("DELETE FROM t WHERE id = ?", "a");
        expect(result.changes).toBe(1);
      });

      it("run() returns 0 for no matches", () => {
        setup();
        adapter.exec("CREATE TABLE t (id TEXT)");
        const result = adapter.run("DELETE FROM t WHERE id = ?", "nope");
        expect(result.changes).toBe(0);
      });

      it("transaction() commits on success", () => {
        setup();
        adapter.exec("CREATE TABLE t (id TEXT)");
        adapter.transaction(() => {
          adapter.exec("INSERT INTO t (id) VALUES (?)", "a");
          adapter.exec("INSERT INTO t (id) VALUES (?)", "b");
        });
        const rows = adapter.exec("SELECT * FROM t");
        expect(rows).toHaveLength(2);
      });

      it("transaction() rolls back on error", () => {
        setup();
        adapter.exec("CREATE TABLE t (id TEXT)");
        try {
          adapter.transaction(() => {
            adapter.exec("INSERT INTO t (id) VALUES (?)", "a");
            throw new Error("fail");
          });
        } catch {
          // expected
        }
        const rows = adapter.exec("SELECT * FROM t");
        expect(rows).toHaveLength(0);
      });
    });
  }
});
