/**
 * Graph Memory Types
 *
 * Mem0-inspired memory types implemented as a graph database.
 *
 * Memory Types:
 * - semantic: Facts about the world (configurations, user preferences)
 * - procedural: Skills and workflows (templates, tool definitions)
 * - episodic: Past events and actions (execution history, decisions)
 * - working: Current task context (active workflow, temporary state)
 *
 * @see https://mem0.ai/blog/memory-in-agents-what-why-and-how
 * @see https://boristane.com/blog/durable-objects-graph-databases/
 */

// =============================================================================
// Node Types (Mem0-inspired categories)
// =============================================================================

/** Memory node types based on Mem0's memory classification. */
export type MemoryNodeType =
  | "semantic"    // Facts: configurations, dimensions, user preferences
  | "procedural"  // Skills: workflow templates, procedures, tool definitions
  | "episodic"    // Events: past executions, decisions, errors
  | "working";    // Context: active task state, current step, temporary data

/** Semantic node subtypes — facts about the world. */
export type SemanticSubtype =
  | "config"            // System or entity configuration
  | "user-preference"   // User preferences
  | "fact"              // General fact
  | string;             // Extensible

/** Procedural node subtypes — skills and workflows. */
export type ProceduralSubtype =
  | "skill"             // Executable skill/tool
  | "workflow-template" // Multi-step workflow template
  | "tool-definition"   // Tool/function definition
  | string;             // Extensible

/** Episodic node subtypes — past events. */
export type EpisodicSubtype =
  | "tool-execution"    // Tool execution record
  | "user-decision"     // User approval/rejection
  | "error"             // Error event
  | "conversation"      // Conversation summary
  | string;             // Extensible

/** Working node subtypes — current context. */
export type WorkingSubtype =
  | "active-workflow"   // Currently executing workflow
  | "current-step"      // Current step in workflow
  | "pending-approval"  // Awaiting user approval
  | "context"           // General working context
  | string;             // Extensible

// =============================================================================
// Graph Node Definition
// =============================================================================

/** Base graph node structure. */
export interface GraphNode<T = Record<string, unknown>> {
  /** Unique node identifier. */
  id: string;
  /** Memory type (semantic, procedural, episodic, working). */
  type: MemoryNodeType;
  /** Subtype within the memory type. */
  subtype: string;
  /** Node label/name for display and FTS. */
  label: string;
  /** Flexible JSON data payload. */
  data: T;
  /** Creation timestamp (epoch ms). */
  createdAt: number;
  /** Last update timestamp (epoch ms). */
  updatedAt: number;
  /** User or system that created this node. */
  createdBy?: string;
  /** TTL for auto-expiration (epoch ms). Mainly for working memory. */
  expiresAt?: number;
}

/** Semantic node for facts and configurations. */
export interface SemanticNode extends GraphNode {
  type: "semantic";
  subtype: SemanticSubtype;
  data: {
    /** Fact value or configuration. */
    value: unknown;
    /** Confidence score (0-1). */
    confidence?: number;
    /** Source of this fact. */
    source?: string;
    /** Additional metadata. */
    metadata?: Record<string, unknown>;
  };
}

/** Procedural node for skills and workflows. */
export interface ProceduralNode extends GraphNode {
  type: "procedural";
  subtype: ProceduralSubtype;
  data: {
    /** Skill/workflow description. */
    description: string;
    /** Required capabilities. */
    capabilities?: string[];
    /** Input schema. */
    inputSchema?: Record<string, unknown>;
    /** Output schema. */
    outputSchema?: Record<string, unknown>;
    /** Execution code or reference. */
    implementation?: string;
    /** Version for tracking changes. */
    version?: number;
    /** Whether this is a global/shared skill. */
    isGlobal?: boolean;
  };
}

/** Episodic node for past events. */
export interface EpisodicNode extends GraphNode {
  type: "episodic";
  subtype: EpisodicSubtype;
  data: {
    /** Event description. */
    description: string;
    /** Event outcome. */
    outcome?: "success" | "failure" | "cancelled" | "pending";
    /** Duration in milliseconds. */
    duration?: number;
    /** Associated workflow ID. */
    workflowId?: string;
    /** Error details if failed. */
    error?: string;
    /** Result data. */
    result?: unknown;
    /** Actors involved. */
    actors?: string[];
  };
}

