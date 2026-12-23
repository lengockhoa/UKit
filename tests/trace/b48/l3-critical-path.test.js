// @test-size small
// The next ready task a session is given is the one whose evidence unblocks the longest chain of open work.
import { afterEach, describe, expect, it } from 'vitest';
import { activeTaskOf } from '../../../template_project/.claude/ukit/runtime/mission/working.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';
import { cleanRoots, loadGraph, persistGraph, setup } from '../../mission/_wp3-helpers.js';

afterEach(cleanRoots);
const TITLES = ['polish the help text', 'freeze the export contract', 'write the CSV writer', 'wire the download button', 'tidy the changelog'];
// T-3 needs T-2, T-4 needs T-3; T-1 and T-5 stand alone. Only T-2 is on the critical path.
async function plan({ edges = [['T-3', 'T-2'], ['T-4', 'T-3']], blocks = [] } = {}) {
  const c = await setup();
  const g = await loadGraph(c);
  for (const title of TITLES) {
    const rq = g.addRequirement({ promptId: 'P-1', text: title });
    const t = g.addTask({ reqIds: [rq.id], title, paths: [`src/${title.split(' ').pop()}.js`] });
    g.addAc({ taskId: t.id, reqId: rq.id });
  }
  for (const [from, to] of edges) g.addEdge({ from, to, type: 'DEPENDS_ON' });
  for (const [from, to] of blocks) g.addEdge({ from, to, type: 'BLOCKS' });
  await persistGraph(g, c);
  return { c, g };
}
const ids = (g) => g.readySet().map((t) => t.id);
const prove = (g, id) => { for (const ac of g.state.tasks[id].acIds) g.recordEvidence(ac, { kind: 'test', ref: `run of ${id}` }); };
async function ready(c) {
  const out = [];
  await runMission({ projectRoot: c.projectRoot, argv: ['status'], log: (l) => out.push(l) });
  return out.join('\n').match(/mission ready: (.*)/)[1];
}

describe('critical path first', () => {
  it('V5-04:083 the task whose evidence unblocks the longest chain is active and listed first, then the next link of that chain', async () => {
    const { c, g } = await plan();
    expect(ids(g)).toEqual(['T-2', 'T-1', 'T-5']);
    expect(activeTaskOf(g).id).toBe('T-2');
    expect(await ready(c)).toMatch(/^T-2 freeze the export contract; T-1 .*; T-5 /);
    prove(g, 'T-2');
    expect(g.state.tasks['T-2'].status).toBe('verified');
    expect(ids(g)).toEqual(['T-3', 'T-1', 'T-5']);
    prove(g, 'T-3'); prove(g, 'T-4');
    expect(ids(g)).toEqual(['T-1', 'T-5']); // nothing waits any more: plan order
  });
  it('a chain counts by the open work still waiting, through DEPENDS_ON and BLOCKS alike, and a longer chain beats an earlier short one', async () => {
    const { g } = await plan({ edges: [['T-3', 'T-1'], ['T-4', 'T-5']], blocks: [['T-4', 'T-2']] });
    expect(ids(g)).toEqual(['T-5', 'T-1']); // T-5 -> T-4 -> T-2 is two deep, T-1 -> T-3 one deep
    expect(ids((await plan({ edges: [] })).g)).toEqual(['T-1', 'T-2', 'T-3', 'T-4', 'T-5']);
  });
  it('a dependency cycle neither hangs nor hides the tasks outside it', async () => {
    const { g } = await plan({ edges: [['T-3', 'T-4'], ['T-4', 'T-3'], ['T-4', 'T-2']] });
    expect(ids(g)).toEqual(['T-2', 'T-1', 'T-5']);
  });
});
