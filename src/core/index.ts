export { GraphMemory } from "./graph-memory.js";

export type {
  // Node types
  MemoryNodeType,
  SemanticSubtype,
  ProceduralSubtype,
  EpisodicSubtype,
  WorkingSubtype,
  // Graph structures
  GraphNode,
  GraphEdge,
  EdgeRelationship,
  // Specialized nodes
  SemanticNode,
  ProceduralNode,
  EpisodicNode,
  WorkingNode,
  // Query and traversal
  TraversalDirection,
  TraversalOptions,
  TraversalResult,
  NodeQuery,
  // Context
  MemoryContext,
  MemoryContextOptions,
  // Options
  GraphMemoryOptions,
} from "./types.js";

export {
  runMigrations,
  rollbackMigration,
  getCurrentVersion,
  tableExists,
  listTables,
  getNodeCounts,
  getEdgeCounts,
  cleanupExpiredNodes,
  hasFtsTable,
  coreMigrations,
  skillStatsMigration,
} from "./schema.js";
export type { Migration } from "./schema.js";
