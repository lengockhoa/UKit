import { describe, it, expect, afterEach } from 'vitest';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { adaptiveHeavyCap, buildEdges, defaultConcurrency, heavyConcurrency, runDag } from '../../scripts/release/release-dag.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERIFIER = path.join(REPO, 'scripts/release/verify-release.mjs');
const GUARD = path.join(REPO, 'scripts/release/publish-guard-core.mjs');
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const labelIndex = (prefix) => releaseSteps.findIndex((s) => s.label.startsWith(prefix));

describe('release DAG edges', () => {
  const edges = buildEdges(releaseSteps);
  const cheap = ['Test design audit', 'Security check', 'Dead-code check', 'Rendered instructions', 'Live documentation', 'Skill audit', 'Consistency suite', 'Doc contracts'].map(labelIndex);

  it('cheap deterministic gates have no dependencies', () => {
    for (const i of cheap) expect(edges[i]).toEqual([]);
  });
  it('every heavy phase waits for the whole cheap stage', () => {
    releaseSteps.forEach((_, i) => {
      if (!cheap.includes(i)) expect([...edges[i]].sort()).toEqual(cheap.filter((c) => ![labelIndex('Test design audit'), labelIndex('Security check')].includes(c)).sort());
    });
  });
  it('covers every official phase and never references itself', () => {
    expect(edges).toHaveLength(releaseSteps.length);
    edges.forEach((deps, i) => expect(deps).not.toContain(i));
  });
});

describe('release DAG ordering and collect-all', () => {
  it('cheap repo-wide gates (test audit, dead-code) start before every heavy phase', () => {
    const edges = buildEdges(releaseSteps);
    for (const p of ['Dead-code check']) {
      const i = labelIndex(p);
      expect(i).toBeGreaterThanOrEqual(0);
      expect(edges[i]).toEqual([]);
      releaseSteps.forEach((s, j) => { if (s.label.startsWith('Core test suite')) expect(edges[j]).toContain(i); });
    }
  });
  it('the test design audit is off the heavy critical path but still a scheduled phase', () => {
    const edges = buildEdges(releaseSteps);
    const a = labelIndex('Test design audit');
    expect(a).toBeGreaterThanOrEqual(0);
    expect(edges[a]).toEqual([]);
    releaseSteps.forEach((s, j) => { if (j !== a) expect(edges[j]).not.toContain(a); });
  });
  it('a failing audit still fails the run and is reported (collect-all runs everything)', async () => {
    const steps = ['Test design audit x', 'Core test suite y'].map((label) => ({ label }));
    const r = await runDag({ steps, cap: 2, collectAll: true, execute: async (i) => i === 1 });
    expect(r.failedAll).toEqual([0]);
    expect(r.failed).toBe(0);
  });
  it('collect-all runs every phase, reports all failures, never reports a clean pass', async () => {
    const steps = ['Rendered instructions a', 'Skill audit b', 'Core test suite c'].map((label) => ({ label }));
    const ran = [];
    const r = await runDag({ steps, cap: 2, collectAll: true, execute: async (i) => { ran.push(i); return i === 2; } });
    expect(ran.sort()).toEqual([0, 1, 2]);
    expect(r.failedAll.sort()).toEqual([0, 1]);
    expect(r.skipped).toEqual([]);
  });
  it('default mode still stops scheduling after the first failure', async () => {
    const steps = ['Rendered instructions a', 'Core test suite b'].map((label) => ({ label }));
    const r = await runDag({ steps, cap: 1, execute: async () => false });
    expect(r.skipped).toEqual([1]);
  });
});

