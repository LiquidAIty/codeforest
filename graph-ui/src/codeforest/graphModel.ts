// Entity: CodeGraph
// Relationship: Builds authored membership and preserves structural evidence on directed file links.
// No graph store: nodes and links exist only in the browser for the current selection.
import { KIND_COLORS } from './theme';
import type { EntityBundle } from './api';

export type NodeKind = 'entity' | 'file' | 'test' | 'doc' | 'skill';
export type GraphLayer = 'cf-code' | 'cf-book';
export type LayerVisibility = { code: boolean; book: boolean };

export type FileType='Python'|'TypeScript'|'TSX'|'JavaScript'|'CSS'|'HTML'|'JSON'|'Other'|'Test'|'Markdown'|'Wiki'|'Skill'|'Config';
export type GraphNode = {
  fileType?: FileType;
  indexed?: boolean;
  curated?: boolean;
  id: string;
  name: string;
  label: string;
  kind: NodeKind;
  etype: string;
  file?: string;
  relationship?: string;
  relationships?: Array<{ entity: string; relationship: string }>;
  entities?: string[];
  lines?: number[];
  count?: number;
  linkedFiles?: string[];
  nodeImportance?: { value: number; relationships?: number; records?: number };
  visual_size_weight?: number;
  material_kind: 'joined-cyber';
  material_role: 'CODE_MATERIAL';
  material_opacity?: number;
  color: string;
  material_surface: string;
  layer?: GraphLayer;
};

export type GraphLink = {
  id: string;
  source: string;
  target: string;
  kind: 'code' | 'test' | 'covers' | 'doc' | 'skill' | 'import' | 'structural' | 'reference' | 'folder';
  evidence?: string[];
  nativeTypes?:string[];
  category?: string;
  predicate: string;
  relation: string;
  label: string;
  hover_label: string;
  material_kind: 'solarpunk';
  material_authority: 'codegraph';
  material_color: string;
  directional_arrow_length: number;
  directional_arrow_rel_pos: number;
  relationship_strength: number;
  rest_length: number;
  spring_strength: number;
  visual_width: number;
  line_dash: number[] | null;
  layer?: GraphLayer;
};

export type CodeForest = { nodes: GraphNode[]; links: GraphLink[] };
export type GraphFilter = 'all' | 'code' | 'book';

export const entityNodeId = (name: string): string => `entity:${name}`;
export const fileNodeId = (file: string): string => `file:${file}`;
export const testNodeId = fileNodeId;
export const docNodeId = fileNodeId;

export function baseName(file: string): string {
  const parts = file.split('/');
  return parts[parts.length - 1] || file;
}

export function parentDir(file: string): string {
  const at = file.lastIndexOf('/');
  return at < 0 ? '' : file.slice(0, at);
}

const ETYPES: Record<NodeKind, string> = { entity: 'Entity', file: 'File', test: 'Test', doc: 'Doc', skill: 'Skill' };

export function node(kind: NodeKind, id: string, name: string, extra: Partial<GraphNode> = {}): GraphNode {
  return {
    id, name, label: name, kind, etype: ETYPES[kind],
    material_kind: 'joined-cyber', material_role: 'CODE_MATERIAL',
    material_opacity: 0.86, color: KIND_COLORS[kind], material_surface: '#0B0E12',
    layer: kind === 'file' || kind === 'test' ? 'cf-code' : kind === 'doc' || kind === 'skill' ? 'cf-book' : undefined,
    ...extra,
  };
}

/** Labels stay short; basenames that collide fall back to their two-segment path. */
function uniqueLabels(files: string[]): Map<string, string> {
  const counts = new Map<string, number>();
  for (const file of files) counts.set(baseName(file), (counts.get(baseName(file)) || 0) + 1);
  const labels = new Map<string, string>();
  for (const file of files) {
    const name = baseName(file);
    if ((counts.get(name) || 0) <= 1) { labels.set(file, name); continue; }
    const parts = file.split('/');
    labels.set(file, parts.slice(-2).join('/'));
  }
  return labels;
}

/**
 * Force-directed layout inputs follow the recovered LiquidAIty spatial layout contract:
 * rest_length is the preferred edge distance, spring_strength is the link force, and
 * relationship_strength/visual_width drive the visible emphasis. Structural CodeGraph edges pull
 * connected files into branches; Entity/Document/Test membership links only anchor them.
 */
