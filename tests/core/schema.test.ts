import { describe, it, expect, afterEach } from "vitest";
import { createTestDb, type TestDb } from "../helpers/test-db.js";
import {
  getCurrentVersion,
  runMigrations,
  rollbackMigration,
  tableExists,
  listTables,
  getNodeCounts,
  getEdgeCounts,
  cleanupExpiredNodes,
  coreMigrations,
  hasFtsTable,
} from "../../src/core/schema.js";

describe("Schema / Migrations", () => {
  let testDb: TestDb;

  afterEach(() => {
    testDb?.close();
  });

  it("should apply all core migrations", () => {
    testDb = createTestDb();
    const version = getCurrentVersion(testDb.adapter);
    expect(version).toBeGreaterThanOrEqual(1);
    expect(tableExists(testDb.adapter, "nodes")).toBe(true);
    expect(tableExists(testDb.adapter, "edges")).toBe(true);
    expect(tableExists(testDb.adapter, "schema_history")).toBe(true);
  });

  it("should be idempotent", () => {
    testDb = createTestDb();
    const first = getCurrentVersion(testDb.adapter);
    const result = runMigrations(testDb.adapter, coreMigrations);
    expect(result.applied).toHaveLength(0);
    expect(result.current).toBe(first);
  });

  it("should skip already-applied migrations", () => {
    testDb = createTestDb({ skipMigrations: true });
    const r1 = runMigrations(testDb.adapter, coreMigrations);
    expect(r1.applied.length).toBeGreaterThan(0);
    const r2 = runMigrations(testDb.adapter, coreMigrations);
    expect(r2.applied).toHaveLength(0);
  });

  it("should rollback a migration with down statements", () => {
    testDb = createTestDb();
    // Rollback migration 3 (views)
    const success = rollbackMigration(testDb.adapter, 3, coreMigrations);
    expect(success).toBe(true);
    const version = getCurrentVersion(testDb.adapter);
    // Should still have v2 or v1 depending on FTS5 availability
    expect(version).toBeLessThan(3);
  });

  it("should list tables", () => {
    testDb = createTestDb();
    const tables = listTables(testDb.adapter);
    expect(tables).toContain("nodes");
    expect(tables).toContain("edges");
    expect(tables).toContain("schema_history");
  });

  it("should return empty counts for empty database", () => {
    testDb = createTestDb();
    expect(getNodeCounts(testDb.adapter)).toEqual({});
    expect(getEdgeCounts(testDb.adapter)).toEqual({});
  });

  it("should clean up expired nodes", () => {
    testDb = createTestDb();
    const { adapter } = testDb;

    // Insert an expired node
    adapter.exec(
      `INSERT INTO nodes (id, type, subtype, label, data, created_at, updated_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      "expired-1", "working", "context", "Old context", "{}", Date.now() - 10000, Date.now() - 10000, Date.now() - 5000
    );

    // Insert a non-expired node
    adapter.exec(
      `INSERT INTO nodes (id, type, subtype, label, data, created_at, updated_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      "active-1", "working", "context", "Active context", "{}", Date.now(), Date.now(), Date.now() + 60000
    );

    const cleaned = cleanupExpiredNodes(adapter);
    expect(cleaned).toBe(1);

    const remaining = adapter.exec("SELECT COUNT(*) as count FROM nodes");
    expect(remaining[0]?.count).toBe(1);
  });

  it("should detect FTS table availability", () => {
    testDb = createTestDb();
    // FTS5 is available in better-sqlite3 by default, so this should be true
    const hasFts = hasFtsTable(testDb.adapter);
    expect(hasFts).toBe(true);
  });
});