describe('release DAG concurrency cap', () => {
  it('uses min(cpu/2, mem/1500) clamped 1..4', () => {
    expect(defaultConcurrency({ env: {}, cpus: 16, freeMemMb: 100000 })).toBe(4);
    expect(defaultConcurrency({ env: {}, cpus: 8, freeMemMb: 100000 })).toBe(4);
    expect(defaultConcurrency({ env: {}, cpus: 6, freeMemMb: 100000 })).toBe(3);
    expect(defaultConcurrency({ env: {}, cpus: 16, freeMemMb: 3100 })).toBe(2);
    expect(defaultConcurrency({ env: {}, cpus: 16, freeMemMb: 10 })).toBe(1);
    expect(defaultConcurrency({ env: {}, cpus: 1, freeMemMb: null })).toBe(1);
  });
  it('honours UKIT_VERIFY_CONCURRENCY and ignores invalid values', () => {
    expect(defaultConcurrency({ env: { UKIT_VERIFY_CONCURRENCY: '2' }, cpus: 16, freeMemMb: 100000 })).toBe(2);
    expect(defaultConcurrency({ env: { UKIT_VERIFY_CONCURRENCY: 'x' }, cpus: 16, freeMemMb: 100000 })).toBe(4);
  });
  it('never runs more than cap phases at once and respects edges', async () => {
    const steps = Array.from({ length: 8 }, (_, i) => ({ label: `Core test suite ${i}` }));
    const edges = steps.map((_, i) => (i === 7 ? [0, 1] : []));
    let live = 0; let peak = 0; const finished = new Set(); let depsOk = true;
    const out = await runDag({ steps, edges, cap: 3, execute: async (i) => {
      if (i === 7 && !(finished.has(0) && finished.has(1))) depsOk = false;
      live += 1; peak = Math.max(peak, live); await sleep(15); live -= 1; finished.add(i); return true;
    } });
    expect(peak).toBe(3);
    expect(depsOk).toBe(true);
    expect(out.failed).toBeNull();
    expect(out.skipped).toEqual([]);
  });
  it('cap 1 is strictly sequential', async () => {
    const steps = Array.from({ length: 4 }, (_, i) => ({ label: `x${i}` }));
    let live = 0; let peak = 0;
    await runDag({ steps, cap: 1, edges: steps.map(() => []), execute: async () => { live += 1; peak = Math.max(peak, live); await sleep(5); live -= 1; return true; } });
    expect(peak).toBe(1);
  });
  it('defers starts while canStart is false (memory pressure) but keeps one phase going', async () => {
    const steps = Array.from({ length: 3 }, (_, i) => ({ label: `x${i}` }));
    let live = 0; let peak = 0;
    await runDag({ steps, cap: 3, pollMs: 5, edges: steps.map(() => []), canStart: () => false, execute: async () => { live += 1; peak = Math.max(peak, live); await sleep(5); live -= 1; return true; } });
    expect(peak).toBe(1);
  });
});

