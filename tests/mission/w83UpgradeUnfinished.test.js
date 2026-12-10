// @test-size medium
// Wave 8 (N=3) V5-08: upgrade with unfinished work. A consumer seeded with predecessor (v5.2.24) mission state holding an
// active goal, a running job and a stopped goal runs the real install pipeline (the step `ukit update` runs in the project),
// is interrupted mid-apply, retries, and the installed runtime the CLI resolves restores the same unfinished work.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { readJournal } from '../../src/core/installJournal.js';
import { goalStatus, stopGoal } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { readPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const FIX = path.join(PKG, 'tests/fixtures/mission/v5.2.24/mission');
const MID = 'M-mxgd630e0d3a';
const roots = [];
afterEach(() => { delete process.env.UKIT_TEST_FAULT_AT; vi.restoreAllMocks(); process.exitCode = 0; while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

const missionDir = (root) => path.join(root, '.ukit', 'storage', 'mission');
function seed({ dropCaches = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w83-upg-'));
  roots.push(root);
  fs.cpSync(FIX, missionDir(root), { recursive: true });
  if (dropCaches) for (const f of ['goal-fold.json', 'plan-fold.json']) fs.rmSync(path.join(missionDir(root), MID, f), { force: true });
  return root;
}
const pathConfig = (root) => ({
  projectRoot: root,
  templatesRoot: path.join(PKG, 'template_project'),
  manifestPath: path.join(PKG, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(root, '.claude', 'ukit', '.ukit', 'install.json'),
  backupRoot: path.join(root, '.claude', 'ukit', '.ukit', 'backups'),
});
const install = (root, version = '9.0.0-test') => runInstallPipeline({ packageVersion: version, pathConfig: pathConfig(root), dryRun: false });
const quiet = () => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'log').mockImplementation(() => {}); };
const cli = async (root, sessionKey, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l), sessionKey }); return lines.join('\n'); };
const snapshotState = (root) => Object.fromEntries(['events.jsonl', 'journal.jsonl', 'meta.json'].map((f) => [f, fs.readFileSync(path.join(missionDir(root), MID, f), 'utf8')]));
const jobsOf = (root) => Object.fromEntries(goalStatus(root, MID, 'codex').jobs.map((j) => [j.taskId, j.status]));

