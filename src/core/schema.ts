/**
 * Graph Memory Schema
 *
 * SQLite schema and migrations for the graph memory system.
 * Supports both Durable Object SQL and better-sqlite3 via SqlAdapter.
 *
 * @see https://boristane.com/blog/durable-objects-graph-databases/
 */

import type { SqlAdapter } from "../adapters/types.js";
import type { Logger } from "../adapters/types.js";
import { noopLogger } from "../adapters/types.js";

// =============================================================================
// Migration Types
// =============================================================================

/** Schema migration definition. */
export interface Migration {
  /** Migration version number. */
  version: number;
  /** Human-readable description. */
  description: string;
  /** SQL statements to execute (up). */
  up: string[];
  /** Optional down migration statements. */
  down?: string[];
  /** If true, failure of individual statements is non-fatal (e.g. FTS5 on builds without it). */
  optional?: boolean;
}

// =============================================================================
// Migrations
// =============================================================================

/** Core schema migrations (graph nodes + edges). */
export const coreMigrations: Migration[] = [
  {
    version: 1,
    description: "Initial graph memory schema",
    up: [
      `CREATE TABLE IF NOT EXISTS schema_history (
        version INTEGER PRIMARY KEY,
        description TEXT NOT NULL,
        applied_at INTEGER NOT NULL
      )`,

      `CREATE TABLE IF NOT EXISTS nodes (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        subtype TEXT NOT NULL,
        label TEXT NOT NULL,
        data TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        created_by TEXT,
        expires_at INTEGER
      )`,

      `CREATE TABLE IF NOT EXISTS edges (
        source TEXT NOT NULL,
        target TEXT NOT NULL,
        relationship TEXT NOT NULL,
        properties TEXT DEFAULT '{}',
        created_at INTEGER NOT NULL,
        weight REAL DEFAULT 1.0,
        PRIMARY KEY (source, target, relationship),
        FOREIGN KEY (source) REFERENCES nodes(id) ON DELETE CASCADE,
        FOREIGN KEY (target) REFERENCES nodes(id) ON DELETE CASCADE
      )`,

      `CREATE INDEX IF NOT EXISTS idx_nodes_type ON nodes(type)`,
      `CREATE INDEX IF NOT EXISTS idx_nodes_subtype ON nodes(subtype)`,
      `CREATE INDEX IF NOT EXISTS idx_nodes_type_subtype ON nodes(type, subtype)`,
      `CREATE INDEX IF NOT EXISTS idx_nodes_created_at ON nodes(created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_nodes_expires_at ON nodes(expires_at)`,
      `CREATE INDEX IF NOT EXISTS idx_edges_source ON edges(source)`,
      `CREATE INDEX IF NOT EXISTS idx_edges_target ON edges(target)`,
      `CREATE INDEX IF NOT EXISTS idx_edges_relationship ON edges(relationship)`,
    ],
    down: [
      `DROP INDEX IF EXISTS idx_edges_relationship`,
      `DROP INDEX IF EXISTS idx_edges_target`,
      `DROP INDEX IF EXISTS idx_edges_source`,
      `DROP INDEX IF EXISTS idx_nodes_expires_at`,
      `DROP INDEX IF EXISTS idx_nodes_created_at`,
      `DROP INDEX IF EXISTS idx_nodes_type_subtype`,
      `DROP INDEX IF EXISTS idx_nodes_subtype`,
      `DROP INDEX IF EXISTS idx_nodes_type`,
      `DROP TABLE IF EXISTS edges`,
      `DROP TABLE IF EXISTS nodes`,
      `DROP TABLE IF EXISTS schema_history`,
    ],
  },
  {
    version: 2,
    description: "FTS5 full-text search on node labels",
    optional: true, // FTS5 may not be compiled in
    up: [
      `CREATE VIRTUAL TABLE IF NOT EXISTS nodes_fts USING fts5(
        id,
        label,
        content='nodes',
        content_rowid='rowid'
      )`,

      `CREATE TRIGGER IF NOT EXISTS nodes_fts_insert AFTER INSERT ON nodes BEGIN
        INSERT INTO nodes_fts(id, label) VALUES (new.id, new.label);
      END`,
      `CREATE TRIGGER IF NOT EXISTS nodes_fts_delete AFTER DELETE ON nodes BEGIN
        DELETE FROM nodes_fts WHERE id = old.id;
      END`,
      `CREATE TRIGGER IF NOT EXISTS nodes_fts_update AFTER UPDATE ON nodes BEGIN
        DELETE FROM nodes_fts WHERE id = old.id;
        INSERT INTO nodes_fts(id, label) VALUES (new.id, new.label);
      END`,
    ],
    down: [
      `DROP TRIGGER IF EXISTS nodes_fts_update`,
      `DROP TRIGGER IF EXISTS nodes_fts_delete`,
      `DROP TRIGGER IF EXISTS nodes_fts_insert`,
      `DROP TABLE IF EXISTS nodes_fts`,
    ],
  },
  {
    version: 3,
    description: "Memory context aggregation views",
    up: [
      `CREATE VIEW IF NOT EXISTS recent_episodes AS
        SELECT * FROM nodes
        WHERE type = 'episodic'
        AND created_at > (strftime('%s', 'now') * 1000 - 7 * 24 * 60 * 60 * 1000)
        ORDER BY created_at DESC
        LIMIT 100`,

      `CREATE VIEW IF NOT EXISTS active_working AS
        SELECT * FROM nodes
        WHERE type = 'working'
        AND (expires_at IS NULL OR expires_at > strftime('%s', 'now') * 1000)`,

      `CREATE VIEW IF NOT EXISTS node_neighbors AS
        SELECT
          e.source as node_id,
          e.target as neighbor_id,
          e.relationship,
          'outbound' as direction,
          n.type as neighbor_type,
          n.subtype as neighbor_subtype,
          n.label as neighbor_label
        FROM edges e
        JOIN nodes n ON e.target = n.id
        UNION ALL
        SELECT
          e.target as node_id,
          e.source as neighbor_id,
          e.relationship,
          'inbound' as direction,
          n.type as neighbor_type,
          n.subtype as neighbor_subtype,
          n.label as neighbor_label
        FROM edges e
        JOIN nodes n ON e.source = n.id`,
    ],
    down: [
      `DROP VIEW IF EXISTS node_neighbors`,
      `DROP VIEW IF EXISTS active_working`,
      `DROP VIEW IF EXISTS recent_episodes`,
    ],
  },
];