describe('release DAG heavy-phase cap', () => {
  it('defaults to min(2, cap); env override wins; 1 is serial', () => {
    expect(heavyConcurrency({ env: {}, cap: 4 })).toBe(2);
    expect(heavyConcurrency({ env: {}, cap: 1 })).toBe(1);
    expect(heavyConcurrency({ env: { UKIT_VERIFY_CONCURRENCY: '4' }, cap: 4 })).toBe(4);
    expect(heavyConcurrency({ env: { UKIT_VERIFY_CONCURRENCY: '1' }, cap: 4 })).toBe(1);
  });
  it('adaptive cap: 2 default, 3 on an idle big machine, 1 under load or low RAM, env wins', () => {
    const base = { env: {}, cap: 4, cpus: 10, freeMemMb: 20000 };
    expect(adaptiveHeavyCap({ ...base, loadavg1: 1 })).toBe(3);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 5 })).toBe(3); // 0.5/core < IDLE_PER_CORE
    expect(adaptiveHeavyCap({ ...base, loadavg1: 6 })).toBe(2); // exactly 0.6/core: strict < keeps 2 lanes
    expect(adaptiveHeavyCap({ ...base, loadavg1: 7 })).toBe(2);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 10 })).toBe(1);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 1, freeMemMb: 4000 })).toBe(2);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 1, freeMemMb: 1000 })).toBe(1);
    expect(adaptiveHeavyCap({ ...base, cpus: 4, loadavg1: 0 })).toBe(2);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 1, cap: 2 })).toBe(2);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 1, cap: 1 })).toBe(1);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 10, env: { UKIT_VERIFY_CONCURRENCY: '3' } })).toBe(3);
  });
  it('adaptive cap discounts the load of the verifier\'s own running heavy phases (no self-throttling)', () => {
    const base = { env: {}, cap: 4, cpus: 10, freeMemMb: 20000 };
    // load 10 on 10 cores with one own phase running: external load 7 -> 0.7/core -> default 2, not 1
    expect(adaptiveHeavyCap({ ...base, loadavg1: 10, runningHeavy: 1 })).toBe(2);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 10, runningHeavy: 0 })).toBe(1);
    // genuine external load still steps down even with own phases running
    expect(adaptiveHeavyCap({ ...base, loadavg1: 13, runningHeavy: 1 })).toBe(1);
    // memory pressure is never discounted
    expect(adaptiveHeavyCap({ ...base, loadavg1: 3, runningHeavy: 1, freeMemMb: 1000 })).toBe(1);
    expect(adaptiveHeavyCap({ ...base, loadavg1: 1, runningHeavy: -5 })).toBe(3);
  });
  it('a function cap that rises mid-run starts held phases without waiting for a finish', async () => {
    const steps = Array.from({ length: 3 }, (_, i) => ({ label: `Core test suite ${i}` }));
    let cap = 1; let firstDone = false; const startedBeforeFirstDone = [];
    setTimeout(() => { cap = 3; }, 20);
    await runDag({ steps, edges: steps.map(() => []), cap: 4, pollMs: 5, heavyCap: () => cap, execute: async (i) => {
      if (i !== 0 && !firstDone) startedBeforeFirstDone.push(i);
      await sleep(i === 0 ? 200 : 10); if (i === 0) firstDone = true; return true;
    } });
    // Without the periodic re-check, phases 1-2 would only start after phase 0 finishes.
    expect(startedBeforeFirstDone.sort()).toEqual([1, 2]);
  });
  it('runDag passes the running heavy count to a function heavyCap', async () => {
    const steps = Array.from({ length: 3 }, (_, i) => ({ label: `Core test suite ${i}` }));
    const seen = [];
    await runDag({ steps, edges: steps.map(() => []), cap: 4, heavyCap: ({ runningHeavy }) => { seen.push(runningHeavy); return 2; }, execute: async () => { await sleep(5); return true; } });
    expect(seen.slice(0, 2)).toEqual([0, 1]);
  });
  it('heavyCap may be a function re-evaluated at each start (step-down never kills running phases)', async () => {
    const steps = Array.from({ length: 4 }, (_, i) => ({ label: `Core test suite ${i}` }));
    let live = 0; let peak = 0; let cap = 2; const caps = [];
    await runDag({ steps, edges: steps.map(() => []), cap: 4, pollMs: 5, heavyCap: () => { caps.push(cap); return cap; }, execute: async (i) => {
      live += 1; peak = Math.max(peak, live); if (i === 0) cap = 1; await sleep(15); live -= 1; return true;
    } });
    expect(peak).toBe(2);
    expect(caps.length).toBeGreaterThan(1);
  });
  it('runs at most heavyCap heavy phases while cheap phases still use the full cap', async () => {
    const steps = [...Array.from({ length: 4 }, (_, i) => ({ label: `Skill audit ${i}` })), ...Array.from({ length: 6 }, (_, i) => ({ label: `Core test suite ${i}` }))];
    let heavy = 0; let peakHeavy = 0; let cheap = 0; let peakCheap = 0;
    await runDag({ steps, edges: steps.map(() => []), cap: 4, heavyCap: 2, execute: async (i) => {
      const isHeavy = steps[i].label.startsWith('Core'); if (isHeavy) { heavy += 1; peakHeavy = Math.max(peakHeavy, heavy); } else { cheap += 1; peakCheap = Math.max(peakCheap, cheap); }
      await sleep(15); if (isHeavy) heavy -= 1; else cheap -= 1; return true;
    } });
    expect(peakHeavy).toBe(2);
    expect(peakCheap).toBeGreaterThan(1);
  });
});

