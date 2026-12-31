// Entity: Relationship Exploration
// Relationship: Gives verified dependency paths elevation in the side view of the existing canopy.
import type {CodeForest} from './graphModel';

export function dependencyElevation(graph: CodeForest, indexed: Array<[string,string]> = []) {
  const dependencies = [...indexed];
  for (const edge of graph.links) {
    if ((edge.kind === 'structural' || edge.kind === 'import') && edge.source !== edge.target) {
      dependencies.push([edge.source, edge.target]);
    }
  }
  const ids = [...new Set(dependencies.flat())].sort();
  const index = new Map(ids.map((id, i) => [id, i]));
  const outgoing: number[][] = ids.map(() => []);
  const incoming: number[][] = ids.map(() => []);
  for (const [source,target] of dependencies) {
    const from = index.get(source)!, to = index.get(target)!;
    outgoing[from].push(to);
    incoming[to].push(from);
  }

  // The two traversal passes collapse mutual dependencies before measuring depth.
  const visited = new Uint8Array(ids.length);
  const finished: number[] = [];
  for (let start = 0; start < ids.length; start++) {
    if (visited[start]) continue;
    const stack = [{node: start, next: 0}];
    visited[start] = 1;
    while (stack.length) {
      const frame = stack[stack.length - 1];
      const target = outgoing[frame.node][frame.next++];
      if (target === undefined) {
        finished.push(frame.node);
        stack.pop();
      } else if (!visited[target]) {
        visited[target] = 1;
        stack.push({node: target, next: 0});
      }
    }
  }
  const component = new Int32Array(ids.length).fill(-1);
  const components: number[][] = [];
  for (const start of finished.reverse()) {
    if (component[start] >= 0) continue;
    const members: number[] = [];
    const stack = [start];
    const group = components.length;
    component[start] = group;
    while (stack.length) {
      const node = stack.pop()!;
      members.push(node);
      for (const source of incoming[node]) {
        if (component[source] >= 0) continue;
        component[source] = group;
        stack.push(source);
      }
    }
    components.push(members);
  }

  const required = components.map(() => new Set<number>());
  const consumers = components.map(() => new Set<number>());
  for (const [source,target] of dependencies) {
    const from = component[index.get(source)!], to = component[index.get(target)!];
    if (from === to) continue;
    required[from].add(to);
    consumers[to].add(from);
  }
  const depth = new Int32Array(components.length);
  const remaining = required.map(neighbors => neighbors.size);
  const ready = remaining.flatMap((count, i) => count === 0 ? [i] : []);
  for (let cursor = 0; cursor < ready.length; cursor++) {
    const root = ready[cursor];
    for (const consumer of consumers[root]) {
      depth[consumer] = Math.max(depth[consumer], depth[root] + 1);
      if (--remaining[consumer] === 0) ready.push(consumer);
    }
  }

  // Each connected dependency grove stays centered on its own original height.
  // Detached contextual nodes retain their exact positions in the side view.
  const assigned = new Uint8Array(components.length);
  const groveOf = new Int32Array(components.length);
  const groves: Array<{groups: number[]; midpoint: number}> = [];
  for (let start = 0; start < components.length; start++) {
    if (assigned[start]) continue;
    assigned[start] = 1;
    const stack = [start];
    const groups: number[] = [];
    let peak = 0;
    while (stack.length) {
      const group = stack.pop()!;
      groups.push(group);
      groveOf[group] = groves.length;
      peak = Math.max(peak, depth[group]);
      for (const neighbor of [...required[group], ...consumers[group]]) {
        if (assigned[neighbor]) continue;
        assigned[neighbor] = 1;
        stack.push(neighbor);
      }
    }
    groves.push({groups, midpoint: Math.log2(peak + 1) * 37});
  }
  return {ids, components, groves, groveOf, depth, required, consumers, ready};
}

export function sideElevations(
  structure: ReturnType<typeof dependencyElevation>, originalY: (id: string) => number,
) {
  const {ids, components, groves, groveOf, depth, required, consumers, ready} = structure;
  const original = ids.map(originalY);
  const centers = components.map(group => group.reduce((sum, node) => sum + original[node], 0) / group.length);
  const groveCenters = groves.map(({groups}) => groups.reduce((sum, group) => sum + centers[group], 0) / groups.length);
  const desired = centers.map((center, group) => {
    const grove = groveOf[group];
    const middle = groveCenters[grove];
    return middle + (center - middle) * .68 + Math.log2(depth[group] + 1) * 74 - groves[grove].midpoint;
  });
  const below = desired.slice(), above = desired.slice();
  // Distribute a violated constraint between consumer and dependency, keeping
  // the original variation within each level instead of snapping to floors.
  const gap = 22;
  for (const group of ready) {
    for (const dependency of required[group]) above[group] = Math.max(above[group], above[dependency] + gap);
  }
  for (let i = ready.length - 1; i >= 0; i--) {
    const group = ready[i];
    for (const consumer of consumers[group]) below[group] = Math.min(below[group], below[consumer] - gap);
  }
  const heights = new Map<string, number>();
  components.forEach((members, group) => {
    const center = (below[group] + above[group]) / 2;
    for (const node of members) {
      const offset = Math.max(-9, Math.min(9, original[node] - centers[group]));
      heights.set(ids[node], center + offset);
    }
  });
  return heights;
}
