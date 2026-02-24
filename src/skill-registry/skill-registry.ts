/**
 * Skill Registry
 *
 * Manages skills as procedural nodes in the graph memory.
 * Accepts SqlAdapter directly — no private field hacks.
 */

import type { GraphMemory } from "../core/graph-memory.js";
import type { SqlAdapter, Logger } from "../adapters/types.js";
import { noopLogger } from "../adapters/types.js";
import type { ProceduralNode, EpisodicNode, NodeQuery } from "../core/types.js";
import type { SqlRow } from "../adapters/types.js";
import type { SkillDefinition, SkillExecution, SkillStats } from "./types.js";
import { runMigrations, skillStatsMigration } from "../core/schema.js";

/**
 * Registry for managing skills in the graph memory.
 */
export class SkillRegistry {
  private memory: GraphMemory;
  private adapter: SqlAdapter;
  private logger: Logger;
  private statsInitialized = false;

  constructor(memory: GraphMemory, adapter: SqlAdapter, logger?: Logger) {
    this.memory = memory;
    this.adapter = adapter;
    this.logger = logger ?? noopLogger;
  }

  /**
   * Initialize skill stats table (separate migration).
   * Call after GraphMemory.initialize().
   */
  initialize(): void {
    if (this.statsInitialized) return;
    runMigrations(this.adapter, [skillStatsMigration], this.logger);
    this.statsInitialized = true;
  }

  // ===========================================================================
  // Skill Registration
  // ===========================================================================

  /** Register a new skill in the graph memory. */
  registerSkill(definition: SkillDefinition): ProceduralNode {
    const skillNode = this.memory.addSkill(
      definition.id,
      definition.name,
      definition.description,
      {
        capabilities: definition.capabilities,
        inputSchema: definition.inputSchema,
        outputSchema: definition.outputSchema,
        isGlobal: definition.isGlobal,
        version: definition.version,
        category: definition.category,
        source: definition.source || "local",
      }
    );

    this.logger.info(`Registered skill: ${definition.id}`);
    return skillNode;
  }

  /** Update an existing skill. */
  updateSkill(
    skillId: string,
    updates: Partial<Omit<SkillDefinition, "id">>
  ): ProceduralNode | null {
    const existing = this.memory.getNode<ProceduralNode>(skillId);
    if (!existing) {
      this.logger.warn(`Skill not found: ${skillId}`);
      return null;
    }

    const updated = this.memory.updateNode<ProceduralNode>(skillId, {
      label: updates.name ?? existing.label,
      data: {
        ...existing.data,
        description: updates.description ?? existing.data.description,
        capabilities: updates.capabilities ?? existing.data.capabilities,
        inputSchema: updates.inputSchema ?? existing.data.inputSchema,
        outputSchema: updates.outputSchema ?? existing.data.outputSchema,
        isGlobal: updates.isGlobal ?? existing.data.isGlobal,
        version: (existing.data.version ?? 0) + 1,
      },
    });

    this.logger.info(`Updated skill: ${skillId}`);
    return updated;
  }

  /** Get a skill by ID. */
  getSkill(skillId: string): ProceduralNode | null {
    return this.memory.getNode<ProceduralNode>(skillId);
  }

  /** Check if a skill exists. */
  hasSkill(skillId: string): boolean {
    return this.memory.getNode(skillId) !== null;
  }

  /** Delete a skill. */
  deleteSkill(skillId: string): boolean {
    return this.memory.deleteNode(skillId);
  }

  // ===========================================================================
  // Skill Search
  // ===========================================================================

  /** Search for skills by query text (uses FTS or LIKE fallback). */
  searchSkills(query: string, limit = 10): ProceduralNode[] {
    const results = this.memory.searchNodes<ProceduralNode>(query, limit * 2);
    return results
      .filter((node) => node.type === "procedural" && node.subtype === "skill")
      .slice(0, limit);
  }

  /** Search skills by category. */
  searchByCategory(category: string, limit = 20): ProceduralNode[] {
    const allSkills = this.memory.queryNodes<ProceduralNode>({
      type: "procedural",
      subtype: "skill",
      limit: 200,
    });
    return allSkills
      .filter((node) => (node.data as Record<string, unknown>).category === category)
      .slice(0, limit);
  }

  /** Search skills by capabilities. */
  searchByCapabilities(
    requiredCapabilities: string[],
    limit = 10
  ): ProceduralNode[] {
    const allSkills = this.memory.queryNodes<ProceduralNode>({
      type: "procedural",
      subtype: "skill",
      limit: 100,
    });

    return allSkills
      .filter((skill) => {
        const caps = skill.data.capabilities || [];
        return requiredCapabilities.every((req) =>
          caps.some((cap) => cap.toLowerCase().includes(req.toLowerCase()))
        );
      })
      .slice(0, limit);
  }

  /** List all registered skills. */
  listSkills(options?: { limit?: number; offset?: number }): ProceduralNode[] {
    return this.memory.queryNodes<ProceduralNode>({
      type: "procedural",
      subtype: "skill",
      limit: options?.limit ?? 100,
      offset: options?.offset ?? 0,
    });
  }

  /** Get global skills (shared across workspaces). */
  getGlobalSkills(): ProceduralNode[] {
    const allSkills = this.listSkills({ limit: 500 });
    return allSkills.filter((skill) => skill.data.isGlobal === true);
  }

