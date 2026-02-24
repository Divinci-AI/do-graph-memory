/**
 * Graph Memory Database
 *
 * SQLite-backed graph database for agent memory, inspired by:
 * - Boris Tane's Durable Object graph database pattern
 * - Mem0's memory type classification
 *
 * @see https://boristane.com/blog/durable-objects-graph-databases/
 * @see https://mem0.ai/blog/memory-in-agents-what-why-and-how
 */

import type { SqlAdapter, SqlRow, Logger } from "../adapters/types.js";
import { noopLogger } from "../adapters/types.js";
import type {
  GraphNode,
  GraphEdge,
  MemoryNodeType,
  EdgeRelationship,
  TraversalOptions,
  TraversalResult,
  NodeQuery,
  MemoryContext,
  MemoryContextOptions,
  SemanticNode,
  ProceduralNode,
  EpisodicNode,
  WorkingNode,
  GraphMemoryOptions,
} from "./types.js";
import { runMigrations, cleanupExpiredNodes, coreMigrations, hasFtsTable } from "./schema.js";

/**
 * Graph-based memory system for AI agents.
 *
 * Provides CRUD operations for nodes and edges, BFS traversal,
 * and context aggregation for agent reasoning.
 */
export class GraphMemory {
  readonly adapter: SqlAdapter;
  private logger: Logger;
  private autoId: boolean;
  private initialized = false;
  private ftsAvailable = false;

  constructor(options: GraphMemoryOptions) {
    this.adapter = options.adapter;
    this.logger = options.logger ?? noopLogger;
    this.autoId = options.autoId ?? false;
  }

  // ===========================================================================
  // Initialization
  // ===========================================================================

  /**
   * Initialize the database (run migrations).
   * Safe to call multiple times — subsequent calls are no-ops.
   */
  initialize(): void {
    if (this.initialized) return;

    const result = runMigrations(this.adapter, coreMigrations, this.logger);
    this.logger.info(`Initialized, schema version: ${result.current}`);

    // Check FTS5 availability
    this.ftsAvailable = hasFtsTable(this.adapter);

    // Clean up expired working memory
    const cleaned = cleanupExpiredNodes(this.adapter);
    if (cleaned > 0) {
      this.logger.info(`Cleaned up ${cleaned} expired nodes`);
    }

    this.initialized = true;
  }

  // ===========================================================================
  // Node Operations
  // ===========================================================================