/** Skill stats migration (applied separately by SkillRegistry). */
export const skillStatsMigration: Migration = {
  version: 100,
  description: "Skill usage tracking",
  up: [
    `CREATE TABLE IF NOT EXISTS skill_stats (
      skill_id TEXT PRIMARY KEY,
      execution_count INTEGER DEFAULT 0,
      success_count INTEGER DEFAULT 0,
      failure_count INTEGER DEFAULT 0,
      total_duration_ms INTEGER DEFAULT 0,
      last_used_at INTEGER,
      avg_duration_ms REAL GENERATED ALWAYS AS (
        CASE WHEN execution_count > 0
        THEN total_duration_ms * 1.0 / execution_count
        ELSE 0 END
      ) STORED,
      success_rate REAL GENERATED ALWAYS AS (
        CASE WHEN execution_count > 0
        THEN success_count * 1.0 / execution_count
        ELSE 0 END
      ) STORED,
      FOREIGN KEY (skill_id) REFERENCES nodes(id) ON DELETE CASCADE
    )`,
    `CREATE INDEX IF NOT EXISTS idx_skill_stats_success ON skill_stats(success_rate DESC)`,
    `CREATE INDEX IF NOT EXISTS idx_skill_stats_usage ON skill_stats(execution_count DESC)`,
  ],
  down: [
    `DROP INDEX IF EXISTS idx_skill_stats_usage`,
    `DROP INDEX IF EXISTS idx_skill_stats_success`,
    `DROP TABLE IF EXISTS skill_stats`,
  ],
};

// =============================================================================
// Migration Runner
// =============================================================================