describe('release DAG failure handling', () => {
  it('stops scheduling after the first failure, aborts running phases and reports skipped ones', async () => {
    const steps = Array.from({ length: 5 }, (_, i) => ({ label: `s${i}` }));
    const edges = [[], [], [0, 1], [2], [3]];
    let aborted = false;
    const started = [];
    const out = await runDag({ steps, edges, cap: 2, execute: async (i, signal) => {
      started.push(i);
      if (i === 0) { await sleep(10); return false; }
      await new Promise((r) => { signal.addEventListener('abort', () => { aborted = true; r(); }); setTimeout(r, 500); });
      return true;
    } });
    expect(out.failed).toBe(0);
    expect(aborted).toBe(true);
    expect(started).toEqual([0, 1]);
    expect(out.skipped).toEqual([2, 3, 4]);
  });
  it('a thrown executor counts as failure', async () => {
    const out = await runDag({ steps: [{ label: 'a' }], edges: [[]], cap: 1, execute: async () => { throw new Error('boom'); } });
    expect(out.failed).toBe(0);
  });
});

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-dag-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' })}\n`);
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json']);
  const bin = path.join(root, 'fake-bin');
  fs.mkdirSync(bin);
  return { root, bin };
}
function fakeTool(bin, name, body) { fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(bin, name), 0o755); }
function verify(root, bin, env = {}) {
  const r = spawnSync(process.execPath, [VERIFIER], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4', ...env } });
  const evidence = r.stdout.match(/run evidence ([^\n]+)/)?.[1].trim();
  if (evidence) roots.push(evidence);
  return { r, evidence, run: evidence ? JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8')) : null };
}
const guardOut = (root, resultPath) => { const r = spawnSync(process.execPath, [GUARD, '--verify-result', resultPath, '--review-receipt', path.join(root, 'none.json')], { cwd: root, encoding: 'utf8', timeout: 20_000 }); return `${r.stdout}${r.stderr}`; };

describe('verify-release DAG run evidence', () => {
  it('runs phases concurrently, records canonical order with timestamps and per-phase logs', () => {
    const { root, bin } = fixture();
    fakeTool(bin, 'yarn', `${fakeCoreLaneShell()}\necho "log of $*"; sleep 0.3; exit 0`);
    fakeTool(bin, 'npm', 'exit 0');
    const { r, run, evidence } = verify(root, bin);
    expect(r.status).toBe(0);
    expect(run.phases.map((p) => p.label)).toEqual(releaseSteps.map((s) => s.label));
    run.phases.forEach((p, i) => {
      expect(Date.parse(p.startedAt)).toBeLessThanOrEqual(Date.parse(p.finishedAt));
      expect(fs.readFileSync(path.join(evidence, `phase-${i}.log`), 'utf8')).toBeDefined();
    });
    // heavy phases overlap in time: some pair of phases is running at the same moment
    const spans = run.phases.map((p) => [Date.parse(p.startedAt), Date.parse(p.finishedAt)]);
    const overlap = spans.some((x, i) => spans.some((y, j) => i !== j && x[0] < y[1] && y[0] < x[1] && x[0] !== x[1]));
    expect(overlap).toBe(true);
    run.phases.forEach((p) => { expect(p.candidate).toBe(run.candidate); expect(p.candidateBefore).toBe(run.candidate); expect(p.candidateAfter).toBe(run.candidate); });
    // only the core lanes are handed the shared queue directory
    run.phases.forEach((p, i) => { if (!p.label.startsWith('Core test suite') && p.command === 'yarn') expect(fs.readFileSync(path.join(evidence, `phase-${i}.log`), 'utf8')).not.toMatch(/QDIR=\[.+\]/); });
    expect(r.stdout).toMatch(/START .*Handoff isolated lane/);
    expect(r.stdout).toMatch(/FINISH .*Artifact smoke/);
  });
  it('publish-guard accepts the DAG result.json phase binding; a missing phase is refused', () => {
    const { root, bin } = fixture();
    fakeTool(bin, 'yarn', `${fakeCoreLaneShell()}\nexit 0`); fakeTool(bin, 'npm', 'exit 0');
    const { r, run, evidence } = verify(root, bin);
    expect(r.status).toBe(0);
    const resultPath = path.join(evidence, 'result.json');
    const ok = guardOut(root, resultPath);
    expect(ok).not.toMatch(/phase evidence|official verifier phase|native exit 0|candidate drift/);
    expect(ok).toContain('review receipt not found'); // got past the whole verification-evidence stage
    const missing = path.join(evidence, 'missing.json');
    fs.writeFileSync(missing, JSON.stringify({ ...run, phases: run.phases.slice(0, -1) }));
    expect(guardOut(root, missing)).toContain('phase evidence incomplete');
    const swapped = path.join(evidence, 'swapped.json');
    const phases = run.phases.slice(); [phases[0], phases[1]] = [phases[1], phases[0]];
    fs.writeFileSync(swapped, JSON.stringify({ ...run, phases }));
    expect(guardOut(root, swapped)).toContain('not bound to the real step list');
  });
  it('refuses PASS when every lane exits 0 but a core chunk has no pass marker', () => {
    const { root, bin } = fixture();
    fakeTool(bin, 'yarn', `${fakeCoreLaneShell(3, 2)}\nexit 0`); fakeTool(bin, 'npm', 'exit 0');
    const { r } = verify(root, bin);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/core work queue has 1 chunk\(s\) without a pass marker \(3\)/);
    expect(r.stdout).not.toContain('All release checks passed');
  });
  it('refuses PASS when the core lanes never published a queue', () => {
    const { root, bin } = fixture();
    fakeTool(bin, 'yarn', 'exit 0'); fakeTool(bin, 'npm', 'exit 0');
    const { r } = verify(root, bin);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('core work queue was never published');
  });
  it('first failure stops new phases, prints the failing log tail and never passes', () => {
    const { root, bin } = fixture();
    fakeTool(bin, 'yarn', 'case "$*" in *liveStateDocs*) echo "LIVE-DOC-BOOM"; exit 7;; esac\ncase "$*" in *docs:render*) exit 0;; esac\nsleep 0.3; exit 0');
    fakeTool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin);
    expect(r.status).toBe(7);
    expect(r.stderr).toContain('FAILED at step: Live documentation preflight');
    expect(r.stderr).toContain('LIVE-DOC-BOOM');
    expect(r.stdout).not.toContain('All release checks passed');
    for (const heavy of ['Core test suite', 'Handoff isolated lane', 'Artifact smoke', 'Local package dry-run']) {
      expect(r.stdout).not.toMatch(new RegExp(`START .*${heavy}`));
    }
    expect(run.result).toBe('failed');
    expect(run.phases.length).toBeLessThan(releaseSteps.length);
  });
  it('collect-all: every phase runs, all failures are listed, result.json is failed, exit non-zero', () => {
    const { root, bin } = fixture();
    fakeTool(bin, 'yarn', 'case "$*" in *liveStateDocs*) echo LIVE-BOOM; exit 7;; *skill:audit*) echo SKILL-BOOM; exit 5;; esac\nexit 0');
    fakeTool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin, { UKIT_VERIFY_COLLECT_ALL: '1' });
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/2 of \d+ phase\(s\) failed/);
    expect(r.stderr).toContain('Live documentation preflight');
    expect(r.stderr).toContain('Skill audit');
    expect(r.stdout).toMatch(/START .*Core test suite/);
    expect(r.stdout).not.toContain('All release checks passed');
    expect(run.result).toBe('failed');
    expect(run.phases).toHaveLength(releaseSteps.length);
    expect(run.failedPhases).toHaveLength(2);
  });
  it('a phase finishing after the run failed is discarded, never merged into phases', () => {
    const { root, bin } = fixture();
    const ready = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-dag-')), 'ready'); roots.push(path.dirname(ready)); // outside the tree: a new file there is a changed candidate
    // render fails as soon as a sibling cheap gate is really running; that one exits 0 later.
    fakeTool(bin, 'yarn', `case "$*" in *docs:render*) i=0; while [ ! -e '${ready}' ] && [ $i -lt 100 ]; do sleep 0.1; i=$((i+1)); done; exit 9;; *dead-code*) trap "" TERM; : > '${ready}'; sleep 1.5; exit 0;; esac\nexit 0`);
    fakeTool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin);
    expect(r.status).toBe(9);
    expect(run.result).toBe('failed');
    // Dead-code check starts in the first cheap wave alongside render (cheap-first order).
    const merged = run.phases.map((p) => p.label);
    expect(merged.some((l) => l.startsWith('Dead-code check'))).toBe(false);
    expect((run.discardedPhases ?? []).some((p) => p.label.startsWith('Dead-code check'))).toBe(true);
  });
  it('refuses PASS and says why when the tree mutates mid-run', () => {
    const { root, bin } = fixture();
    fakeTool(bin, 'yarn', 'case "$*" in *consistency/docContracts*) printf x >> package.json;; esac\nexit 0');
    fakeTool(bin, 'npm', 'exit 0');
    const { r, run } = verify(root, bin);
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toContain('candidate changed');
    expect(r.stdout).not.toContain('All release checks passed');
    expect(run.result).toBe('failed');
  });
});
