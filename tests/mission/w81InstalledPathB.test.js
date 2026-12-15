// @test-size medium
// V5-04 / V5-12 / V5-13 wave 8: the ordinary installed path. A temp project gets the shipped `.claude/hooks` and
// `.claude/ukit` (copied once from template_project), the Claude/omp hook payloads go through the installed
// hook-chain-runner exactly as settings.json runs it, and the Codex path goes through the real `bin/ukit mission` CLI.
// Covers the real journal schema and entry points, scoped failure injection and recovery, discriminating conditions and
// config/host variations that change admission.
import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { fs, os, path, REPO, tmp, installBase, removeTmp, project } from './w81InstalledPathHarness.js';

beforeAll(installBase);
afterAll(removeTmp);


describe('scoped fixtures for mutation, failure injection and recovery', { timeout: 60000 }, () => {
  // V5-12 #249
  it('released comparator and workloads: a truncated journal tail does not stop the next installed-hook dispatch', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    fs.appendFileSync(path.join(p.missionDir(), 'events.jsonl'), '{"kind":"dispatch","da');
    expect(p.agent('d1', 'Edit src/a.js').verdict).toBeNull();
    expect(p.dispatches().map((d) => d.toolUseId)).toEqual(['d1']);
    expect(p.cli('status').out).toContain('mission ready: T-1');
  });
  // V5-12 #272
  it('dependency graph and lifecycle spans: corrupt graph and goal caches are rebuilt from the journal and conflicts still hold', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Edit src/a.js');
    fs.writeFileSync(path.join(p.missionDir(), 'graph.json'), 'garbage');
    fs.writeFileSync(path.join(p.missionDir(), 'goal-fold.json'), 'garbage');
    expect(p.agent('d2', 'Fix src/a.js').verdict.permissionDecisionReason).toContain('running dispatch d1');
    expect(p.dispatches().find((d) => d.toolUseId === 'd2').taskId).toBe('T-1');
  });
  // V5-04 #295
  it('dependency graph and ready queue: after a corrupt graph.json the CLI still derives the ready queue from events', () => {
    const p = project();
    p.cli('capture', 'Add a CSV export to src/report.js.');
    p.cli('capture', 'Also add a PDF export to src/pdf.js.');
    fs.writeFileSync(path.join(p.missionDir(), 'graph.json'), '{"not":"a graph"');
    const out = p.cli('status').out;
    expect(out).toContain('2 requirement(s), 2 task(s), 2 AC(s)');
    expect(out).toMatch(/mission ready: T-1 .*; T-2 /);
  });
  // V5-04 #318
  it('Director routing and bounded handoff: an owner STOP prompt denies new dispatches (hook) and the guard (CLI); a new request resumes each', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    p.agent('d1', 'Edit src/a.js');
    const stop = p.prompt('STOP');
    expect(stop.stdout).toContain('[owner STOP] state saved');
    expect(stop.stdout).toContain('d1 (d1)');
    expect(p.agent('d2', 'Edit src/b.js').verdict.permissionDecisionReason).toContain('Owner STOP is in effect');
    p.prompt('ok, resume the export work');
    expect(p.agent('d3', 'Edit src/c.js').verdict).toBeNull();
    // The Codex session (no hooks) captures its own STOP through the CLI; the guard refuses until a new request.
    expect(p.cli('guard', 'git', 'push', 'origin', 'main').code).toBe(0);
    p.cli('capture', 'STOP');
    const g = p.cli('guard', 'git', 'push', 'origin', 'main');
    expect(g.code).toBe(1);
    expect(g.out).toContain('REFUSED - owner STOP');
    p.cli('capture', 'ok, resume the export work');
    expect(p.cli('guard', 'git', 'push', 'origin', 'main').code).toBe(0);
  });
});


