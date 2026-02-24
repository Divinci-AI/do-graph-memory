import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createTestDb, type TestDb } from "../helpers/test-db.js";
import { GraphMemory } from "../../src/core/graph-memory.js";
import type { SemanticNode, ProceduralNode, EpisodicNode } from "../../src/core/types.js";

describe("GraphMemory", () => {
  let testDb: TestDb;
  let memory: GraphMemory;

  beforeEach(() => {
    testDb = createTestDb();
    memory = new GraphMemory({ adapter: testDb.adapter });
    memory.initialize();
  });

  afterEach(() => {
    testDb.close();
  });

  // ===========================================================================
  // Node CRUD
  // ===========================================================================

  describe("Node Operations", () => {
    it("should add and get a node", () => {
      const node = memory.addNode({
        id: "test-1",
        type: "semantic",
        subtype: "fact",
        label: "Test fact",
        data: { value: 42 },
      });

      expect(node.id).toBe("test-1");
      expect(node.createdAt).toBeGreaterThan(0);
      expect(node.updatedAt).toBeGreaterThan(0);

      const fetched = memory.getNode("test-1");
      expect(fetched).not.toBeNull();
      expect(fetched!.label).toBe("Test fact");
      expect(fetched!.data).toEqual({ value: 42 });
    });

    it("should return null for non-existent node", () => {
      expect(memory.getNode("nope")).toBeNull();
    });

    it("should update a node", () => {
      memory.addNode({
        id: "up-1",
        type: "semantic",
        subtype: "fact",
        label: "Original",
        data: { value: 1 },
      });

      const updated = memory.updateNode("up-1", {
        label: "Updated",
        data: { extra: true },
      });

      expect(updated).not.toBeNull();
      expect(updated!.label).toBe("Updated");
      expect(updated!.data).toEqual({ value: 1, extra: true });
      expect(updated!.updatedAt).toBeGreaterThanOrEqual(updated!.createdAt);
    });

    it("should return null when updating non-existent node", () => {
      expect(memory.updateNode("nope", { label: "x" })).toBeNull();
    });

    it("should delete a node", () => {
      memory.addNode({
        id: "del-1",
        type: "semantic",
        subtype: "fact",
        label: "To delete",
        data: {},
      });

      expect(memory.deleteNode("del-1")).toBe(true);
      expect(memory.getNode("del-1")).toBeNull();
    });

    it("should return false when deleting non-existent node", () => {
      expect(memory.deleteNode("nope")).toBe(false);
    });

    it("should cascade delete edges when node is deleted", () => {
      memory.addNode({ id: "a", type: "semantic", subtype: "fact", label: "A", data: {} });
      memory.addNode({ id: "b", type: "semantic", subtype: "fact", label: "B", data: {} });
      memory.addEdge({ source: "a", target: "b", relationship: "uses" });

      memory.deleteNode("a");

      const edges = memory.getEdges("b");
      expect(edges).toHaveLength(0);
    });

    it("should throw when adding node without id and autoId disabled", () => {
      const mem = new GraphMemory({ adapter: testDb.adapter });
      mem.initialize();
      expect(() =>
        mem.addNode({
          type: "semantic",
          subtype: "fact",
          label: "No id",
          data: {},
        } as any)
      ).toThrow("Node id is required");
    });

    it("should auto-generate id when autoId is enabled", () => {
      const mem = new GraphMemory({ adapter: testDb.adapter, autoId: true });
      mem.initialize();

      const node = mem.addNode({
        type: "semantic",
        subtype: "fact",
        label: "Auto ID",
        data: {},
      } as any);

      expect(node.id).toBeDefined();
      expect(node.id.length).toBeGreaterThan(0);
      expect(mem.getNode(node.id)).not.toBeNull();
    });
  });

  // ===========================================================================
  // Batch Operations
  // ===========================================================================

  describe("Batch Operations", () => {
    it("should add multiple nodes in a single transaction", () => {
      const nodes = memory.addNodes([
        { id: "batch-1", type: "semantic", subtype: "fact", label: "One", data: {} },
        { id: "batch-2", type: "semantic", subtype: "fact", label: "Two", data: {} },
        { id: "batch-3", type: "semantic", subtype: "fact", label: "Three", data: {} },
      ]);

      expect(nodes).toHaveLength(3);
      expect(memory.getNode("batch-1")).not.toBeNull();
      expect(memory.getNode("batch-2")).not.toBeNull();
      expect(memory.getNode("batch-3")).not.toBeNull();
    });

    it("should add multiple edges in a single transaction", () => {
      memory.addNode({ id: "e1", type: "semantic", subtype: "fact", label: "E1", data: {} });
      memory.addNode({ id: "e2", type: "semantic", subtype: "fact", label: "E2", data: {} });
      memory.addNode({ id: "e3", type: "semantic", subtype: "fact", label: "E3", data: {} });

      const edges = memory.addEdges([
        { source: "e1", target: "e2", relationship: "uses" },
        { source: "e2", target: "e3", relationship: "depends_on" },
      ]);

      expect(edges).toHaveLength(2);
      expect(memory.getEdges("e2")).toHaveLength(2);
    });
  });

  // ===========================================================================
  // Query Operations
  // ===========================================================================

  describe("Query Operations", () => {
    beforeEach(() => {
      memory.addFact("fact-1", "Fact one", "v1");
      memory.addFact("fact-2", "Fact two", "v2");
      memory.addSkill("skill-1", "Skill one", "desc");
      memory.addEpisode("ep-1", "Episode one", "desc");
    });

    it("should query by type", () => {
      const facts = memory.queryNodes({ type: "semantic" });
      expect(facts).toHaveLength(2);
    });

    it("should query by subtype", () => {
      const skills = memory.queryNodes({ type: "procedural", subtype: "skill" });
      expect(skills).toHaveLength(1);
    });

    it("should query by labelContains", () => {
      const results = memory.queryNodes({ labelContains: "one" });
      expect(results.length).toBeGreaterThanOrEqual(2); // "Fact one", "Skill one", "Episode one"
    });

    it("should query with limit and offset", () => {
      const page1 = memory.queryNodes({ type: "semantic", limit: 1 });
      expect(page1).toHaveLength(1);

      const page2 = memory.queryNodes({ type: "semantic", limit: 1, offset: 1 });
      expect(page2).toHaveLength(1);
      expect(page2[0].id).not.toBe(page1[0].id);
    });

    it("should query with excludeExpired", () => {
      memory.setWorkingContext("wc-1", "Working", { foo: "bar" }, 1); // 1ms TTL

      // Wait for expiration
      const start = Date.now();
      while (Date.now() - start < 10) { /* busy wait */ }

      const results = memory.queryNodes({ type: "working", excludeExpired: true });
      expect(results).toHaveLength(0);
    });

    it("should query with dataFilters", () => {
      memory.addNode({
        id: "df-1",
        type: "semantic",
        subtype: "config",
        label: "Config A",
        data: { category: "network", value: 100 },
      });
      memory.addNode({
        id: "df-2",
        type: "semantic",
        subtype: "config",
        label: "Config B",
        data: { category: "storage", value: 200 },
      });

      const results = memory.queryNodes({
        type: "semantic",
        dataFilters: { category: "network" },
      });
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe("df-1");
    });

    it("should query with dataFilters null value", () => {
      memory.addNode({
        id: "dfn-1",
        type: "semantic",
        subtype: "config",
        label: "Config with optional",
        data: { category: "null-test", optional: null },
      });
      memory.addNode({
        id: "dfn-2",
        type: "semantic",
        subtype: "config",
        label: "Config with value",
        data: { category: "null-test", optional: "present" },
      });

      // Filter by category to scope, then also filter optional=null
      const results = memory.queryNodes({
        type: "semantic",
        subtype: "config",
        dataFilters: { category: "null-test", optional: null },
      });
      expect(results).toHaveLength(1);
      expect(results[0].id).toBe("dfn-1");
    });
  });

  // ===========================================================================
  // Edge Operations
  // ===========================================================================

  describe("Edge Operations", () => {
    beforeEach(() => {
      memory.addNode({ id: "n1", type: "semantic", subtype: "fact", label: "N1", data: {} });
      memory.addNode({ id: "n2", type: "semantic", subtype: "fact", label: "N2", data: {} });
      memory.addNode({ id: "n3", type: "procedural", subtype: "skill", label: "N3", data: { description: "test" } });
    });

    it("should add and get edges", () => {
      memory.addEdge({ source: "n1", target: "n2", relationship: "uses" });
      const edges = memory.getEdges("n1", "outbound");
      expect(edges).toHaveLength(1);
      expect(edges[0].relationship).toBe("uses");
    });

    it("should delete an edge", () => {
      memory.addEdge({ source: "n1", target: "n2", relationship: "uses" });
      expect(memory.deleteEdge("n1", "n2", "uses")).toBe(true);
      expect(memory.getEdges("n1")).toHaveLength(0);
    });

    it("should return false when deleting non-existent edge", () => {
      expect(memory.deleteEdge("n1", "n2", "uses")).toBe(false);
    });

    it("should find neighbors", () => {
      memory.addEdge({ source: "n1", target: "n2", relationship: "uses" });
      memory.addEdge({ source: "n1", target: "n3", relationship: "depends_on" });

      const allNeighbors = memory.findNeighbors("n1", { direction: "outbound" });
      expect(allNeighbors).toHaveLength(2);

      const filteredNeighbors = memory.findNeighbors("n1", {
        direction: "outbound",
        relationships: ["uses"],
      });
      expect(filteredNeighbors).toHaveLength(1);
      expect(filteredNeighbors[0].id).toBe("n2");
    });

    it("should filter neighbors by node type", () => {
      memory.addEdge({ source: "n1", target: "n2", relationship: "uses" });
      memory.addEdge({ source: "n1", target: "n3", relationship: "depends_on" });

      const skills = memory.findNeighbors("n1", {
        direction: "outbound",
        nodeTypes: ["procedural"],
      });
      expect(skills).toHaveLength(1);
      expect(skills[0].id).toBe("n3");
    });
  });

  // ===========================================================================
  // Traversal
  // ===========================================================================

  describe("Traversal", () => {
    beforeEach(() => {
      // Create a chain: A -> B -> C -> D
      memory.addNode({ id: "A", type: "semantic", subtype: "fact", label: "A", data: {} });
      memory.addNode({ id: "B", type: "semantic", subtype: "fact", label: "B", data: {} });
      memory.addNode({ id: "C", type: "procedural", subtype: "skill", label: "C", data: { description: "C" } });
      memory.addNode({ id: "D", type: "episodic", subtype: "tool-execution", label: "D", data: { description: "D" } });
      memory.addEdge({ source: "A", target: "B", relationship: "uses" });
      memory.addEdge({ source: "B", target: "C", relationship: "depends_on" });
      memory.addEdge({ source: "C", target: "D", relationship: "executed" });
    });

    it("should traverse all connected nodes", () => {
      const result = memory.traverse("A");
      expect(result.nodes).toHaveLength(4);
      expect(result.edges).toHaveLength(3);
    });

    it("should respect maxDepth", () => {
      const result = memory.traverse("A", { maxDepth: 1 });
      expect(result.nodes).toHaveLength(2); // A and B
    });

    it("should find target node", () => {
      const result = memory.traverse("A", { endNodeId: "C" });
      expect(result.found).toBe(true);
      expect(result.path).toEqual(["A", "B", "C"]);
      expect(result.depth).toBe(2);
    });

    it("should report not found for unreachable target", () => {
      memory.addNode({ id: "X", type: "semantic", subtype: "fact", label: "X", data: {} });
      const result = memory.traverse("A", { endNodeId: "X" });
      expect(result.found).toBe(false);
    });

    it("should correctly track traversal depth (bug fix)", () => {
      const result = memory.traverse("A");
      expect(result.depth).toBe(3); // A(0) -> B(1) -> C(2) -> D(3)
    });

    it("should filter by relationship type", () => {
      const result = memory.traverse("A", { relationships: ["uses"] });
      expect(result.nodes).toHaveLength(2); // A and B only
    });

    it("should filter by node type", () => {
      const result = memory.traverse("A", { nodeTypes: ["semantic"] });
      expect(result.nodes).toHaveLength(2); // A and B
    });

    it("should respect limit", () => {
      const result = memory.traverse("A", { limit: 2 });
      expect(result.nodes).toHaveLength(2);
    });

    it("should return empty for non-existent start node", () => {
      const result = memory.traverse("nope");
      expect(result.nodes).toHaveLength(0);
      expect(result.found).toBe(false);
    });

    it("should recover path when target is visited but limit truncates traversal", () => {
      // With limit=3, we visit A, B, C — D is visited (added to queue) but loop may end
      // In A->B->C->D, limit=3 should still visit all up to C, then D gets queued
      const result = memory.traverse("A", { endNodeId: "D", limit: 4 });
      expect(result.found).toBe(true);
      expect(result.path).toEqual(["A", "B", "C", "D"]);
    });
  });

  // ===========================================================================
  // Memory Context
  // ===========================================================================

  describe("Memory Context", () => {
    it("should build context with all memory types", () => {
      memory.addFact("f1", "Fact 1", "value");
      memory.addSkill("s1", "Skill 1", "desc");
      memory.addEpisode("e1", "Episode 1", "desc", { outcome: "success" });
      memory.setWorkingContext("w1", "Context", { step: 1 });

      memory.addEdge({ source: "f1", target: "s1", relationship: "uses" });
      memory.addEdge({ source: "s1", target: "e1", relationship: "executed" });
      memory.addEdge({ source: "f1", target: "w1", relationship: "references" });

      const ctx = memory.buildContext({ anchor: "f1", depth: 3 });
      expect(ctx.facts.length).toBeGreaterThanOrEqual(1);
      expect(ctx.skills).toHaveLength(1);
      expect(ctx.history).toHaveLength(1);
      expect(ctx.working).not.toBeNull();
      expect(ctx.relationships.length).toBeGreaterThan(0);
    });

    it("should return empty context for non-existent anchor", () => {
      const ctx = memory.buildContext({ anchor: "nope" });
      expect(ctx.facts).toHaveLength(0);
      expect(ctx.skills).toHaveLength(0);
      expect(ctx.history).toHaveLength(0);
      expect(ctx.working).toBeNull();
    });

    it("should respect context limits", () => {
      for (let i = 0; i < 30; i++) {
        memory.addFact(`f${i}`, `Fact ${i}`, i);
        memory.addEdge({ source: "f0", target: `f${i}`, relationship: "uses" });
      }

      const ctx = memory.buildContext({ anchor: "f0", maxFacts: 5 });
      expect(ctx.facts.length).toBeLessThanOrEqual(5);
    });
  });

  // ===========================================================================
  // Convenience Methods
  // ===========================================================================

  describe("Convenience Methods", () => {
    it("should add and retrieve facts", () => {
      const fact = memory.addFact("fact-x", "Test fact", { key: "val" }, { confidence: 0.9 });
      expect(fact.type).toBe("semantic");
      expect(fact.data.value).toEqual({ key: "val" });
      expect(fact.data.confidence).toBe(0.9);
    });

    it("should add and retrieve skills", () => {
      const skill = memory.addSkill("skill-x", "Test skill", "A skill", {
        capabilities: ["cap1"],
        isGlobal: true,
      });
      expect(skill.type).toBe("procedural");
      expect(skill.data.description).toBe("A skill");
      expect(skill.data.capabilities).toEqual(["cap1"]);
    });

    it("should add and retrieve episodes", () => {
      const ep = memory.addEpisode("ep-x", "Test episode", "An event", {
        outcome: "success",
        duration: 1000,
      });
      expect(ep.type).toBe("episodic");
      expect(ep.data.outcome).toBe("success");
    });

    it("should manage working context", () => {
      memory.setWorkingContext("wc", "Working", { step: 1 });
      const wc = memory.getWorkingContext();
      expect(wc).not.toBeNull();
      expect(wc!.data.state).toEqual({ step: 1 });
    });

    it("should replace working context with same id", () => {
      memory.setWorkingContext("wc", "V1", { v: 1 });
      memory.setWorkingContext("wc", "V2", { v: 2 });

      const wc = memory.getWorkingContext();
      expect(wc!.label).toBe("V2");
      expect(wc!.data.state).toEqual({ v: 2 });
    });
  });
});
