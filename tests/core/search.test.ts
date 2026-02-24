import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createTestDb, type TestDb } from "../helpers/test-db.js";
import { GraphMemory } from "../../src/core/graph-memory.js";
import { coreMigrations, runMigrations } from "../../src/core/schema.js";

describe("Search", () => {
  let testDb: TestDb;
  let memory: GraphMemory;

  beforeEach(() => {
    testDb = createTestDb();
    memory = new GraphMemory({ adapter: testDb.adapter });
    memory.initialize();

    // Seed some data
    memory.addFact("f1", "Machine learning fundamentals", "value1");
    memory.addFact("f2", "Deep learning neural networks", "value2");
    memory.addFact("f3", "Database optimization techniques", "value3");
    memory.addSkill("s1", "Data pipeline builder", "Builds data pipelines");
    memory.addSkill("s2", "Neural network trainer", "Trains models");
  });

  afterEach(() => {
    testDb.close();
  });

  describe("FTS5 Search", () => {
    it("should find nodes by label text", () => {
      const results = memory.searchNodes("learning");
      expect(results.length).toBeGreaterThanOrEqual(1);
      expect(results.some((r) => r.id === "f1" || r.id === "f2")).toBe(true);
    });

    it("should find nodes across types", () => {
      const results = memory.searchNodes("neural");
      expect(results.length).toBeGreaterThanOrEqual(1);
    });

    it("should respect limit", () => {
      const results = memory.searchNodes("learning", 1);
      expect(results).toHaveLength(1);
    });

    it("should return empty for no matches", () => {
      const results = memory.searchNodes("zzzznonexistent");
      expect(results).toHaveLength(0);
    });
  });

  describe("LIKE Fallback", () => {
    it("should still find results when FTS is unavailable", () => {
      // Create a memory without FTS by running only migration 1
      const db2 = createTestDb({ skipMigrations: true });
      const noFts = coreMigrations.filter((m) => m.version === 1);
      runMigrations(db2.adapter, noFts);

      const mem2 = new GraphMemory({ adapter: db2.adapter });
      // Manually mark as initialized without FTS
      (mem2 as any).initialized = true;
      (mem2 as any).ftsAvailable = false;

      mem2.addFact("f1", "Machine learning", "v1");
      const results = mem2.searchNodes("learning");
      expect(results.length).toBeGreaterThanOrEqual(1);
      expect(results[0].id).toBe("f1");

      db2.close();
    });
  });
});
