/**
 * @divinci-ai/do-graph-memory
 *
 * SQLite-backed graph database for agent memory.
 * Works with Cloudflare Durable Objects and Node.js (better-sqlite3).
 *
 * @example
 * ```typescript
 * import { GraphMemory, createBetterSqlite3Adapter } from "@divinci-ai/do-graph-memory";
 * import Database from "better-sqlite3";
 *
 * const db = new Database("memory.db");
 * const adapter = createBetterSqlite3Adapter(db);
 * const memory = new GraphMemory({ adapter });
 * memory.initialize();
 *
 * memory.addFact("user:prefs", "User Preferences", { theme: "dark" });
 * ```
 */

// Core
export { GraphMemory } from "./core/graph-memory.js";
export type {
  MemoryNodeType,
  SemanticSubtype,
  ProceduralSubtype,
  EpisodicSubtype,
  WorkingSubtype,
  GraphNode,
  GraphEdge,
  EdgeRelationship,
  SemanticNode,
  ProceduralNode,
  EpisodicNode,
  WorkingNode,
  TraversalDirection,
  TraversalOptions,
  TraversalResult,
  NodeQuery,
  MemoryContext,
  MemoryContextOptions,
  GraphMemoryOptions,
} from "./core/types.js";

// Schema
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
} from "./core/schema.js";
export type { Migration } from "./core/schema.js";

// Adapters
export type { SqlAdapter, SqlRow, Logger } from "./adapters/types.js";
export { noopLogger } from "./adapters/types.js";
export { createBetterSqlite3Adapter, hasFts5 } from "./adapters/better-sqlite3.js";
export type { BetterSqlite3Database } from "./adapters/better-sqlite3.js";
export { createDurableObjectAdapter } from "./adapters/durable-object.js";
export type { DurableObjectStorageLike } from "./adapters/durable-object.js";