describe('discriminating conditions', { timeout: 60000 }, () => {
  // V5-12 #256
  it('baseline identity: verifying one of two requirements stays not-closable; only the second verification closes', () => {
    const p = project();
    p.cli('capture', 'Add a CSV export to src/report.js.');
    p.cli('capture', 'Also add a PDF export to src/pdf.js.');
    p.cli('verify', 'AC-1', 'test', 'true # tests/report.test.js', '--run');
    const half = p.cli('close-check');
    expect([half.code, half.out.includes('not-closable (1/2'), half.out.includes('R-2: no verified AC evidence')]).toEqual([1, true, true]);
    p.cli('verify', 'AC-2', 'test', 'true # tests/pdf.test.js', '--run');
    expect(p.cli('close-check').code).toBe(0);
  });
  // V5-12 #279
  it('representative workflow: disjoint files overlap, the same file is serialized, and it is free again after the owner ends', () => {
    const p = project();
    p.prompt('Add a CSV export to src/report.js.');
    const res = [p.agent('d1', 'Edit src/a.js'), p.agent('d2', 'Edit src/b.js'), p.agent('d3', 'Edit src/a.js')].map((r) => r.verdict?.permissionDecision ?? 'allow');
    expect(res).toEqual(['allow', 'allow', 'deny']);
    p.done('d1');
    expect(p.agent('d4', 'Edit src/a.js').verdict).toBeNull();
    expect(p.cli('schedule-report', '--evidence').out).toContain('peak concurrency 2');
  });
  // V5-12 #408
  it('proof parity and final delivery time: publish is refused through the CLI until every gate has passing evidence', () => {
    const p = project();
    p.cli('capture', 'Ship the export.');
    const pf = path.join(p.root, 'plan.json');
    fs.writeFileSync(pf, JSON.stringify({ objective: 'ship', milestones: [{ id: 'A', title: 'ship' }], releaseGates: ['test', 'parity'] }));
    p.cli('plan', 'set', pf);
    p.cli('plan', 'candidate', 'cand-1', '1.0.0');
    p.cli('plan', 'evidence', 'test', 'test.json');
    p.cli('plan', 'evidence', 'parity', 'parity.json', '--fail');
    const g = p.cli('guard', 'npm', 'publish');
    expect([g.code, g.out.includes('missing: parity')]).toEqual([1, true]);
    p.cli('plan', 'evidence', 'parity', 'parity2.json');
    expect(p.cli('guard', 'npm', 'publish').code).toBe(0);
  });
});


describe('material input or capability variation covered by the contract', { timeout: 60000 }, () => {
  // V5-12 #419
  it('integrated candidate, release gate and consumer steps: adding a consumer gate changes the publish decision for the same evidence', () => {
    const run = (gates) => {
      const p = project();
      p.cli('capture', 'Ship the export.');
      const pf = path.join(p.root, 'plan.json');
      fs.writeFileSync(pf, JSON.stringify({ objective: 'ship', milestones: [{ id: 'A', title: 'ship' }], releaseGates: gates }));
      p.cli('plan', 'set', pf);
      p.cli('plan', 'candidate', 'cand-1', '1.0.0');
      p.cli('plan', 'evidence', 'test', 'test.json');
      return p.cli('guard', 'npm', 'publish');
    };
    expect(run(['test']).code).toBe(0);
    const g = run(['test', 'consumer-install']);
    expect(g.code).toBe(1);
    expect(g.out).toContain('missing: consumer-install');
  });
  // V5-04 #373
  it('actual subprocess pressure: heavyJobCap 1 denies a second heavy job that heavyJobCap 2 admits', () => {
    const run = (heavyJobCap) => {
      const p = project({ orchestration: { heavyJobCap } });
      p.prompt('Add a CSV export to src/report.js.');
      p.agent('h1', 'run the full test suite');
      return p.agent('h2', 'run yarn build').verdict;
    };
    expect(run(1).permissionDecisionReason).toContain('1 heavy job(s) already running (heavyJobCap 1, owner dispatch h1)');
    expect(run(2)).toBeNull();
  });
  // V5-04 #396
  it('supported runner and aggregation: a codex host limit bounds the Codex CLI while the Claude hook keeps the task cap', () => {
    const cfg = { orchestration: { hostSubagentLimits: { codex: 1 } } };
    const c = project(cfg);
    c.cli('capture', 'Add a CSV export to src/report.js.');
    c.cli('dispatch', 'start', 'x1', 'edit src/a.js');
    const r = c.cli('dispatch', 'start', 'x2', 'edit src/b.js');
    expect(r.code).toBe(1);
    expect(r.out).toContain('1 subagents already running for this task (codex host limit)');
    expect(c.dispatches()[0]).toMatchObject({ cap: 1, capBound: 'host:codex', host: 'codex' });
    const h = project(cfg);
    h.prompt('Add a CSV export to src/report.js.');
    h.agent('y1', 'Edit src/a.js');
    expect(h.agent('y2', 'Edit src/b.js').verdict).toBeNull();
    expect(h.dispatches()[1]).toMatchObject({ cap: 8, capBound: 'max', host: 'claude' });
  });
});