/** Get the current schema version. Returns 0 if no migrations applied. */
export function getCurrentVersion(adapter: SqlAdapter): number {
  try {
    const rows = adapter.exec(
      "SELECT MAX(version) as version FROM schema_history"
    );
    return (rows[0]?.version as number) ?? 0;
  } catch {
    return 0;
  }
}

/** Run pending migrations. Returns versions applied and final version. */
export function runMigrations(
  adapter: SqlAdapter,
  allMigrations: Migration[] = coreMigrations,
  logger: Logger = noopLogger
): { applied: number[]; current: number } {
  const applied: number[] = [];

  adapter.transaction(() => {
    const currentVersion = getCurrentVersion(adapter);

    for (const migration of allMigrations) {
      if (migration.version <= currentVersion) {
        continue;
      }

      logger.info(
        `Applying migration v${migration.version}: ${migration.description}`
      );

      let migrationFailed = false;
      for (const statement of migration.up) {
        try {
          adapter.exec(statement);
        } catch (err) {
          if (migration.optional) {
            logger.warn(
              `Optional migration v${migration.version} statement failed (skipping): ${(err as Error).message}`
            );
            migrationFailed = true;
            break;
          }
          throw err;
        }
      }

      if (!migrationFailed) {
        adapter.exec(
          `INSERT INTO schema_history (version, description, applied_at)
           VALUES (?, ?, ?)`,
          migration.version,
          migration.description,
          Date.now()
        );

        applied.push(migration.version);
      }
    }
  });

  const finalVersion = getCurrentVersion(adapter);
  logger.info(
    `Schema at version ${finalVersion}, applied ${applied.length} migrations`
  );

  return { applied, current: finalVersion };
}

/** Rollback a single migration by version number if it has a down migration. */
export function rollbackMigration(
  adapter: SqlAdapter,
  version: number,
  allMigrations: Migration[] = coreMigrations,
  logger: Logger = noopLogger
): boolean {
  const migration = allMigrations.find((m) => m.version === version);
  if (!migration?.down) {
    logger.warn(`No down migration for version ${version}`);
    return false;
  }

  adapter.transaction(() => {
    logger.info(`Rolling back migration v${version}: ${migration.description}`);

    for (const statement of migration.down!) {
      adapter.exec(statement);
    }

    adapter.exec("DELETE FROM schema_history WHERE version = ?", version);
  });

  return true;
}

// =============================================================================
// Schema Helpers
// =============================================================================

/** Check if a table exists. */
export function tableExists(adapter: SqlAdapter, tableName: string): boolean {
  const rows = adapter.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name=?",
    tableName
  );
  return rows.length > 0;
}

/** Get all table names. */
export function listTables(adapter: SqlAdapter): string[] {
  const rows = adapter.exec(
    "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name"
  );
  return rows.map((row) => row.name as string);
}

/** Get node count by type. */
export function getNodeCounts(adapter: SqlAdapter): Record<string, number> {
  const rows = adapter.exec(
    "SELECT type, COUNT(*) as count FROM nodes GROUP BY type"
  );
  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.type as string] = row.count as number;
  }
  return counts;
}

/** Get edge count by relationship. */
export function getEdgeCounts(adapter: SqlAdapter): Record<string, number> {
  const rows = adapter.exec(
    "SELECT relationship, COUNT(*) as count FROM edges GROUP BY relationship"
  );
  const counts: Record<string, number> = {};
  for (const row of rows) {
    counts[row.relationship as string] = row.count as number;
  }
  return counts;
}

/** Clean up expired working memory nodes. Returns number deleted. */
export function cleanupExpiredNodes(adapter: SqlAdapter): number {
  const result = adapter.run(
    "DELETE FROM nodes WHERE expires_at IS NOT NULL AND expires_at < ?",
    Date.now()
  );
  return result.changes;
}

/** Check if FTS5 table exists (i.e., the optional migration was applied). */
export function hasFtsTable(adapter: SqlAdapter): boolean {
  try {
    const rows = adapter.exec(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='nodes_fts'"
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}