describe('upgrade over predecessor state with unfinished work', { timeout: 60_000 }, () => {
  // V5-08 #401
  it('the real install pipeline leaves predecessor mission events, journal and meta byte for byte and installs the runtime', async () => {
    quiet();
    const root = seed();
    const before = snapshotState(root);
    const r = await install(root);
    expect(r.interruptedRun).toBeNull();
    expect(snapshotState(root)).toEqual(before);
    expect(fs.existsSync(path.join(root, '.claude/ukit/runtime/mission/restore.mjs'))).toBe(true);
    expect(jobsOf(root)).toEqual({ 'bq-old': 'running', 'bq-done': 'completed' });
  });

  // V5-08 #404
  it('an install interrupted mid-apply leaves the work intact, the retry reports the interruption and completes', async () => {
    quiet();
    const root = seed();
    const before = snapshotState(root);
    process.env.UKIT_TEST_FAULT_AT = 'apply';
    await expect(install(root)).rejects.toThrow('UKIT_TEST_FAULT: interrupted at apply');
    delete process.env.UKIT_TEST_FAULT_AT;
    expect(await readJournal(pathConfig(root).installMetaPath)).toMatchObject({ status: 'in-progress', phase: 'apply' });
    expect(snapshotState(root)).toEqual(before);
    const r = await install(root);
    expect(r.interruptedRun).toMatchObject({ interrupted: true, phase: 'apply', version: '9.0.0-test' });
    expect(await readJournal(pathConfig(root).installMetaPath)).toBeNull();
    expect(snapshotState(root)).toEqual(before);
  });

  // V5-08 #213
  it('after the retried upgrade the installed CLI restore shows the open dispatch and the running job of the predecessor goal', async () => {
    quiet();
    const root = seed();
    process.env.UKIT_TEST_FAULT_AT = 'apply';
    await expect(install(root)).rejects.toThrow('interrupted at apply');
    delete process.env.UKIT_TEST_FAULT_AT;
    await install(root);
    const out = await cli(root, 'codex', 'restore');
    expect(out).toContain(`[mission ${MID}]`);
    expect(out).toContain('Run the full test suite and fix failures.');
    expect(out).toContain('goal G-15ad13164a');
    expect(out).toContain('- open job bq-old');
    expect(out).not.toContain('- open job bq-done');
  });

  // V5-08 #417
  it('the CLI resolves the runtime installed in the project, which is byte identical to the packaged template', async () => {
    quiet();
    const root = seed();
    await install(root);
    for (const f of ['restore.mjs', 'goal.mjs', 'store.mjs', 'plan.mjs']) {
      expect(fs.readFileSync(path.join(root, '.claude/ukit/runtime/mission', f), 'utf8')).toBe(fs.readFileSync(path.join(PKG, 'template_project/.claude/ukit/runtime/mission', f), 'utf8'));
    }
    // The installed copy is the one loaded: a replaced installed restore.mjs changes the CLI output.
    fs.writeFileSync(path.join(root, '.claude/ukit/runtime/mission/restore.mjs'), 'export const renderRestore = async () => ({ text: "INSTALLED-COPY-USED", hash: "h", deduped: false, mismatches: [] });\n');
    expect(await cli(root, 'codex', 'restore')).toContain('INSTALLED-COPY-USED');
  });

  // V5-08 #415
  it('preserved behaviour after the upgrade: the predecessor running job still ends through the CLI and new work appends in sequence', async () => {
    quiet();
    const root = seed();
    await install(root);
    expect(await cli(root, 'codex', 'job', 'end', 'bq-old', 'failed')).toContain('job bq-old failed.');
    expect(jobsOf(root)).toEqual({ 'bq-old': 'failed', 'bq-done': 'completed' });
    const seqs = readEvents(root, MID).map((e) => e.seq);
    expect(seqs).toEqual(seqs.map((_, i) => i + 1));
    expect(readEvents(root, MID).filter((e) => e.kind === 'job.end').map((e) => e.data.outcome)).toEqual(['success', 'failure']);
  });

  // V5-08 #402
  it('a stopped goal survives the upgrade as stopped and the restore keeps the STOPPED marker', async () => {
    quiet();
    const root = seed();
    await stopGoal({ projectRoot: root, missionId: MID, sessionKey: 'codex' });
    expect(goalStatus(root, MID, 'codex').stopped).not.toBeNull();
    await install(root);
    const g = goalStatus(root, MID, 'codex');
    expect(g.stopped).not.toBeNull();
    expect(g.jobs.find((j) => j.taskId === 'bq-old').stopRequested).toBe(true);
    expect(await cli(root, 'codex', 'restore')).toContain('[STOPPED]');
  });

  // V5-08 #419
  it('a material input variation: with the fold caches lost the upgraded runtime rebuilds the same jobs from events', async () => {
    quiet();
    const warm = seed();
    const cold = seed({ dropCaches: true });
    await install(cold);
    expect(jobsOf(cold)).toEqual(jobsOf(warm));
    expect(goalStatus(cold, MID, 'codex').dispatches[0]).toMatchObject({ toolUseId: 'pre-1', background: true, status: 'running' });
  });

  // V5-08 #208
  it('the predecessor v1 goal cache is replaced by the current version on first read, never trusted as is', async () => {
    quiet();
    const root = seed();
    const file = path.join(missionDir(root), MID, 'goal-fold.json');
    expect(JSON.parse(fs.readFileSync(file, 'utf8')).v).toBe(1);
    await install(root);
    goalStatus(root, MID, 'codex');
    const after = JSON.parse(fs.readFileSync(file, 'utf8'));
    expect(after.v).toBe(2);
    expect(Object.keys(after.sessions)).toEqual(['codex']);
  });

  // V5-08 #420
  it('the predecessor mission has no plan: the plan view stays absent after the upgrade instead of an invented plan', async () => {
    quiet();
    const root = seed();
    await install(root);
    expect(readPlan(root, MID)).toBeNull();
    expect(await cli(root, 'codex', 'plan', 'show')).not.toContain('PLAN r');
  });

  // V5-08 #410
  it('the restored job state comes from the events, not from a stale cache claiming the job ended', async () => {
    quiet();
    const root = seed();
    const file = path.join(missionDir(root), MID, 'goal-fold.json');
    const snap = JSON.parse(fs.readFileSync(file, 'utf8'));
    const jobs = snap.sessions.codex.jobs.map(([k, v]) => [k, { ...v, status: 'completed' }]);
    fs.writeFileSync(file, JSON.stringify({ ...snap, v: 2, anchorId: 'not-the-event-at-seq', sessions: { codex: { ...snap.sessions.codex, jobs } } }));
    await install(root);
    expect(jobsOf(root)['bq-old']).toBe('running');
  });

  // V5-08 #414
  it('the active session binding of the predecessor store is kept, so the CLI addresses the same mission', async () => {
    quiet();
    const root = seed();
    await install(root);
    const active = JSON.parse(fs.readFileSync(path.join(missionDir(root), 'active.json'), 'utf8'));
    expect(active).toMatchObject({ activeMissionId: MID, sessions: { codex: { missionId: MID } } });
    expect(active.repoRoot).toBeUndefined();
    expect(await cli(root, 'codex', 'restore')).not.toContain('RECONCILE BEFORE MUTATING');
  });
});
