/* Graph data types matching the C layout3d.c JSON output */

export interface GraphNode {
  id: number;
  x: number;
  y: number;
  z: number;
  label: string;
  name: string;
  file_path?: string;
  qualified_name?: string;
  start_line?: number;
  end_line?: number;
  status?: string;
  in_calls?: number;
  out_calls?: number;
  size: number;
  color: string;
  native_id?: string;
  canonical_id?: string;
  authority?: string;
  actor_card_id?: string;
  actor_color?: string;
  tool_name?: string;
  properties?: Record<string, unknown>;
  provenance?: Record<string, unknown>;
  /** CodeForest coverage classification projected from actual annotations. */
  coverage_status?: "annotated" | "uncovered" | "book" | "other" | "unassigned";
  /** Number of CodeGraph symbols folded into this progressive-reveal cluster. */
  node_count?: number;
  /** Original CodeGraph node ids folded into this aggregate view node. */
  member_ids?: number[];
}

export interface GraphEdge {
  source: number;
  target: number;
  type: string;
  /** Number of original CodeGraph edges folded into this progressive-reveal edge. */
  count?: number;
}

export interface LinkedProject {
  project: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  offset: { x: number; y: number; z: number };
  cross_edges: GraphEdge[];
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  total_nodes: number;
  linked_projects?: LinkedProject[];
}

export interface Project {
  name: string;
  root_path: string;
  indexed_at: string;
}

export interface SchemaInfo {
  node_labels: { label: string; count: number }[];
  edge_types: { type: string; count: number }[];
  total_nodes: number;
  total_edges: number;
}

export type TabId = "graph" | "stats" | "control";

export interface ProcessInfo {
  pid: number;
  cpu: number;
  rss_mb: number;
  elapsed: string;
  command: string;
  is_self: boolean;
}
