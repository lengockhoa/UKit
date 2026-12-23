// @test-size light
// A master file captured again is a revision of the same source, not a second copy of its requirements. Cases: 6
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, loadGraph, persistGraph, setup } from './_wp3-helpers.js';
import { runMission } from '../../src/cli/commands/mission.js';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(cleanRoots);
const V1 = '# Calc work\n1. Fix add() in src/a.js so it returns the sum.\n2. Fix mul() in src/b.js so it returns the product.\n3. Do not edit README.md.\n';
const SUB = '4. Add a sub() function to src/a.js that returns the difference.\n';
async function capture(c, text, file = 'docs/MASTER.md') {
  fs.mkdirSync(path.join(c.projectRoot, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(c.projectRoot, file), text);
  const logs = []; await runMission({ projectRoot: c.projectRoot, argv: ['--session', 's1', 'capture', '--master', file], log: (l) => logs.push(l) });
  return { out: logs.join('\n'), graph: await loadGraph(c) };
}
const texts = (g) => Object.values(g.state.reqs).map((r) => r.text);

describe('a master file captured again', () => {
  it('adds only the requirement that is new; the others keep their id', async () => {
    const c = await setup('s1'); const a = await capture(c, V1); const before = Object.keys(a.graph.state.reqs);
    const b = await capture(c, V1 + SUB); const after = Object.values(b.graph.state.reqs);
    expect(after.length).toBe(before.length + 1);
    expect(after.filter((r) => !before.includes(r.id)).map((r) => r.text)).toEqual([expect.stringContaining('sub()')]);
    expect(b.out).toMatch(/docs\/MASTER\.md revised: 1 new requirement\(s\) \(R-\d+\), 3 unchanged/);
    expect(listPrompts(c.projectRoot, c.missionId).map((p) => p.masterFile)).toEqual(['docs/MASTER.md', 'docs/MASTER.md']);
  });
  it('keeps evidence of unchanged requirements and still waits for the new one', async () => {
    const c = await setup('s1'); const { graph: g } = await capture(c, V1);
    for (const ac of Object.values(g.state.acs)) g.recordEvidence(ac.id, { kind: 'test', ref: 'npm test', ts: Date.now() });
    await persistGraph(g, c); expect((await loadGraph(c)).isComplete().complete).toBe(true);
    const { graph } = await capture(c, V1 + SUB);
    expect(graph.isComplete().missing.map((id) => graph.state.reqs[id].text)).toEqual([expect.stringContaining('sub()')]);
  });
  it('an unchanged file adds nothing', async () => {
    const c = await setup('s1'); const a = await capture(c, V1); const b = await capture(c, V1);
    expect(texts(b.graph)).toEqual(texts(a.graph)); expect(b.out).toMatch(/is already admitted as P-\d+, unchanged; nothing captured/);
  });
  it('a requirement that left the file stays open and is named; only the owner may drop it', async () => {
    const c = await setup('s1'); await capture(c, V1);
    const { graph, out } = await capture(c, V1.replace(/2\. .*\n/, ''));
    expect(graph.isComplete().missing.map((id) => graph.state.reqs[id].text).join()).toContain('mul()');
    expect(out).toMatch(/no longer in the file but still open until the owner drops them: R-\d+/);
  });
  it('a reworded requirement is new work and does not inherit the old evidence', async () => {
    const c = await setup('s1'); const { graph: g } = await capture(c, V1);
    for (const ac of Object.values(g.state.acs)) g.recordEvidence(ac.id, { kind: 'test', ref: 'npm test', ts: Date.now() });
    await persistGraph(g, c);
    const { graph } = await capture(c, V1.replace('returns the sum', 'returns the sum rounded to cents'));
    expect(graph.isComplete().missing.map((id) => graph.state.reqs[id].text)).toEqual([expect.stringContaining('rounded to cents')]);
  });
  it('another file with the same line is another source', async () => {
    const c = await setup('s1'); await capture(c, V1); const { graph, out } = await capture(c, V1 + SUB, 'docs/OTHER.md');
    expect(out).not.toContain('revised'); expect(texts(graph).filter((t) => t.includes('add()')).length).toBeGreaterThan(1);
  });
});
