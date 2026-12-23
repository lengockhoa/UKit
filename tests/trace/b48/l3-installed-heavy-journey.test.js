// @test-size large
// V5-04 on the installed package: this tree is packed, installed into an isolated prefix/HOME and driven once through the hook
// commands of the installed settings, the installed CLI and the installed helper scripts (_l3-schedule-journey.mjs).
// This file reads the heavy job, the light work beside it and the memory limits.
// Controlled replay: the script plays the primary agent and the workers are child processes; no AI host runs here. The git trees,
// commits, landings, the test suite, its processes and its memory are real.
// Plan: one heavy fixture in beforeAll, every case only reads what it observed, removed in afterAll.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { installAndDrive, readers } from './_l3-schedule-journey.mjs';

const base = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l3-schedule-baseline-5.2.63.json'), 'utf8'));
let work; let O; let S; let ev; let row; let start; let endOf; let runs;
beforeAll(async () => { work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l3-sj-')); O = await installAndDrive(work, ['heavy']); S = O.steps; ev = O.events; ({ row, start, endOf, runs } = readers(O)); }, 900_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

describe('installed journey: the heavy job, light work and memory', () => {
  it('V5-04:161 CPU, memory, disk and processes of the heavy job are observed, and pressure changes what may start', () => {
    expect(Math.max(...S.samples.map((x) => x.cpu))).toBeGreaterThan(0); expect(Math.max(...S.samples.map((x) => x.rssMb))).toBeGreaterThan(20); // the peak: the last sample can fall after the suite ended
    expect(S.disk.runDirBytes).toBeGreaterThan(1000);
    expect(row('h-second')).toMatchObject({ heavy: 'test-suite', admittedAs: 'h-third', denial: { reason: 'heavy-cap', owner: 'job:bg-suite-1' }, resources: { cpus: expect.any(Number), load1: expect.any(Number), freeMemMb: expect.any(Number) } });
    expect(row('p-two')).toMatchObject({ admittedAs: 'p-three', denial: { reason: 'memory-pressure', criticalFreeMb: 99999999, availableMb: expect.any(Number) } });
  });

  it('V5-04:361 seven free places do not start a second full suite', () => {
    expect(S.heavy).toMatchObject({ whileSuite: true, denied: expect.stringContaining('heavyJobCap 1, owner dispatch job:bg-suite-1') });
    expect(S.light).toMatchObject({ denied: null, recordedWhileSuite: true }); // a place was free: light work got it
    expect(S.report.heavy).toMatchObject({ admitted: 1, denied: 1 });
    expect(S.heavyAfter.denied).toBeNull(); expect(start('h-third').ts).toBeGreaterThan(ev.find((e) => e.kind === 'goal.job.end').ts);
  });

  it('V5-04:365 the processes, resident memory, swap and files of a real suite run were read while it ran', () => {
    expect(S.samples.length).toBeGreaterThanOrEqual(2); expect(Math.max(...S.samples.map((x) => x.rssMb))).toBeGreaterThan(20);
    expect(S.suite.result.maxBatchRssMb).toBeGreaterThan(20); // the runner's own peak for its batches
    if (process.platform !== 'win32') expect([S.disk.swapBeforeMb, S.disk.swapAfterMb].every(Number.isFinite)).toBe(true);
    expect(S.disk.runDirBytes).toBeGreaterThan(1000); expect(S.suite.summary.runId).toBe(S.suite.result.runId);
  });

  it('V5-04:387 the full suite runs through the shipped runner while light work starts, finishes and is recorded beside it', () => {
    expect(S.suite.result).toMatchObject({ verdict: 'PASS', reported: 361, workers: 1 });
    expect(S.light).toMatchObject({ denied: null, endedWhileSuite: true, recordedWhileSuite: true, worker: { code: 0 } });
    const [from, to] = [ev.find((e) => e.kind === 'goal.job'), ev.find((e) => e.kind === 'goal.job.end')];
    expect(start('l-read').seq).toBeGreaterThan(from.seq); expect(endOf('l-read').seq).toBeLessThan(to.seq);
    expect(S.suite.result.batches.completed).toBeGreaterThan(1); expect(S.suite.result.isolationPolicy.mode).toBe('fresh-process-batch');
  });

  it('V5-04:378 the cases the heavy run counted are the cases the project really has', () => {
    const r = S.suite.result; const names = [...Array(12).keys()].map((i) => `tests/s${i}.test.js`).concat('tests/hold.test.js').sort();
    expect(Object.keys(r.fileResults).sort()).toEqual(names);
    expect(names.map((n) => r.fileResults[n].count)).toEqual(names.map((n) => (n.includes('hold') ? 1 : 30)));
    expect([r.inventory.tests, r.reported, r.counts.passed, r.unaccounted.length, r.batches.completed]).toEqual([361, 361, 361, 0, r.batches.planned]);
    expect(S.suite.exit).toBe(0); expect(start('h-second').data.heavy).toBe('test-suite');
  });

  it('V5-04:375 the task record keeps the command, who proved it and the exact status under both memory conditions', () => {
    const [refused, passed] = runs(S.suiteCmd);
    expect([refused, passed].map((e) => [e.data.status, e.data.observed.exitCode])).toEqual([['failed', 2], ['passed', 0]]);
    expect(refused.data.evidenceOwner).toBe(passed.data.evidenceOwner); expect(passed.data.evidenceOwner).toMatch(/^[0-9a-f]{12}$/);
    expect(refused.data.candidate).toEqual(passed.data.candidate); // same source, only the memory limit differed
    expect(S.gatedProof.exit).toBe(1); expect(S.gatedProof.out).toMatch(/exited 2 .*DEFERRED: available memory \d+ MB stayed below 99999999 MB/s);
  });

  it('V5-04:398 the runner\'s status is what the requirement holds: refused runs leave it open, the passing run closes it', () => {
    const ac3 = ev.filter((e) => e.kind === 'ac.update' && e.data.id === 'AC-3');
    expect(ac3[0].data.evidence).toMatchObject({ command: S.suiteCmd, status: 'passed', runBound: { exitCode: 0, via: 'run' }, evidenceOwner: expect.stringMatching(/^[0-9a-f]{12}$/), taskId: 'T-3', reqId: 'R-3' });
    expect(ac3[0].seq).toBeGreaterThan(runs(S.suiteCmd)[1].seq);
    expect(ac3.filter((e) => e.seq > runs(S.suiteCmd)[0].seq && e.seq < runs(S.suiteCmd)[1].seq)).toEqual([]);
  });

  it('V5-04:393 a limit set in the project stops the batches and the total is never reported as passed', () => {
    const r = S.gated.result;
    expect([S.gated.exit, r.verdict, r.exitCode]).toEqual([2, 'INCOMPLETE', 2]);
    expect(r.batches).toMatchObject({ completed: 0, notRun: [1, 2, 3, 4] }); expect(r.counts.passed).toBe(0);
    expect(r.deferred.reason ?? JSON.stringify(r.deferred)).toContain('stayed below 99999999 MB');
  });

  it('V5-04:400 both runs name the same required cases, and the run stopped by the memory limit names itself and each case it owes', () => {
    const [ok, no] = [S.suite.result, S.gated.result];
    expect(no.inventory).toEqual(ok.inventory); expect(no.unaccounted).toHaveLength(361); expect(new Set(no.unaccounted).size).toBe(361);
    expect(no.runId).toMatch(/^run-/); expect(no.runId).not.toBe(ok.runId); expect(S.gated.summary).toMatchObject({ runId: no.runId, verdict: 'INCOMPLETE' });
  });

  it('V5-04:379 the same suite on 5.2.63 and on this candidate: same cases and batches, the usual process count, processor and memory no heavier, and the larger run folder is explained by named records', () => {
    const [now, old] = [S, base.observed]; const usual = (x, k) => x.samples.map((p) => p[k]).sort((a, b) => a - b)[x.samples.length >> 1];
    expect(base.package).toBe('@ngockhoale/ukit@5.2.63');
    for (const k of ['inventory', 'counts', 'batches']) expect(now.suite.result[k], k).toEqual(old.suite.result[k]);
    expect(now.samples.length).toBeGreaterThan(10); expect(old.samples.length).toBeGreaterThan(10); // sampled every 150 ms while the suite ran; short-lived version probes make single peaks random
    expect(Math.abs(usual(now, 'processes') - usual(old, 'processes'))).toBeLessThanOrEqual(1);
    expect(usual(now, 'cpu')).toBeLessThan(Math.max(usual(old, 'cpu'), 100) * 1.5);
    expect(now.suite.result.maxBatchRssMb).toBeLessThan(old.suite.result.maxBatchRssMb * 1.3); // same order of memory, no improvement claimed
    // disk: no improvement is claimed. The candidate writes a larger run folder: the records below did not exist in 5.2.63 (progress of every case, environment, candidate identity, request and receipt of each batch); the records that both versions write (batch.json, summary.json) have more fields and grew by about a ninth
    const added = Object.entries(now.disk.byName).filter(([n]) => ['events.jsonl', 'environment.json', 'candidate.json', 'request.json', 'control.jsonl', 'ukit-events.mjs'].includes(n)); const extra = added.reduce((sum, [, b]) => sum + b, 0); const sizes = JSON.stringify(now.disk);
    expect(added.map(([n]) => n), sizes).toEqual(expect.arrayContaining(['events.jsonl', 'environment.json', 'candidate.json', 'request.json', 'control.jsonl']));
    expect(now.disk.runDirBytes, sizes).toBeGreaterThan(old.disk.runDirBytes); expect(now.disk.runDirBytes - extra, sizes).toBeLessThan(old.disk.runDirBytes * 1.2); expect(extra, sizes).toBeLessThan(200 * now.suite.result.counts.passed);
  });
});
