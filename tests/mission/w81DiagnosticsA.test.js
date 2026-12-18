// @test-size medium
// V5-04 / V5-12 wave 8: user-facing diagnostics usable from the ordinary CLI (the Codex path), plans/logs/notes never
// standing in for evidence, reported effects compared field by field against an equivalent workload (no estimate for an
// unrecorded side), explicit platform/mode/config coverage boundaries, and preserved behaviour kept in verification.
import { afterEach, describe, expect, it } from 'vitest';
import { fs, path, cleanRoots, loadGraph, persistGraph, tmp, plan, start, cli, notInPlaceOf } from './w81DiagnosticsHarness.js';

afterEach(() => { cleanRoots(); while (tmp.length) fs.rmSync(tmp.pop(), { recursive: true, force: true }); process.exitCode = 0; });

describe('user-facing diagnostics are usable in the ordinary CLI workflow', () => {
  // V5-04 #270
  it('task worker ledger: a refused same-file dispatch prints the owning dispatch and exits 1', async () => {
    const { run } = cli();
    await run('capture', 'Edit src/a.js to add the export.');
    expect((await run('dispatch', 'start', 'd1', 'edit src/a.js', '--files', 'src/a.js')).code).toBe(0);
    const r = await run('dispatch', 'start', 'd2', 'fix src/a.js', '--files', 'src/a.js');
    expect(r.code).toBe(1);
    expect(r.out).toContain('dispatch d2 REFUSED');
    expect(r.out).toContain('File src/a.js is being written by running dispatch d1');
    const ev = await run('schedule-report', '--evidence');
    expect(ev.out).toContain('same-file denials 1');
    expect(ev.out).toMatch(/d2 lane=.* outcome=denied \(file-conflict\)/);
  });
  // V5-12 #270
  it('real dependency graph and lifecycle spans: status prints completion, the ready task and the goal line', async () => {
    const { run } = cli();
    await run('capture', 'Add a CSV export to the reports page.');
    await run('dispatch', 'start', 'g1', 'implement the csv export');
    const r = await run('status');
    expect(r.out).toMatch(/mission complete: no \(unverified: R-1/);
    expect(r.out).toMatch(/mission ready: T-1 /);
    expect(r.out).toMatch(/goal G-\w+ .*1 dispatch\(es\), 1 running/);
  });
  // V5-04 #293
  it('dependency graph and ready queue: the ready line moves to the next task once the first is not ready', async () => {
    const { root, run } = cli();
    await run('capture', 'Add a CSV export to the reports page.');
    const st = (await import('../../template_project/.claude/ukit/runtime/mission/store.mjs')).readActive(root);
    const ctx = { projectRoot: root, missionId: st.activeMissionId };
    const g = await loadGraph(ctx);
    const first = Object.values(g.state.tasks)[0];
    const rq = Object.values(g.state.reqs)[0];
    const second = g.addTask({ reqIds: [rq.id], title: 'wire the download button', paths: ['src/btn.js'] });
    g.addEdge({ from: second.id, to: first.id, type: 'DEPENDS_ON' });
    await persistGraph(g, ctx);
    expect((await run('status')).out).toMatch(new RegExp(`mission ready: ${first.id} `));
    g.setBlocker(first.id, { code: 'needs-creds', reason: 'token' });
    await persistGraph(g, ctx);
    expect((await run('status')).out).toContain('mission ready: none');
  });
  // V5-04 #316
  it('Director routing and bounded handoff: guard refuses publish naming the unmet gate and plan show names the prerequisite', async () => {
    const { root, run } = cli();
    await run('capture', 'Ship the export.');
    const pf = path.join(root, 'plan.json');
    fs.writeFileSync(pf, JSON.stringify({ objective: 'ship', milestones: [{ id: 'A', title: 'ship' }], releaseGates: ['test'] }));
    await run('plan', 'set', pf);
    await run('plan', 'candidate', 'cand-1', '1.0.0');
    const g = await run('guard', 'npm', 'publish');
    expect(g.code).toBe(1);
    expect(g.out).toContain('REFUSED - release gate unmet (not-eligible; missing: test)');
    await run('plan', 'blocker', 'set', 'NET', 'registry down', 'npm registry reachable');
    expect((await run('plan', 'show')).out).toContain('NET needs npm registry reachable');
  });
});


describe('logs, plans and predictions are not used in place of evidence', () => {
  // V5-12 #258
  it('baseline reproduction', async () => { await notInPlaceOf('baseline'); });
  // V5-04 #258
  it('one primary plus at most eight subagents', async () => { await notInPlaceOf('subagent-cap'); });
  // V5-04 #410
  it('stale scheduling cannot overcount', async () => { await notInPlaceOf('stale-scheduling'); });
  // V5-04 #433
  it('actual overlap and total verified time', async () => { await notInPlaceOf('overlap-time'); });
});

