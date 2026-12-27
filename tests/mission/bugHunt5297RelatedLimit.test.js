// Bug hunt 5.2.97: a store written before 5.0.1 can hold millions of RELATES_TO links; reading it leaves the surplus out.
import { describe, expect, it } from 'vitest';
import { createGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';

const related = (from, n) => Array.from({ length: n }, (_, i) => ({ from, to: `R-${i + 1000}`, type: 'RELATES_TO' }));
const count = (g, from) => g.state.edges.filter((e) => e.from === from && e.type === 'RELATES_TO').length;

describe('related requirements stay few', () => {
  it('leaves out the surplus of an old store and keeps every other link', () => {
    const others = Array.from({ length: 40 }, (_, i) => ({ from: 'T-1', to: `T-${i + 2}`, type: 'DEPENDS_ON' }));
    const g = createGraph({ v: 1, edges: [...related('R-1', 500), ...others, ...related('R-2', 3)] });
    expect(count(g, 'R-1')).toBe(16);
    expect(count(g, 'R-2')).toBe(3);
    expect(g.state.edges.filter((e) => e.type === 'DEPENDS_ON')).toEqual(others);
    expect(g.snapshot().edges).toHaveLength(16 + 3 + 40);
  });

  it('writes no event for a link over the limit and still takes the other kinds', () => {
    const g = createGraph({ v: 1, edges: related('R-1', 16) });
    g.drainEvents();
    expect(g.addEdge({ from: 'R-1', to: 'R-9', type: 'RELATES_TO' })).toBeNull();
    expect(g.drainEvents()).toEqual([]);
    expect(g.addEdge({ from: 'R-1', to: 'R-9', type: 'SUPERSEDES' })).toMatchObject({ to: 'R-9' });
    expect(g.addEdge({ from: 'R-3', to: 'R-9', type: 'RELATES_TO' })).toMatchObject({ from: 'R-3' });
    expect(count(g, 'R-1')).toBe(16);
    expect(count(g, 'R-3')).toBe(1);
  });
});