export function link(kind: GraphLink['kind'], source: string, target: string, text: string, strength = 0.25): GraphLink {
  const color = kind === 'doc' ? KIND_COLORS.doc : kind === 'skill' ? KIND_COLORS.skill
    : kind === 'test' || kind === 'covers' ? KIND_COLORS.test
      : kind === 'import' ? '#78ffb2' : kind === 'structural' ? '#8EAEB2' : KIND_COLORS.file;
  const strong = kind === 'structural' || kind === 'import';
  const clamped = Math.max(0, Math.min(1, strength));
  const dashed = kind === 'folder' ? [1,5] : kind === 'doc' || kind === 'skill' || kind === 'reference' ? [4, 4] : kind === 'test' || kind === 'covers' ? [1.5, 3] : null;
  const layer: GraphLayer | undefined = kind === 'doc' || kind === 'skill' ? 'cf-book' : 'cf-code';
  const spring = strong ? 0.28 + 0.58 * clamped
    : kind === 'covers' ? 0.012 : kind === 'test' ? 0.008 : kind === 'folder' ? 0.001 : kind === 'doc' || kind === 'skill' || kind==='reference' ? 0.006 : 0.01;
  const hash = Array.from(target).reduce((acc, character) => (acc * 31 + character.charCodeAt(0)) >>> 0, 7);
  const rest = strong ? Math.max(70, 118 - 62 * clamped) : kind === 'covers' ? 110
    : kind === 'test' ? 118 : kind === 'doc' || kind === 'skill' ? 132 : 128 + (hash % 3) * 18;
  const width = strong ? 0.75 + 2.6 * clamped : kind === 'covers' ? 0.3 : kind === 'code' ? 0.28 : 0.32;
  return {
    id: `${source}->${target}:${kind}`,
    source, target, kind,
    predicate: kind, relation: kind,
    label: '',
    hover_label: text || kind,
    material_kind: 'solarpunk', material_authority: 'codegraph', material_color: color,
    directional_arrow_length: strong ? 3.4 + 2.2 * clamped : 2.2, directional_arrow_rel_pos: 0.88,
    relationship_strength: strong ? clamped : kind === 'code' ? 0.1 : 0.12,
    rest_length: rest, spring_strength: spring, visual_width: width, line_dash: dashed, layer,
  };
}

/**
 * Build the one 2D graph for the selected categories from Code files, narrative Relationships,
 * tests, Markdown Documents and skills. Nothing is invented when an input list is empty.
 */
