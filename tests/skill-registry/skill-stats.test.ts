import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createTestDb, type TestDb } from "../helpers/test-db.js";
import { GraphMemory } from "../../src/core/graph-memory.js";
import { SkillRegistry } from "../../src/skill-registry/skill-registry.js";

describe("Skill Stats", () => {
  let testDb: TestDb;
  let memory: GraphMemory;
  let registry: SkillRegistry;

  beforeEach(() => {
    testDb = createTestDb();
    memory = new GraphMemory({ adapter: testDb.adapter });
    memory.initialize();
    registry = new SkillRegistry(memory, testDb.adapter);
    registry.initialize();

    // Register a skill
    registry.registerSkill({
      id: "skill:test",
      name: "Test Skill",
      description: "For testing",
      category: "test",
    });
  });

  afterEach(() => {
    testDb.close();
  });

  it("should record execution and update stats", () => {
    const episode = registry.recordExecution({
      skillId: "skill:test",
      outcome: "success",
      duration: 500,
    });

    expect(episode.type).toBe("episodic");
    expect(episode.data.outcome).toBe("success");

    const stats = registry.getSkillStats("skill:test");
    expect(stats).not.toBeNull();
    expect(stats!.executionCount).toBe(1);
    expect(stats!.successCount).toBe(1);
    expect(stats!.failureCount).toBe(0);
    expect(stats!.successRate).toBe(1.0);
    expect(stats!.avgDurationMs).toBe(500);
  });

  it("should accumulate stats over multiple executions", () => {
    registry.recordExecution({ skillId: "skill:test", outcome: "success", duration: 100 });
    registry.recordExecution({ skillId: "skill:test", outcome: "success", duration: 200 });
    registry.recordExecution({ skillId: "skill:test", outcome: "failure", duration: 300 });

    const stats = registry.getSkillStats("skill:test");
    expect(stats!.executionCount).toBe(3);
    expect(stats!.successCount).toBe(2);
    expect(stats!.failureCount).toBe(1);
    expect(stats!.avgDurationMs).toBe(200); // (100+200+300)/3
    expect(stats!.successRate).toBeCloseTo(0.6667, 3);
  });

  it("should return null for skill without stats", () => {
    expect(registry.getSkillStats("skill:no-stats")).toBeNull();
  });

  it("should get most used skills", () => {
    registry.registerSkill({ id: "skill:a", name: "A", description: "A", category: "test" });
    registry.registerSkill({ id: "skill:b", name: "B", description: "B", category: "test" });

    registry.recordExecution({ skillId: "skill:a", outcome: "success", duration: 100 });
    registry.recordExecution({ skillId: "skill:a", outcome: "success", duration: 100 });
    registry.recordExecution({ skillId: "skill:b", outcome: "success", duration: 100 });

    const mostUsed = registry.getMostUsedSkills(2);
    expect(mostUsed).toHaveLength(2);
    expect(mostUsed[0].skillId).toBe("skill:a");
    expect(mostUsed[0].executionCount).toBe(2);
  });

  it("should get most successful skills (min 3 executions)", () => {
    registry.registerSkill({ id: "skill:good", name: "Good", description: "d", category: "test" });
    registry.registerSkill({ id: "skill:bad", name: "Bad", description: "d", category: "test" });

    // skill:good — 3 successes
    for (let i = 0; i < 3; i++) {
      registry.recordExecution({ skillId: "skill:good", outcome: "success", duration: 100 });
    }

    // skill:bad — 3 failures
    for (let i = 0; i < 3; i++) {
      registry.recordExecution({ skillId: "skill:bad", outcome: "failure", duration: 100 });
    }

    const best = registry.getMostSuccessfulSkills(5);
    expect(best[0].skillId).toBe("skill:good");
    expect(best[0].successRate).toBe(1.0);
  });

  it("should connect execution episode to skill via edge", () => {
    registry.recordExecution({ skillId: "skill:test", outcome: "success", duration: 100 });

    const edges = memory.getEdges("skill:test", "inbound");
    const executionEdges = edges.filter((e) => e.relationship === "executed");
    expect(executionEdges).toHaveLength(1);
  });
});