/** Working node for current context. */
export interface WorkingNode extends GraphNode {
  type: "working";
  subtype: WorkingSubtype;
  data: {
    /** Current state. */
    state: Record<string, unknown>;
    /** Progress indicator (0-100). */
    progress?: number;
    /** Next expected action. */
    nextAction?: string;
    /** Blocking reason if paused. */
    blockedReason?: string;
  };
}

// =============================================================================
// Graph Edge Definition
// =============================================================================

/** Relationship types between nodes. */
export type EdgeRelationship =
  // Semantic relationships
  | "uses"
  | "configured_with"
  | "depends_on"
  | "belongs_to"
  // Procedural relationships
  | "requires"
  | "produces"
  | "composed_of"
  | "next_step"
  // Episodic relationships
  | "executed"
  | "affected"
  | "triggered_by"
  | "followed_by"
  // Working relationships
  | "current"
  | "pending"
  | "references"
  // Extensible
  | (string & {});

/** Graph edge structure. */
export interface GraphEdge {
  /** Source node ID. */
  source: string;
  /** Target node ID. */
  target: string;
  /** Relationship type. */
  relationship: EdgeRelationship;
  /** Optional edge properties. */
  properties?: Record<string, unknown>;
  /** Edge creation timestamp (epoch ms). */
  createdAt: number;
  /** Weight/strength of relationship (0-1). */
  weight?: number;
}

// =============================================================================
// Query and Traversal Types
// =============================================================================

/** Direction for graph traversal. */
export type TraversalDirection = "inbound" | "outbound" | "both";

/** Options for graph traversal. */
export interface TraversalOptions {
  /** Maximum depth to traverse. */
  maxDepth?: number;
  /** Direction of traversal. */
  direction?: TraversalDirection;
  /** Filter by relationship types. */
  relationships?: EdgeRelationship[];
  /** Filter by node types. */
  nodeTypes?: MemoryNodeType[];
  /** Filter by subtypes. */
  subtypes?: string[];
  /** Stop at specific node ID. */
  endNodeId?: string;
  /** Maximum nodes to return. */
  limit?: number;
}

/** Result of graph traversal. */
export interface TraversalResult {
  /** Whether target was found (if endNodeId specified). */
  found: boolean;
  /** Path of node IDs from start to end. */
  path: string[];
  /** Maximum depth reached during traversal. */
  depth: number;
  /** All visited nodes. */
  nodes: GraphNode[];
  /** All traversed edges. */
  edges: GraphEdge[];
}

/** Query filter for finding nodes. */
export interface NodeQuery {
  /** Filter by node type. */
  type?: MemoryNodeType;
  /** Filter by subtype. */
  subtype?: string;
  /** Filter by label (partial match). */
  labelContains?: string;
  /** Filter by data properties (uses json_extract). */
  dataFilters?: Record<string, unknown>;
  /** Created after timestamp. */
  createdAfter?: number;
  /** Created before timestamp. */
  createdBefore?: number;
  /** Only non-expired nodes. */
  excludeExpired?: boolean;
  /** Limit results. */
  limit?: number;
  /** Offset for pagination. */
  offset?: number;
}

// =============================================================================
// Memory Context Types
// =============================================================================

/** Aggregated memory context for agent reasoning. */
export interface MemoryContext {
  /** Relevant semantic facts. */
  facts: SemanticNode[];
  /** Available skills. */
  skills: ProceduralNode[];
  /** Recent relevant episodes. */
  history: EpisodicNode[];
  /** Current working state. */
  working: WorkingNode | null;
  /** Graph relationships for reasoning. */
  relationships: {
    source: string;
    target: string;
    relationship: EdgeRelationship;
  }[];
}

/** Options for building memory context. */
export interface MemoryContextOptions {
  /** Starting node ID or query for context. */
  anchor: string | NodeQuery;
  /** How deep to traverse for context. */
  depth?: number;
  /** Maximum facts to include. */
  maxFacts?: number;
  /** Maximum skills to include. */
  maxSkills?: number;
  /** Maximum history entries. */
  maxHistory?: number;
  /** Time range for history (ms). */
  historyWindow?: number;
}

/** Options for constructing GraphMemory. */
export interface GraphMemoryOptions {
  /** SQL adapter (DO or better-sqlite3). */
  adapter: import("../adapters/types.js").SqlAdapter;
  /** Optional logger (defaults to silent). */
  logger?: import("../adapters/types.js").Logger;
  /** Generate UUIDs for nodes when id is omitted. */
  autoId?: boolean;
}
