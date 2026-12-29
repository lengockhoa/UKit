// V5-04 / V5-12 / V5-13 wave 8: installed-consumer evidence (part A); harness and rationale in w81ConsumerHarness.js.
/* eslint-disable no-unused-vars */
import { describe, it, expect } from 'vitest';
import { useInstalledConsumer, consumer, PKG_VERSION, MISSION_REL, sha, treeHashes, ROOT, ukit, readSettings, TIMEOUT, fs, path, crypto, spawnSync, pathToFileURL } from './w81ConsumerHarness.js';

useInstalledConsumer();

describe('caller resolution and artifact version of the installed consumer', { timeout: TIMEOUT }, () => {
  // V5-04 #445
  it('edited source and packaged managed artifacts reach the same implementation: installed mission runtime equals template_project file by file', () => {
    const c = consumer();
    const src = treeHashes(path.join(ROOT, 'template_project', MISSION_REL));
    const inst = treeHashes(path.join(c.root, MISSION_REL));
    expect(Object.keys(src).length).toBeGreaterThan(20);
    expect(inst).toEqual(src);
    expect(sha(path.join(c.root, '.omp/hooks/pre/ukit-bridge.js'))).toBe(sha(path.join(ROOT, 'template_project/.omp/hooks/pre/ukit-bridge.js')));
    expect(sha(path.join(c.root, '.claude/hooks/mission-capture.mjs'))).toBe(sha(path.join(ROOT, 'template_project/.claude/hooks/mission-capture.mjs')));
  });
  // V5-04 #371
  it('free capacity does not launch ineligible heavy jobs: the installed PreToolUse Agent chain ends in mission-capture and enforces heavyJobCap', () => {
    const c = consumer();
    const agentGroup = c.settings.hooks.PreToolUse.find((m) => m.matcher && m.matcher !== '.*' && new RegExp(`^(?:${m.matcher})$`).test('Agent'));
    expect(agentGroup.hooks[0].command).toMatch(/hook-chain-runner\.mjs" --emit-verdict - .*mission-capture\.mjs:8"; exit \$LastExitCode$/);
    expect(JSON.parse(fs.readFileSync(path.join(c.root, '.ukit/storage/config.json'), 'utf8')).version).toBe(PKG_VERSION);
    c.prompt('Add a CSV export to src/report.js.');
    expect(c.agent('h1', 'run the full test suite').deny).toBeNull();
    expect(c.agent('h2', 'run yarn build').deny).toContain('1 heavy job(s) already running (heavyJobCap 1, owner dispatch h1)');
    expect(c.agent('w1', 'Edit src/a.js').deny).toBeNull();
    expect(c.dispatches().map((d) => [d.toolUseId, d.heavy || null, d.heavyCap])).toEqual([['h1', 'test-suite', 1], ['h2', 'build', 1], ['w1', null, 1]]);
  });
  // V5-04 #348
  it('one canonical shared update then dependent work: the installed Claude chain serializes a shared file and frees it on completion', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    expect(c.agent('d1', 'Edit src/shared.js').deny).toBeNull();
    expect(c.agent('d2', 'Fix src/shared.js').deny).toContain('File src/shared.js is being written by running dispatch d1');
    c.done('d1');
    expect(c.agent('d3', 'Update src/shared.js to use the new export').deny).toBeNull();
    expect(c.endOf('d2')).toMatchObject({ status: 'killed', reason: 'file-conflict', owner: 'd1' });
    expect(c.endOf('d1').status).toBe('completed');
  });
  // V5-04 #394
  it('equivalent required cases and reliable failure: a host failure ends through PostToolUseFailure of the installed settings', () => {
    const c = consumer();
    expect(c.settings.hooks.PostToolUseFailure.flatMap((m) => m.hooks.map((h) => h.command)).join(' ')).toContain('mission-capture.mjs');
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'run the full test suite');
    c.done('d1', 'PostToolUseFailure');
    expect(c.endOf('d1').status).toBe('failed');
    expect(c.agent('d2', 'run yarn build').deny).toBeNull();
    expect(c.cli('schedule-report').out).toContain('heavy: 2 admitted, 0 denied');
  });
  // V5-04 #417
  it('stale scheduling cannot overcount: a replayed installed PreToolUse is one dispatch and one slot', () => {
    const c = consumer({ maxConcurrentSubagents: 2 });
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    expect(c.agent('d1', 'Edit src/a.js').deny).toBeNull();
    expect(c.agent('d2', 'Edit src/b.js').deny).toBeNull();
    expect(c.agent('d3', 'Edit src/c.js').deny).toBe('2 subagents already running for this task; wait for one to finish or run it inline.');
    expect(c.dispatches().filter((d) => d.toolUseId === 'd1')).toHaveLength(1);
  });
  // V5-04 #440
  it('actual overlap and total verified time: schedule evidence from the installed path reports the real peak and the measured duration', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    c.agent('d2', 'Edit src/b.js');
    c.done('d1');
    const ev = JSON.parse(c.cli('schedule-report', '--evidence', '--json').out);
    expect(ev).toMatchObject({ schema: 'ukit.schedule-evidence.v1', dispatches: 2, peak: { concurrency: 2 } });
    const rows = Object.fromEntries(ev.dispatchRows.map((r) => [r.toolUseId, r]));
    expect(rows.d1.outcome).toBe('completed');
    expect(Number.isFinite(rows.d1.durationMs)).toBe(true);
    expect(rows.d2).toMatchObject({ endedAt: 'UNKNOWN', durationMs: 'UNKNOWN' });
  });
  // V5-12 #394
  it('repeatable comparisons: the CLI that reads the installed journal reports the package version it ships', () => {
    const c = consumer();
    expect(ukit(c.s, ['--version']).out.trim()).toBe(`ukit ${PKG_VERSION}`);
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    const m = JSON.parse(c.cli('metrics', '--json').out);
    expect(m).toMatchObject({ missionId: path.basename(c.missionDir()), turns: 1, latency: { samples: 0, medianMs: null } });
  });
  // V5-12 #417
  it('quality and delivery scope: the installed CLI guard and the installed hook read the same mission (one events.jsonl)', () => {
    const c = consumer();
    c.prompt('Ship the export.');
    const pf = path.join(c.root, 'plan.json');
    fs.writeFileSync(pf, JSON.stringify({ objective: 'ship', milestones: [{ id: 'A', title: 'ship' }], releaseGates: ['test'] }));
    expect(c.cli('plan', 'set', pf).code).toBe(0);
    c.cli('plan', 'candidate', 'cand-1', '1.0.0');
    expect(c.cli('guard', 'npm', 'publish').code).toBe(1);
    c.cli('plan', 'evidence', 'test', 'test.json');
    expect(c.cli('guard', 'npm', 'publish').code).toBe(0);
    expect(fs.readdirSync(path.join(c.root, '.ukit/storage/mission')).filter((n) => n.startsWith('M-'))).toHaveLength(1);
    const kinds = c.events().map((e) => e.kind);
    expect(kinds).toContain('prompt');
    expect(kinds).toEqual(expect.arrayContaining(['plan.set', 'candidate.set', 'evidence.add']));
  });
});
