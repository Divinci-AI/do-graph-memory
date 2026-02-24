/**
 * Skill Registry Types
 */

import type { ProceduralNode, EpisodicNode } from "../core/types.js";

/** Skill definition for registration. */
export interface SkillDefinition {
  /** Unique skill identifier (e.g., "skill:my-tool"). */
  id: string;
  /** Display name. */
  name: string;
  /** What this skill does. */
  description: string;
  /** Skill category for grouping. */
  category: string;
  /** Required capabilities to execute. */
  capabilities?: string[];
  /** Input parameters schema. */
  inputSchema?: Record<string, unknown>;
  /** Output schema. */
  outputSchema?: Record<string, unknown>;
  /** Whether this is a global/shared skill. */
  isGlobal?: boolean;
  /** Source of this skill (local, api, generated). */
  source?: "local" | "api" | "generated";
  /** Version for tracking changes. */
  version?: number;
}

/** Skill search result with similarity score. */
export interface SkillMatch {
  skill: ProceduralNode;
  score: number;
  source: "local" | "api";
}

/** Skill execution record. */
export interface SkillExecution {
  /** Skill that was executed. */
  skillId: string;
  /** Execution outcome. */
  outcome: "success" | "failure" | "cancelled";
  /** Duration in milliseconds. */
  duration: number;
  /** Input parameters used. */
  input?: Record<string, unknown>;
  /** Output result. */
  output?: unknown;
  /** Error message if failed. */
  error?: string;
  /** User who triggered execution. */
  userId?: string;
  /** Associated workflow ID. */
  workflowId?: string;
}

/** Skill statistics. */
export interface SkillStats {
  skillId: string;
  executionCount: number;
  successCount: number;
  failureCount: number;
  avgDurationMs: number;
  successRate: number;
  lastUsedAt: number | null;
}