export function buildGraph(bundle: EntityBundle): CodeForest {
  const nodes = new Map<string, GraphNode>();
  const links = new Map<string, GraphLink>();
  const entityNames = new Set(bundle.entities.map(entity => entity.name));

  for (const entity of bundle.entities) {
    const id = entityNodeId(entity.name);
    nodes.set(id, node('entity', id, entity.name, {
      count: entity.code.length + entity.tests.length + entity.docs.length, visual_size_weight: 1,
    }));
  }

  const codeFiles = bundle.code.map(entry => entry.file);
  const codeLabels = uniqueLabels(codeFiles);
  for (const entry of bundle.code) {
    const id = fileNodeId(entry.file);
    const metric = bundle.structural?.metrics?.[entry.file];
    const massValue = metric ? 0.25 + 0.75 * Math.sqrt(Math.max(0, Math.min(1, metric.mass))) : 0.35;
    if (!nodes.has(id)) {
      nodes.set(id, node('file', id, codeLabels.get(entry.file) || baseName(entry.file), {
        file: entry.file, entities: entry.entities,
        nodeImportance: {
          value: massValue,
          relationships: metric?.uniqueNeighbours ?? 0,
          records: (metric?.incoming ?? 0) + (metric?.outgoing ?? 0),
        },
        ...(entry.relationship ? { relationship: entry.relationship } : {}),
        ...(entry.relationships ? { relationships: entry.relationships } : {}),
      }));
    }
    const relations = (entry.relationships && entry.relationships.length
      ? entry.relationships
      : (entry.entities || []).map(name => ({ entity: name, relationship: entry.relationship || '' })));
    for (const relation of relations) {
      if (!entityNames.has(relation.entity)) continue;
      const source = entityNodeId(relation.entity);
      if (!nodes.has(source)) continue;
      links.set(`${source}->${id}:code`, link('code', source, id, relation.relationship));
    }
  }

  const testFiles = bundle.tests.map(entry => entry.file);
  const testLabels = uniqueLabels(testFiles);
  for (const entry of bundle.tests) {
    const id = testNodeId(entry.file);
    nodes.set(id, node('test', id, testLabels.get(entry.file) || baseName(entry.file), { file: entry.file, entities: entry.entities || [], visual_size_weight: 0.16 }));
    for (const entity of entry.entities || []) {
      if (!entityNames.has(entity)) continue;
      const source = entityNodeId(entity);
      if (nodes.has(source)) links.set(`${source}->${id}:test`, link('test', source, id, 'existing test'));
    }
    for (const linked of entry.linkedFiles || []) {
      if (!nodes.has(fileNodeId(linked))) continue;
      links.set(`${id}->${fileNodeId(linked)}:covers`, link('covers', id, fileNodeId(linked), 'Test imports this file · association only'));
    }
  }

  const docFiles = bundle.docs.map(entry => entry.file);
  const docLabels = uniqueLabels(docFiles);
  for (const entry of bundle.docs) {
    const id = docNodeId(entry.file);
    if (!nodes.has(id)) {
      nodes.set(id, node(entry.kind === 'skill' ? 'skill' : 'doc', id, docLabels.get(entry.file) || baseName(entry.file), {
        file: entry.file, entities: entry.entities, visual_size_weight: 0.16,
        ...(entry.lines ? { lines: entry.lines } : {}),
        ...(entry.count ? { count: entry.count } : {}),
      }));
    }
    for (const entity of entry.entities || []) {
      if (!entityNames.has(entity)) continue;
      const source = entityNodeId(entity);
      if (!nodes.has(source)) continue;
      const mention=bundle.entities.find(e=>e.name===entity)?.docs.find(d=>d.file===entry.file)||entry;
      const authored=mention.source==='authored-mention'||mention.source==='entity-page';
      const description=authored?'Explicit Entity reference':'Text mention · possible relevance';
      const relation=link(entry.kind==='skill'?'skill':'doc',source,id,description);
      relation.category=authored?'Authored':'Text overlap';
      relation.evidence=[entry.file+(mention.lines?.length?' · lines '+mention.lines.join(', '):'')];
      if(!authored){relation.spring_strength=0.0006;relation.line_dash=[1,6];relation.directional_arrow_length=0;}
      links.set(relation.id,relation);
    }
  }

  const structuralEdges = bundle.structural?.edges || [];
  // Imports are their own directional file relationship. Calls, references and other CodeGraph
  // measurements remain explicitly named context, never folded into the import arrow.
  const riverWeights = new Map<string, number>();
  for (const edge of structuralEdges) {
    if (!nodes.has(fileNodeId(edge.source)) || !nodes.has(fileNodeId(edge.target))) continue;
    const key = [edge.source, edge.target].sort().join('\u0000');
    riverWeights.set(key, (riverWeights.get(key) || 0) + Math.max(0, (edge.calls || 0) + 2*(edge.imports || 0) + (edge.additional || 0)));
  }
  const maxStructuralWeight = Math.max(0, ...riverWeights.values());
  for (const edge of structuralEdges) {
    const source = fileNodeId(edge.source);
    const target = fileNodeId(edge.target);
    if (!nodes.has(source) || !nodes.has(target)) continue;
    const riverKey = [edge.source, edge.target].sort().join('\u0000');
    const weight = riverWeights.get(riverKey) || Math.max(0, (edge.calls || 0) + 2*(edge.imports || 0) + (edge.additional || 0));
    const strength = maxStructuralWeight > 0 ? Math.log1p(weight) / Math.log1p(maxStructuralWeight) : 0;
    const nativeTypes=Array.isArray(edge.nativeTypes)?edge.nativeTypes:[];
    if((edge.imports||0)>0){
      const imported=link('import',source,target,
        `${edge.imports} verified import${edge.imports===1?'':'s'} · ${edge.source} → ${edge.target}`,strength);
      imported.evidence=edge.evidence;
      imported.nativeTypes=['IMPORTS'];
      imported.category='Imports';
      links.set(imported.id,imported);
    }
    const contextWeight=(edge.calls||0)+(edge.additional||0);
    if(contextWeight>0){
      const dependency=link('structural',source,target,
        `${edge.calls} calls · ${contextWeight} weighted CodeGraph context records`,strength);
      dependency.evidence=edge.evidence;
      dependency.nativeTypes=nativeTypes.filter(type=>type!=='IMPORTS');
      dependency.category='Code Based Memory context';
      links.set(dependency.id,dependency);
    }
  }

  // An Entity's mass is the mean structural importance of its own annotated Code. It is
  // never derived from colour, mention count or document count.
  for (const entity of bundle.entities) {
    const masses = entity.code
      .map(entry => bundle.structural?.metrics?.[entry.file]?.mass)
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
    if (masses.length === 0) continue;
    const mean = masses.reduce((sum, value) => sum + value, 0) / masses.length;
    const entityNode = nodes.get(entityNodeId(entity.name));
    if (entityNode) entityNode.nodeImportance = {
      value: 0.72 + 0.28 * Math.sqrt(Math.max(0, Math.min(1, mean))),
      relationships: masses.length,
    };
  }

  return { nodes: [...nodes.values()], links: [...links.values()] };
}

/** Code-only keeps implementation and tests; Book-only keeps Markdown and Skills. Entities remain
 * as the shared anchors in both projections, and every matching link is the original real edge. */
export function filterGraph(graph: CodeForest, filter: GraphFilter): CodeForest {
  if (filter === 'all') return graph;
  return filterGraphLayers(graph, { code: filter === 'code', book: filter === 'book' });
}

export function filterGraphLayers(graph: CodeForest, layers: LayerVisibility): CodeForest {
  const allowed = new Set<NodeKind>(['entity']);
  if (layers.code) { allowed.add('file'); allowed.add('test'); }
  if (layers.book) { allowed.add('doc'); allowed.add('skill'); }
  const nodes = graph.nodes.filter(item => allowed.has(item.kind));
  const ids = new Set(nodes.map(item => item.id));
  return { nodes, links: graph.links.filter(item => ids.has(item.source) && ids.has(item.target)) };
}

export function graphCounts(graph: CodeForest): { nodes: number; links: number } {
  return { nodes: graph.nodes.length, links: graph.links.length };
}
