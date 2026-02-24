import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createTestDb, type TestDb } from "../helpers/test-db.js";
import { GraphMemory } from "../../src/core/graph-memory.js";
import { SkillRegistry } from "../../src/skill-registry/skill-registry.js";
import type { SkillDefinition } from "../../src/skill-registry/types.js";

describe("SkillRegistry", () => {
  let testDb: TestDb;
  let memory: GraphMemory;
  let registry: SkillRegistry;

  const sampleSkill: SkillDefinition = {
    id: "skill:test-skill",
    name: "Test Skill",
    description: "A test skill for testing",
    category: "test",
    capabilities: ["testing"],
    isGlobal: false,
    source: "local",
    version: 1,
  };

  beforeEach(() => {
    testDb = createTestDb();
    memory = new GraphMemory({ adapter: testDb.adapter });
    memory.initialize();
    registry = new SkillRegistry(memory, testDb.adapter);
    registry.initialize();
  });

  afterEach(() => {
    testDb.close();
  });

  // ===========================================================================
  // CRUD
  // ===========================================================================

  describe("CRUD", () => {
    it("should register a skill", () => {
      const skill = registry.registerSkill(sampleSkill);
      expect(skill.id).toBe("skill:test-skill");
      expect(skill.label).toBe("Test Skill");
      expect(skill.data.description).toBe("A test skill for testing");
    });

    it("should get a skill by ID", () => {
      registry.registerSkill(sampleSkill);
      const skill = registry.getSkill("skill:test-skill");
      expect(skill).not.toBeNull();
      expect(skill!.label).toBe("Test Skill");
    });

    it("should check if a skill exists", () => {
      registry.registerSkill(sampleSkill);
      expect(registry.hasSkill("skill:test-skill")).toBe(true);
      expect(registry.hasSkill("skill:nope")).toBe(false);
    });

    it("should update a skill", () => {
      registry.registerSkill(sampleSkill);
      const updated = registry.updateSkill("skill:test-skill", {
        name: "Updated Skill",
        description: "Updated description",
      });

      expect(updated).not.toBeNull();
      expect(updated!.label).toBe("Updated Skill");
      expect(updated!.data.description).toBe("Updated description");
      expect(updated!.data.version).toBe(2); // auto-incremented
    });

    it("should return null when updating non-existent skill", () => {
      expect(registry.updateSkill("nope", { name: "x" })).toBeNull();
    });

    it("should delete a skill", () => {
      registry.registerSkill(sampleSkill);
      expect(registry.deleteSkill("skill:test-skill")).toBe(true);
      expect(registry.getSkill("skill:test-skill")).toBeNull();
    });
  });

  // ===========================================================================
  // Search
  // ===========================================================================

  describe("Search", () => {
    beforeEach(() => {
      registry.registerSkill({
        ...sampleSkill,
        id: "skill:data-pipeline",
        name: "Data Pipeline Builder",
        category: "data",
        capabilities: ["data-read", "data-write"],
      });
      registry.registerSkill({
        ...sampleSkill,
        id: "skill:model-trainer",
        name: "Model Trainer",
        category: "ml",
        capabilities: ["model-train", "data-read"],
      });
      registry.registerSkill({
        ...sampleSkill,
        id: "skill:data-validator",
        name: "Data Validator",
        category: "data",
        capabilities: ["data-read", "validation"],
        isGlobal: true,
      });
    });

    it("should search skills by query text", () => {
      const results = registry.searchSkills("data");
      expect(results.length).toBeGreaterThanOrEqual(1);
    });

    it("should search by category", () => {
      const dataSkills = registry.searchByCategory("data");
      expect(dataSkills).toHaveLength(2);
    });

    it("should search by capabilities", () => {
      const readSkills = registry.searchByCapabilities(["data-read"]);
      expect(readSkills.length).toBeGreaterThanOrEqual(2);
    });

    it("should list all skills", () => {
      const all = registry.listSkills();
      expect(all).toHaveLength(3);
    });

    it("should get global skills", () => {
      const globals = registry.getGlobalSkills();
      expect(globals).toHaveLength(1);
      expect(globals[0].id).toBe("skill:data-validator");
    });
  });

  // ===========================================================================
  // Relationships
  // ===========================================================================

  describe("Relationships", () => {
    it("should add and get dependencies", () => {
      registry.registerSkill({
        ...sampleSkill,
        id: "skill:a",
        name: "Skill A",
      });
      registry.registerSkill({
        ...sampleSkill,
        id: "skill:b",
        name: "Skill B",
      });

      registry.addDependency("skill:a", "skill:b");

      const deps = registry.getDependencies("skill:a");
      expect(deps).toHaveLength(1);
      expect(deps[0].id).toBe("skill:b");

      const dependents = registry.getDependents("skill:b");
      expect(dependents).toHaveLength(1);
      expect(dependents[0].id).toBe("skill:a");
    });
  });

  // ===========================================================================
  // External Skill Cache
  // ===========================================================================

  describe("External Cache", () => {
    it("should cache an external skill", () => {
      const cached = registry.cacheExternalSkill("ext-123", {
        ...sampleSkill,
        id: "ext-123",
        source: "api",
      });

      expect(cached.id).toBe("cached:ext-123");
    });

    it("should retrieve cached skill by external ID", () => {
      registry.cacheExternalSkill("ext-456", {
        ...sampleSkill,
        id: "ext-456",
      });

      const found = registry.getCachedSkill("ext-456");
      expect(found).not.toBeNull();
      expect(found!.id).toBe("cached:ext-456");
    });

    it("should return existing cached skill on duplicate cache", () => {
      const first = registry.cacheExternalSkill("ext-789", {
        ...sampleSkill,
        id: "ext-789",
      });
      const second = registry.cacheExternalSkill("ext-789", {
        ...sampleSkill,
        id: "ext-789",
        name: "Different name",
      });

      expect(first.id).toBe(second.id);
      expect(second.label).toBe("Test Skill"); // Original name preserved
    });
  });
});
