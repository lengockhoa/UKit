// @test-size small
// b24 lane E: proof from independent unaffected work is kept, and reuse is refused where the applicability rules forbid it
// (changed covered file, other environment, other mission/task) (450). 2 cases on the real graph + closure in a temp project.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from '../../mission/_wp3-helpers.js';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';

afterEach(cleanRoots);
const write = (c, f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
async function acs(c, n) {
  const g = await loadGraph(c);
  const ids = [];
  for (let i = 0; i < n; i++) {
    const text = `Add feature number ${i} to the page ${i}.`;
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text: text.slice(0, 20) });
    const t = g.addTask({ reqIds: [rq.id], title: `impl${i}`, paths: [`src/f${i}.js`] });
    ids.push(g.addAc({ taskId: t.id, reqId: rq.id }).id);
  }
  await persistGraph(g, c);
  return ids;
}
const rec = async (c, ac, ev) => { let ok; await mutateGraph(c, (g) => { ok = g.recordEvidence(ac, ev); }); return ok; };

describe('proof reuse is bound by applicability rules', () => {
  it('[b24-450-keep] unaffected work keeps its proof after other files change; only the affected work is re-proved', async () => {
    const c = await setup();
    for (const i of [0, 1, 2]) write(c, `src/f${i}.js`, `v${i}`);
    const ids = await acs(c, 3);
    for (const [i, a] of ids.entries()) await rec(c, a, { kind: 'test', ref: `t${i}`, files: [`src/f${i}.js`] });
    write(c, 'src/f0.js', 'v0 changed by an unrelated edit');
    const r = await check(c);
    expect(r.requirements).toMatchObject({ total: 3, satisfied: 2 }); // f1 and f2 proof is reused unchanged
    expect(r.stale.map((x) => x.files)).toEqual([['src/f0.js']]);
    expect((await loadGraph(c)).state.acs[ids[1]].evidence).toHaveLength(1);
  });
  it('[b24-450-rules] proof from another environment, another task or another mission is not reused', async () => {
    const c = await setup();
    write(c, 'src/f0.js', 'v0'); write(c, 'src/f1.js', 'v1');
    const [a0, a1] = await acs(c, 2);
    // applicability: same checks, but produced on a different platform -> counts as stale, never reused
    await rec(c, a0, { kind: 'test', ref: 'win run', files: ['src/f0.js'], env: { platform: 'plan9', arch: 'mips' } });
    expect((await check(c)).stale).toEqual([expect.objectContaining({ reason: 'environment-changed' })]);
    // proof issued for another task or another mission never lands on this AC
    expect(await rec(c, a1, { kind: 'test', ref: 'other task', taskId: 'T-99', files: ['src/f1.js'] })).toBe(false);
    expect(await rec(c, a1, { kind: 'test', ref: 'other mission', missionId: 'M-other', files: ['src/f1.js'] })).toBe(false);
    expect((await loadGraph(c)).state.acs[a1].evidence || []).toHaveLength(0);
    expect((await check(c)).requirements.satisfied).toBe(0);
  });
});
