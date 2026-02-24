import { describe, it, expect, afterEach } from "vitest";
import Database from "better-sqlite3";
import { createBetterSqlite3Adapter, hasFts5 } from "../../src/adapters/better-sqlite3.js";
import type { SqlAdapter } from "../../src/adapters/types.js";

describe("better-sqlite3 Adapter", () => {
  let db: InstanceType<typeof Database>;
  let adapter: SqlAdapter;

  afterEach(() => {
    db?.close();
  });

  function setup() {
    db = new Database(":memory:");
    adapter = createBetterSqlite3Adapter(db);
  }

  it("should create adapter from database", () => {
    setup();
    expect(adapter).toBeDefined();
    expect(adapter.exec).toBeTypeOf("function");
    expect(adapter.run).toBeTypeOf("function");
    expect(adapter.transaction).toBeTypeOf("function");
  });

  it("should execute DDL and DML", () => {
    setup();
    adapter.exec("CREATE TABLE test (id TEXT PRIMARY KEY, value TEXT)");
    adapter.exec("INSERT INTO test (id, value) VALUES (?, ?)", "1", "hello");

    const rows = adapter.exec("SELECT * FROM test");
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("1");
    expect(rows[0].value).toBe("hello");
  });

  it("should return changes count from run()", () => {
    setup();
    adapter.exec("CREATE TABLE test (id TEXT PRIMARY KEY, value TEXT)");
    adapter.exec("INSERT INTO test (id, value) VALUES (?, ?)", "1", "a");
    adapter.exec("INSERT INTO test (id, value) VALUES (?, ?)", "2", "b");

    const result = adapter.run("DELETE FROM test WHERE id = ?", "1");
    expect(result.changes).toBe(1);
  });

  it("should return 0 changes when nothing deleted", () => {
    setup();
    adapter.exec("CREATE TABLE test (id TEXT PRIMARY KEY)");
    const result = adapter.run("DELETE FROM test WHERE id = ?", "nope");
    expect(result.changes).toBe(0);
  });

  it("should support transactions", () => {
    setup();
    adapter.exec("CREATE TABLE test (id TEXT PRIMARY KEY)");

    adapter.transaction(() => {
      adapter.exec("INSERT INTO test (id) VALUES (?)", "a");
      adapter.exec("INSERT INTO test (id) VALUES (?)", "b");
    });

    const rows = adapter.exec("SELECT * FROM test");
    expect(rows).toHaveLength(2);
  });

  it("should rollback transaction on error", () => {
    setup();
    adapter.exec("CREATE TABLE test (id TEXT PRIMARY KEY)");

    try {
      adapter.transaction(() => {
        adapter.exec("INSERT INTO test (id) VALUES (?)", "a");
        throw new Error("rollback!");
      });
    } catch {
      // expected
    }

    const rows = adapter.exec("SELECT * FROM test");
    expect(rows).toHaveLength(0);
  });

  it("should enable foreign keys", () => {
    setup();
    adapter.exec("CREATE TABLE parent (id TEXT PRIMARY KEY)");
    adapter.exec(
      "CREATE TABLE child (id TEXT PRIMARY KEY, parent_id TEXT REFERENCES parent(id))"
    );

    expect(() =>
      adapter.exec("INSERT INTO child (id, parent_id) VALUES (?, ?)", "c1", "nonexistent")
    ).toThrow();
  });

  it("should detect FTS5 support", () => {
    db = new Database(":memory:");
    expect(hasFts5(db)).toBe(true);
  });

  it("should return [] for write queries via exec()", () => {
    setup();
    adapter.exec("CREATE TABLE test (id TEXT PRIMARY KEY)");
    const result = adapter.exec("INSERT INTO test (id) VALUES (?)", "1");
    expect(result).toEqual([]);
  });

  it("should detect WITH...INSERT as a write (CTE write)", () => {
    setup();
    adapter.exec("CREATE TABLE test (id TEXT PRIMARY KEY, value TEXT)");

    // WITH ... SELECT is a read (returns rows)
    const readResult = adapter.exec("WITH cte AS (SELECT 1 as n) SELECT * FROM cte");
    expect(readResult).toHaveLength(1);

    // WITH ... INSERT is a write (returns [])
    const writeResult = adapter.exec(
      "WITH cte(id, value) AS (VALUES ('w1', 'hello')) INSERT INTO test SELECT * FROM cte"
    );
    expect(writeResult).toEqual([]);

    // Verify the write happened
    const rows = adapter.exec("SELECT * FROM test");
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe("w1");
  });
});