  // ===========================================================================
  // Skill Execution Tracking
  // ===========================================================================

  /** Record a skill execution as an episodic node + update stats. */
  recordExecution(execution: SkillExecution): EpisodicNode {
    const episodeId = `execution:${execution.skillId}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;

    const episode = this.memory.addEpisode(
      episodeId,
      `Executed ${execution.skillId}`,
      `Skill execution ${execution.outcome}`,
      {
        outcome: execution.outcome,
        duration: execution.duration,
        result: execution.output,
        error: execution.error,
        actors: execution.userId ? [execution.userId] : undefined,
        workflowId: execution.workflowId,
        input: execution.input,
      }
    );

    // Connect episode to skill
    this.memory.addEdge({
      source: episodeId,
      target: execution.skillId,
      relationship: "executed",
    });

    // Update stats
    this.updateSkillStats(execution);

    return episode;
  }

  /** Get skill execution statistics. */
  getSkillStats(skillId: string): SkillStats | null {
    const rows = this.adapter.exec(
      "SELECT * FROM skill_stats WHERE skill_id = ?",
      skillId
    );

    if (rows.length === 0) return null;
    return this.rowToStats(rows[0]);
  }

  /** Get most used skills. */
  getMostUsedSkills(limit = 10): SkillStats[] {
    const rows = this.adapter.exec(
      `SELECT * FROM skill_stats
       ORDER BY execution_count DESC
       LIMIT ?`,
      limit
    );
    return rows.map((row) => this.rowToStats(row));
  }

  /** Get most successful skills. */
  getMostSuccessfulSkills(limit = 10): SkillStats[] {
    const rows = this.adapter.exec(
      `SELECT * FROM skill_stats
       WHERE execution_count >= 3
       ORDER BY success_rate DESC
       LIMIT ?`,
      limit
    );
    return rows.map((row) => this.rowToStats(row));
  }

  // ===========================================================================
  // Skill Relationships
  // ===========================================================================

  /** Add a dependency between skills. */
  addDependency(skillId: string, dependsOnSkillId: string): void {
    this.memory.addEdge({
      source: skillId,
      target: dependsOnSkillId,
      relationship: "depends_on",
    });
  }

  /** Get skill dependencies. */
  getDependencies(skillId: string): ProceduralNode[] {
    const edges = this.memory.getEdges(skillId, "outbound");
    const dependencyIds = edges
      .filter((e) => e.relationship === "depends_on")
      .map((e) => e.target);

    return dependencyIds
      .map((id) => this.memory.getNode<ProceduralNode>(id))
      .filter((node): node is ProceduralNode => node !== null);
  }

  /** Get skills that depend on this skill. */
  getDependents(skillId: string): ProceduralNode[] {
    const edges = this.memory.getEdges(skillId, "inbound");
    const dependentIds = edges
      .filter((e) => e.relationship === "depends_on")
      .map((e) => e.source);

    return dependentIds
      .map((id) => this.memory.getNode<ProceduralNode>(id))
      .filter((node): node is ProceduralNode => node !== null);
  }

  // ===========================================================================
  // Cache External Skills
  // ===========================================================================

  /** Cache an external skill from an API for local lookup. */
  cacheExternalSkill(
    externalId: string,
    definition: SkillDefinition
  ): ProceduralNode {
    const localId = `cached:${externalId}`;

    const existing = this.memory.getNode<ProceduralNode>(localId);
    if (existing) return existing;

    const skill = this.registerSkill({
      ...definition,
      id: localId,
      source: "api",
    });

    this.memory.addFact(`mapping:${localId}`, "External ID mapping", {
      localId,
      externalId,
      cachedAt: Date.now(),
    });

    this.logger.info(`Cached external skill: ${externalId} -> ${localId}`);
    return skill;
  }

  /** Get cached skill by external ID. */
  getCachedSkill(externalId: string): ProceduralNode | null {
    return this.memory.getNode<ProceduralNode>(`cached:${externalId}`);
  }

  // ===========================================================================
  // Private Helpers
  // ===========================================================================

  private updateSkillStats(execution: SkillExecution): void {
    this.adapter.exec(
      `INSERT INTO skill_stats (skill_id, execution_count, success_count, failure_count, total_duration_ms, last_used_at)
       VALUES (?, 1, ?, ?, ?, ?)
       ON CONFLICT(skill_id) DO UPDATE SET
         execution_count = execution_count + 1,
         success_count = success_count + ?,
         failure_count = failure_count + ?,
         total_duration_ms = total_duration_ms + ?,
         last_used_at = ?`,
      execution.skillId,
      execution.outcome === "success" ? 1 : 0,
      execution.outcome === "failure" ? 1 : 0,
      execution.duration,
      Date.now(),
      execution.outcome === "success" ? 1 : 0,
      execution.outcome === "failure" ? 1 : 0,
      execution.duration,
      Date.now()
    );
  }

  private rowToStats(row: SqlRow): SkillStats {
    return {
      skillId: row.skill_id as string,
      executionCount: row.execution_count as number,
      successCount: row.success_count as number,
      failureCount: row.failure_count as number,
      avgDurationMs: row.avg_duration_ms as number,
      successRate: row.success_rate as number,
      lastUsedAt: row.last_used_at as number | null,
    };
  }
}
