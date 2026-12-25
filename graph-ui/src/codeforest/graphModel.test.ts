// Entity: CodeGraph
// Relationship: Checks file membership, documentation links, tests and structural weights.
import { describe, expect, it } from 'vitest';
import { buildGraph, entityNodeId, fileNodeId, testNodeId, docNodeId } from './graphModel';
import type { EntityBundle } from './api';

const bundle: EntityBundle = {
  requested: ['Alpha'], missing: [],
  entities: [{
    name: 'Alpha',
    code: [{ file: 'src/a.ts', relationship: 'Owns the Alpha entry point.' }, { file: 'src/b.ts', relationship: 'Helps Alpha.' }],
    tests: [{ file: 'src/a.test.ts' }],
    docs: [{ file: 'docs/alpha.md', kind: 'doc', entities: ['Alpha'] }],
  }],
  code: [
    { file: 'src/a.ts', relationship: 'Owns the Alpha entry point.', entities: ['Alpha'], relationships: [{ entity: 'Alpha', relationship: 'Owns the Alpha entry point.' }] },
    { file: 'src/b.ts', relationship: 'Helps Alpha.', entities: ['Alpha'], relationships: [{ entity: 'Alpha', relationship: 'Helps Alpha.' }] },
  ],
  tests: [{ file: 'src/a.test.ts', entities: ['Alpha'] }],
  docs: [{ file: 'docs/alpha.md', kind: 'doc', entities: ['Alpha'] }, { file: 'skills/alpha.md', kind: 'skill', entities: ['Alpha'] }],
  structural: {
    project: 'P',
    edges: [
      { source: 'src/a.ts', target: 'src/b.ts', calls: 2, imports: 1, kind: 'CALLS', count: 3 },
    ],
    metrics: {
      'src/a.ts': { incoming: 10, outgoing: 2, uniqueNeighbours: 1, centrality: 1, lines: 100, normalized: { incoming: 1, outgoing: 0.5, centrality: 1, lines: 1 }, mass: 0.875 },
      'src/b.ts': { incoming: 2, outgoing: 0, uniqueNeighbours: 1, centrality: 1, lines: 10, normalized: { incoming: 0.2, outgoing: 0, centrality: 1, lines: 0.3 }, mass: 0.33 },
    },
  },
};

describe('CodeForest category graph projection', () => {
  it('connects the Entity to actual Code, narrative Relationships, tests, docs, skills and CodeGraph edges', () => {
    const graph = buildGraph(bundle);
    expect(graph.nodes.map(node => node.id)).toEqual(expect.arrayContaining([
      entityNodeId('Alpha'), fileNodeId('src/a.ts'), fileNodeId('src/b.ts'), testNodeId('src/a.test.ts'), docNodeId('docs/alpha.md'),
    ]));
    expect(graph.nodes.some(node => node.id.startsWith('spec:'))).toBe(false);
    expect(graph.nodes.filter(node => node.kind === 'skill')).toHaveLength(1);
    const code = graph.links.filter(link => link.kind === 'code');
    expect(code).toHaveLength(2);
    expect(code.map(link => link.hover_label)).toContain('Owns the Alpha entry point.');
    expect(graph.links.some(link => link.kind === 'test' && link.source === entityNodeId('Alpha'))).toBe(true);
    expect(graph.links.some(link => link.kind === 'doc' && link.target === docNodeId('docs/alpha.md'))).toBe(true);
    expect(graph.links.some(link => link.kind === 'structural' && link.source === fileNodeId('src/a.ts') && link.target === fileNodeId('src/b.ts'))).toBe(true);
    expect(graph.links.some(link => link.kind === 'import' && link.source === fileNodeId('src/a.ts') && link.target === fileNodeId('src/b.ts'))).toBe(true);
  });

  it('keeps verified imports separate from CodeGraph context and keeps a positive rest length', () => {
    const graph = buildGraph(bundle);
    const imported = graph.links.find(link => link.kind === 'import')!;
    const context = graph.links.find(link => link.kind === 'structural')!;
    expect(imported.category).toBe('Imports');
    expect(imported.rest_length).toBeGreaterThanOrEqual(70);
    expect(context.category).toBe('Code Based Memory context');
    expect(context.nativeTypes || []).not.toContain('IMPORTS');
    expect(imported.id).not.toBe(context.id);
  });

  it('sizes Code by structural mass only and lets weighted dependencies pull branches', () => {
    const graph = buildGraph(bundle);
    const a = graph.nodes.find(node => node.id === fileNodeId('src/a.ts'))!;
    const b = graph.nodes.find(node => node.id === fileNodeId('src/b.ts'))!;
    expect(a.nodeImportance!.value).toBeGreaterThan(b.nodeImportance!.value);
    expect(a.nodeImportance!.value).toBeLessThanOrEqual(1);
    const structural = graph.links.find(link => link.kind === 'structural')!;
    const code = graph.links.find(link => link.kind === 'code')!;
    expect(structural.spring_strength).toBeGreaterThan(code.spring_strength);
    expect(structural.rest_length).toBeLessThan(code.rest_length);
    expect(structural.visual_width).toBeGreaterThan(code.visual_width);
  });

  it('does not create a file node twice when the working set repeats a file', () => {
    const repeated = { ...bundle, code: [...bundle.code, bundle.code[0]] };
    const graph = buildGraph(repeated);
    expect(graph.nodes.filter(node => node.id === fileNodeId('src/a.ts'))).toHaveLength(1);
    expect(graph.links.filter(link => link.id === `${entityNodeId('Alpha')}->${fileNodeId('src/a.ts')}:code`)).toHaveLength(1);
  });

  it('leaves absent sections empty rather than inventing nodes or links', () => {
    const graph = buildGraph({ requested: ['Alpha'], missing: [], entities: [{ name: 'Alpha', code: [], tests: [], docs: [] }], code: [], tests: [], docs: [] });
    expect(graph.nodes).toHaveLength(1);
    expect(graph.links).toHaveLength(0);
  });
});