  /** Create a new node. */
  addNode<T extends GraphNode>(
    node: Omit<T, "createdAt" | "updatedAt"> & { id?: string }
  ): T {
    const now = Date.now();
    const id = node.id ?? (this.autoId ? crypto.randomUUID() : undefined);
    if (!id) {
      throw new Error("Node id is required (or enable autoId)");
    }

    const fullNode = {
      ...node,
      id,
      createdAt: now,
      updatedAt: now,
    } as T;

    this.adapter.exec(
      `INSERT INTO nodes (id, type, subtype, label, data, created_at, updated_at, created_by, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      fullNode.id,
      fullNode.type,
      fullNode.subtype,
      fullNode.label,
      JSON.stringify(fullNode.data),
      fullNode.createdAt,
      fullNode.updatedAt,
      fullNode.createdBy ?? null,
      fullNode.expiresAt ?? null
    );

    return fullNode;
  }

  /** Create multiple nodes in a single transaction. */
  addNodes<T extends GraphNode>(
    nodes: Array<Omit<T, "createdAt" | "updatedAt"> & { id?: string }>
  ): T[] {
    return this.adapter.transaction(() => {
      return nodes.map((n) => this.addNode<T>(n));
    });
  }

  /** Get a node by ID. */
  getNode<T extends GraphNode = GraphNode>(id: string): T | null {
    const rows = this.adapter.exec("SELECT * FROM nodes WHERE id = ?", id);
    if (rows.length === 0) return null;
    return this.rowToNode<T>(rows[0]);
  }

  /** Update a node's data. */
  updateNode<T extends GraphNode>(
    id: string,
    updates: Partial<Pick<T, "label" | "data" | "expiresAt">>
  ): T | null {
    const existing = this.getNode<T>(id);
    if (!existing) return null;

    const now = Date.now();
    const newData = updates.data
      ? { ...existing.data, ...updates.data }
      : existing.data;

    this.adapter.exec(
      `UPDATE nodes
       SET label = ?, data = ?, updated_at = ?, expires_at = ?
       WHERE id = ?`,
      updates.label ?? existing.label,
      JSON.stringify(newData),
      now,
      updates.expiresAt ?? existing.expiresAt ?? null,
      id
    );

    return {
      ...existing,
      label: updates.label ?? existing.label,
      data: newData,
      updatedAt: now,
      expiresAt: updates.expiresAt ?? existing.expiresAt,
    } as T;
  }

  /** Delete a node (cascades to edges). Returns true if a node was deleted. */
  deleteNode(id: string): boolean {
    const result = this.adapter.run("DELETE FROM nodes WHERE id = ?", id);
    return result.changes > 0;
  }

  /** Query nodes with filters. */
  queryNodes<T extends GraphNode = GraphNode>(query: NodeQuery): T[] {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (query.type) {
      conditions.push("type = ?");
      params.push(query.type);
    }
    if (query.subtype) {
      conditions.push("subtype = ?");
      params.push(query.subtype);
    }
    if (query.labelContains) {
      conditions.push("label LIKE ?");
      params.push(`%${query.labelContains}%`);
    }
    if (query.createdAfter) {
      conditions.push("created_at > ?");
      params.push(query.createdAfter);
    }
    if (query.createdBefore) {
      conditions.push("created_at < ?");
      params.push(query.createdBefore);
    }
    if (query.excludeExpired) {
      conditions.push("(expires_at IS NULL OR expires_at > ?)");
      params.push(Date.now());
    }

    // dataFilters: use json_extract
    if (query.dataFilters) {
      for (const [key, value] of Object.entries(query.dataFilters)) {
        // Validate key: only allow safe JSON path characters (alphanumeric, underscore, hyphen, dot)
        if (!/^[a-zA-Z0-9_\-.]+$/.test(key)) {
          throw new Error(`Invalid dataFilter key: ${key}`);
        }
        if (value === null) {
          conditions.push(`json_extract(data, '$.${key}') IS NULL`);
        } else {
          conditions.push(`json_extract(data, '$.${key}') = ?`);
          params.push(
            typeof value === "object" ? JSON.stringify(value) : (value as string | number | boolean)
          );
        }
      }
    }

    let sql = "SELECT * FROM nodes";
    if (conditions.length > 0) {
      sql += " WHERE " + conditions.join(" AND ");
    }
    sql += " ORDER BY created_at DESC";
    if (query.limit != null) {
      sql += " LIMIT ?";
      params.push(Math.max(0, Math.trunc(query.limit)));
    }
    if (query.offset != null) {
      sql += " OFFSET ?";
      params.push(Math.max(0, Math.trunc(query.offset)));
    }

    const rows = this.adapter.exec(sql, ...params);
    return rows.map((row) => this.rowToNode<T>(row));
  }

  /**
   * Search nodes by label.
   * Uses FTS5 if available, falls back to LIKE.
   */
  searchNodes<T extends GraphNode = GraphNode>(
    searchTerm: string,
    limit = 20
  ): T[] {
    if (this.ftsAvailable) {
      try {
        const rows = this.adapter.exec(
          `SELECT n.* FROM nodes n
           JOIN nodes_fts fts ON n.id = fts.id
           WHERE nodes_fts MATCH ?
           ORDER BY rank
           LIMIT ?`,
          searchTerm,
          limit
        );
        return rows.map((row) => this.rowToNode<T>(row));
      } catch {
        this.logger.warn("FTS5 search failed, falling back to LIKE");
      }
    }

    // Fallback: LIKE search
    const rows = this.adapter.exec(
      `SELECT * FROM nodes
       WHERE label LIKE ?
       ORDER BY created_at DESC
       LIMIT ?`,
      `%${searchTerm}%`,
      limit
    );
    return rows.map((row) => this.rowToNode<T>(row));
  }

  // ===========================================================================
  // Edge Operations
  // ===========================================================================

  /** Create a new edge (relationship between nodes). */
  addEdge(edge: Omit<GraphEdge, "createdAt">): GraphEdge {
    const now = Date.now();
    const fullEdge: GraphEdge = {
      ...edge,
      createdAt: now,
    };

    this.adapter.exec(
      `INSERT OR REPLACE INTO edges (source, target, relationship, properties, created_at, weight)
       VALUES (?, ?, ?, ?, ?, ?)`,
      fullEdge.source,
      fullEdge.target,
      fullEdge.relationship,
      JSON.stringify(fullEdge.properties ?? {}),
      fullEdge.createdAt,
      fullEdge.weight ?? 1.0
    );

    return fullEdge;
  }

  /** Create multiple edges in a single transaction. */
  addEdges(edges: Array<Omit<GraphEdge, "createdAt">>): GraphEdge[] {
    return this.adapter.transaction(() => {
      return edges.map((e) => this.addEdge(e));
    });
  }

  /** Get edges for a node. */
  getEdges(
    nodeId: string,
    direction: "inbound" | "outbound" | "both" = "both"
  ): GraphEdge[] {
    let sql: string;
    const params: string[] = [];

    switch (direction) {
      case "outbound":
        sql = "SELECT * FROM edges WHERE source = ?";
        params.push(nodeId);
        break;
      case "inbound":
        sql = "SELECT * FROM edges WHERE target = ?";
        params.push(nodeId);
        break;
      case "both":
        sql = "SELECT * FROM edges WHERE source = ? OR target = ?";
        params.push(nodeId, nodeId);
        break;
    }

    const rows = this.adapter.exec(sql, ...params);
    return rows.map((row) => this.rowToEdge(row));
  }

  /** Delete an edge. Returns true if an edge was deleted. */
  deleteEdge(
    source: string,
    target: string,
    relationship: EdgeRelationship
  ): boolean {
    const result = this.adapter.run(
      "DELETE FROM edges WHERE source = ? AND target = ? AND relationship = ?",
      source,
      target,
      relationship
    );
    return result.changes > 0;
  }

  /** Find neighbors of a node. */
  findNeighbors(
    nodeId: string,
    options: {
      direction?: "inbound" | "outbound" | "both";
      relationships?: EdgeRelationship[];
      nodeTypes?: MemoryNodeType[];
    } = {}
  ): GraphNode[] {
    const { direction = "both", relationships, nodeTypes } = options;

    let sql: string;
    const params: unknown[] = [];

    if (direction === "outbound") {
      sql = `SELECT DISTINCT n.* FROM nodes n
        JOIN edges e ON n.id = e.target
        WHERE e.source = ?`;
    } else if (direction === "inbound") {
      sql = `SELECT DISTINCT n.* FROM nodes n
        JOIN edges e ON n.id = e.source
        WHERE e.target = ?`;
    } else {
      sql = `SELECT DISTINCT n.* FROM nodes n
        JOIN edges e ON (n.id = e.target AND e.source = ?)
           OR (n.id = e.source AND e.target = ?)`;
      params.push(nodeId);
    }
    params.push(nodeId);

    if (relationships && relationships.length > 0) {
      const placeholders = relationships.map(() => "?").join(", ");
      sql += ` AND e.relationship IN (${placeholders})`;
      params.push(...relationships);
    }

    if (nodeTypes && nodeTypes.length > 0) {
      const placeholders = nodeTypes.map(() => "?").join(", ");
      sql += ` AND n.type IN (${placeholders})`;
      params.push(...nodeTypes);
    }

    const rows = this.adapter.exec(sql, ...params);
    return rows.map((row) => this.rowToNode(row));
  }

  // ===========================================================================
  // Graph Traversal
  // ===========================================================================

  /**
   * Traverse the graph using BFS from a starting node.
   * Finds shortest paths and collects connected nodes.
   *
   * Bug fix: now correctly tracks maximum depth reached.
   */
  traverse(startNodeId: string, options: TraversalOptions = {}): TraversalResult {
    const {
      maxDepth = 10,
      direction = "both",
      relationships,
      nodeTypes,
      subtypes,
      endNodeId,
      limit = 100,
    } = options;

    const visited = new Set<string>();
    const visitedEdges: GraphEdge[] = [];
    const resultNodes: GraphNode[] = [];
    const queue: Array<{ id: string; path: string[]; depth: number }> = [];
    let maxDepthSeen = 0;

    const startNode = this.getNode(startNodeId);
    if (!startNode) {
      return { found: false, path: [], depth: 0, nodes: [], edges: [] };
    }

    queue.push({ id: startNodeId, path: [startNodeId], depth: 0 });
    visited.add(startNodeId);
    resultNodes.push(startNode);

    while (queue.length > 0 && resultNodes.length < limit) {
      const current = queue.shift()!;

      if (current.depth > maxDepthSeen) {
        maxDepthSeen = current.depth;
      }

      // Check if we reached the target
      if (endNodeId && current.id === endNodeId) {
        return {
          found: true,
          path: current.path,
          depth: current.depth,
          nodes: resultNodes,
          edges: visitedEdges,
        };
      }

      if (current.depth >= maxDepth) {
        continue;
      }

      const edges = this.getEdges(current.id, direction);

      for (const edge of edges) {
        if (relationships && !relationships.includes(edge.relationship)) {
          continue;
        }

        const neighborId =
          edge.source === current.id ? edge.target : edge.source;

        if (visited.has(neighborId)) {
          continue;
        }

        const neighbor = this.getNode(neighborId);
        if (!neighbor) continue;

        if (nodeTypes && !nodeTypes.includes(neighbor.type)) {
          continue;
        }

        if (subtypes && !subtypes.includes(neighbor.subtype)) {
          continue;
        }

        visited.add(neighborId);
        resultNodes.push(neighbor);
        visitedEdges.push(edge);

        const neighborDepth = current.depth + 1;
        if (neighborDepth > maxDepthSeen) {
          maxDepthSeen = neighborDepth;
        }

        queue.push({
          id: neighborId,
          path: [...current.path, neighborId],
          depth: neighborDepth,
        });
      }
    }

    const endFound = endNodeId ? visited.has(endNodeId) : false;
    // If target was visited but loop ended before it was dequeued, recover path from queue
    const endPath = endFound
      ? (queue.find((q) => q.id === endNodeId)?.path ?? [])
      : [];

    return {
      found: endFound,
      path: endPath,
      depth: maxDepthSeen,
      nodes: resultNodes,
      edges: visitedEdges,
    };
  }

  // ===========================================================================
  // Memory Context Aggregation
  // ===========================================================================

  /**
   * Build aggregated memory context for agent reasoning.
   * Collects relevant facts, skills, and history based on an anchor.
   */
  buildContext(options: MemoryContextOptions): MemoryContext {
    const {
      anchor,
      depth = 3,
      maxFacts = 20,
      maxSkills = 10,
      maxHistory = 15,
      historyWindow = 7 * 24 * 60 * 60 * 1000, // 7 days
    } = options;

    let anchorId: string;
    if (typeof anchor === "string") {
      anchorId = anchor;
    } else {
      const anchorNodes = this.queryNodes(anchor);
      if (anchorNodes.length === 0) {
        return { facts: [], skills: [], history: [], working: null, relationships: [] };
      }
      anchorId = anchorNodes[0].id;
    }

    const traversal = this.traverse(anchorId, {
      maxDepth: depth,
      limit: 200,
    });

    const facts: SemanticNode[] = [];
    const skills: ProceduralNode[] = [];
    const history: EpisodicNode[] = [];
    let working: WorkingNode | null = null;

    const now = Date.now();
    const historyStart = now - historyWindow;

    for (const node of traversal.nodes) {
      switch (node.type) {
        case "semantic":
          if (facts.length < maxFacts) {
            facts.push(node as SemanticNode);
          }
          break;
        case "procedural":
          if (skills.length < maxSkills) {
            skills.push(node as ProceduralNode);
          }
          break;
        case "episodic":
          if (history.length < maxHistory && node.createdAt >= historyStart) {
            history.push(node as EpisodicNode);
          }
          break;
        case "working":
          if (!working || node.updatedAt > working.updatedAt) {
            working = node as WorkingNode;
          }
          break;
      }
    }

    const relationships = traversal.edges.map((e) => ({
      source: e.source,
      target: e.target,
      relationship: e.relationship,
    }));

    return { facts, skills, history, working, relationships };
  }

  // ===========================================================================
  // Convenience Methods (Mem0-style)
  // ===========================================================================

  /** Add a semantic fact. */
  addFact(
    id: string,
    label: string,
    value: unknown,
    options: { confidence?: number; source?: string } = {}
  ): SemanticNode {
    return this.addNode<SemanticNode>({
      id,
      type: "semantic",
      subtype: "fact",
      label,
      data: {
        value,
        confidence: options.confidence ?? 1.0,
        source: options.source,
      },
    });
  }

  /** Add a procedural skill. */
  addSkill(
    id: string,
    label: string,
    description: string,
    options: {
      capabilities?: string[];
      implementation?: string;
      isGlobal?: boolean;
      inputSchema?: Record<string, unknown>;
      outputSchema?: Record<string, unknown>;
      version?: number;
      category?: string;
      source?: string;
    } = {}
  ): ProceduralNode {
    return this.addNode<ProceduralNode>({
      id,
      type: "procedural",
      subtype: "skill",
      label,
      data: {
        description,
        capabilities: options.capabilities ?? [],
        implementation: options.implementation,
        isGlobal: options.isGlobal ?? false,
        inputSchema: options.inputSchema,
        outputSchema: options.outputSchema,
        version: options.version ?? 1,
        ...(options.category && { category: options.category }),
        ...(options.source && { source: options.source }),
      } as ProceduralNode["data"],
    });
  }

  /** Add an episodic event. */
  addEpisode(
    id: string,
    label: string,
    description: string,
    options: {
      outcome?: "success" | "failure" | "cancelled" | "pending";
      workflowId?: string;
      duration?: number;
      result?: unknown;
      error?: string;
      actors?: string[];
      input?: Record<string, unknown>;
      subtype?: EpisodicNode["subtype"];
    } = {}
  ): EpisodicNode {
    return this.addNode<EpisodicNode>({
      id,
      type: "episodic",
      subtype: options.subtype ?? "tool-execution",
      label,
      data: {
        description,
        outcome: options.outcome ?? "pending",
        workflowId: options.workflowId,
        duration: options.duration,
        result: options.result,
        error: options.error,
        actors: options.actors,
        ...(options.input && { input: options.input }),
      } as EpisodicNode["data"],
    });
  }

  /** Set working context (auto-expires by default). */
  setWorkingContext(
    id: string,
    label: string,
    state: Record<string, unknown>,
    ttlMs = 60 * 60 * 1000
  ): WorkingNode {
    this.deleteNode(id);

    return this.addNode<WorkingNode>({
      id,
      type: "working",
      subtype: "context",
      label,
      data: { state },
      expiresAt: Date.now() + ttlMs,
    });
  }

  /** Get current working context. */
  getWorkingContext(): WorkingNode | null {
    const results = this.queryNodes<WorkingNode>({
      type: "working",
      subtype: "context",
      excludeExpired: true,
      limit: 1,
    });
    return results[0] ?? null;
  }

  // ===========================================================================
  // Private Helpers
  // ===========================================================================

  private rowToNode<T extends GraphNode>(row: SqlRow): T {
    return {
      id: row.id as string,
      type: row.type as MemoryNodeType,
      subtype: row.subtype as string,
      label: row.label as string,
      data: JSON.parse(row.data as string),
      createdAt: row.created_at as number,
      updatedAt: row.updated_at as number,
      createdBy: (row.created_by as string) || undefined,
      expiresAt: (row.expires_at as number) || undefined,
    } as T;
  }

  private rowToEdge(row: SqlRow): GraphEdge {
    return {
      source: row.source as string,
      target: row.target as string,
      relationship: row.relationship as EdgeRelationship,
      properties: JSON.parse((row.properties as string) || "{}"),
      createdAt: row.created_at as number,
      weight: (row.weight as number) || undefined,
    };
  }
}
