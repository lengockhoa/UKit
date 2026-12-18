// @test-size small
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compareEfficiency, continuationEfficiency } from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { appendJsonlSync, ensureMission, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

// A recorded mission: user prompts, requirement texts, optional closure. Workload identity comes from the requirement set.
function mission({ reqs, prompts = 4, closed = true, cancel = [], replay = [] }) {
  const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'w132-cmp-')); roots.push(projectRoot);
  const mid = ensureMission({ projectRoot, sessionKey: 'codex' }).missionId;
  const dir = missionDir(projectRoot, mid);
  let seq = 0;
  const ev = (kind, ts, data) => { seq += 1; appendJsonlSync(path.join(dir, 'events'), { v: 1, seq, id: `e${seq}`, ts, missionId: mid, sessionKey: 'codex', kind, data }); };
  for (let i = 0; i < prompts; i += 1) appendJsonlSync(path.join(dir, 'journal'), { promptId: `P-${i + 1}`, seq: i + 1, ts: 1000 * (i + 1), origin: 'user', text: 't' });
  reqs.forEach((text, i) => ev('req.add', 500, { req: { id: `R-${i + 1}`, text, status: 'active' } }));
  replay.forEach(([id, text]) => ev('req.add', 550, { req: { id, text, status: 'active' } }));
  cancel.forEach((id) => ev('req.update', 600, { id, patch: { status: 'cancelled' } }));
  ev('dispatch', 1000, { toolUseId: 'd0' }); ev('dispatch.end', 1100, { toolUseId: 'd0', status: 'completed' });
  ev('dispatch', 1100 + prompts * 100, { toolUseId: 'd1' }); ev('dispatch.end', 1200 + prompts * 100, { toolUseId: 'd1', status: 'completed' });
  if (closed) ev('goal.close', 1000 * prompts + 1, { goalId: 'G', reason: 'closure-verified' });
  return continuationEfficiency({ projectRoot, missionId: mid });
}

describe('w132 time/resource comparison equivalence', () => {
  // V5-01 #389
  it('marks a time delta comparable only for the same recorded workload, even when turns differ, and flags a different workload', () => {
    const base = mission({ reqs: ['Add CSV export', 'Keep header order'], prompts: 4 });
    const fewerTurns = mission({ reqs: ['Keep header order', 'Add CSV export'], prompts: 2 });
    const same = compareEfficiency(base, fewerTurns);
    expect(base.workload).toEqual({ requirements: 2, hash: fewerTurns.workload.hash });
    expect(same.delta.turns).toBe(-2);
    expect(same.comparable).toBe(true);
    const other = mission({ reqs: ['Add PDF export', 'Keep header order'], prompts: 4 });
    const diff = compareEfficiency(base, other);
    expect(diff.delta.turns).toBe(0);
    expect(diff.comparable).toBe(false);
    expect(diff.caveats).toEqual(['workload-differs']);
  });
  // V5-01 #412
  it('does not present an effect as comparable when one run has no recorded workload', () => {
    const base = mission({ reqs: ['Add CSV export'] });
    const none = mission({ reqs: [] });
    expect(none.workload).toBeNull();
    const r = compareEfficiency(base, none);
    expect(r.comparable).toBe(false);
    expect(r.caveats).toContain('workload-unrecorded');
    expect(compareEfficiency(base, { missionId: 'M-b' }).delta.totalLatencyMs).toBeNull();
  });
  // V5-01 #435
  it('flags end-to-end closure comparisons where only one side reached closure', () => {
    const r = compareEfficiency(mission({ reqs: ['Add CSV export'] }), mission({ reqs: ['Add CSV export'], closed: false }));
    expect(r.caveats).toEqual(['acceptance-differs']);
    expect(r.comparable).toBe(false);
  });
  // V5-01 #457
  it('requires equivalent workload and observable acceptance together for baseline vs candidate', () => {
    const both = compareEfficiency(mission({ reqs: ['A'], closed: false }), mission({ reqs: ['B'] }));
    expect(both.caveats).toEqual(['workload-differs', 'acceptance-differs']);
    expect(compareEfficiency(mission({ reqs: ['A'] }), mission({ reqs: ['A'], prompts: 2 })).caveats).toEqual([]);
  });

  it('a replayed req.add for an existing id keeps the first text, like the graph reducer', () => {
    expect(mission({ reqs: ['A'], replay: [['R-1', 'Z']] }).workload.hash).toBe(mission({ reqs: ['A'] }).workload.hash);
  });

  it('the metrics --compare CLI says like-for-like only for the same workload and names the caveats otherwise', async () => {
    const { runMission } = await import('../../src/cli/commands/mission.js');
    const save = (eff) => { const f = path.join(roots[roots.length - 1], `${eff.missionId}.json`); fs.writeFileSync(f, JSON.stringify(eff)); return f; };
    const fa = save(mission({ reqs: ['A'] })); const fb = save(mission({ reqs: ['A'], prompts: 2 })); const fc = save(mission({ reqs: ['B'], closed: false }));
    const cli = async (x, y) => { const lines = []; await runMission({ projectRoot: path.dirname(fa), argv: ['metrics', '--compare', x, y], log: (l) => lines.push(l) }); return lines.join('\n'); };
    expect(await cli(fa, fb)).toMatch(/equivalent workload and acceptance: yes/);
    expect(await cli(fa, fc)).toMatch(/NOT a like-for-like comparison \(workload-differs, acceptance-differs\)/);
    process.exitCode = 0;
  });

  it('a cancelled requirement is not part of the workload', () => {
    expect(mission({ reqs: ['A', 'B'], cancel: ['R-2'] }).workload.hash).toBe(mission({ reqs: ['A'] }).workload.hash);
  });
});
