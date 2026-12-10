// V5-08 wave 6: active and stopped work from a v5.2.24 predecessor store survive the current runtime (temp copy of the fixture).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { goalStatus, stopGoal, resumeGoal, jobEnd, jobLiveness, reconcileJobs } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';

const FIX = fileURLToPath(new URL('../fixtures/mission/v5.2.24/mission/', import.meta.url));
const BIN = fileURLToPath(new URL('../../bin/ukit', import.meta.url));
const MID = 'M-mxgd630e0d3a';
const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });
function seed() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w63-pred-'));
  roots.push(root);
  fs.cpSync(FIX, path.join(root, '.ukit', 'storage', 'mission'), { recursive: true });
  return root;
}
const A = (root) => ({ projectRoot: root, missionId: MID, sessionKey: 'codex' });
const bytes = (root) => fs.readFileSync(path.join(root, '.ukit', 'storage', 'mission', MID, 'events.jsonl'), 'utf8');

describe('stopped and active work from a predecessor store', () => {
  // V5-08 #214 #402
  it('a stop on the predecessor store names the open dispatch, keeps the goal id, and the restore says STOPPED', async () => {
    const root = seed();
    const r = await stopGoal(A(root));
    expect(r.ok).toBe(true);
    expect(r.running.map((x) => x.toolUseId)).toEqual(['pre-1']);
    const g = goalStatus(root, MID, 'codex');
    expect(g.stopped).toBeTruthy();
    expect(g.goalId).toBe('G-15ad13164a');
    const text = (await renderRestore({ ...A(root), git: {} })).text;
    expect(text).toContain('[STOPPED]');
    expect(text).toContain('G-15ad13164a');
  });

  // V5-08 #404 #405
  it('after stop and resume the predecessor job keeps its original id and can still be ended exactly once', async () => {
    const root = seed();
    await stopGoal(A(root));
    expect((await resumeGoal(A(root))).resumed).toBe(true);
    expect(goalStatus(root, MID, 'codex').stopped).toBeFalsy();
    expect(goalStatus(root, MID, 'codex').jobs.map((j) => j.taskId).sort()).toEqual(['bq-done', 'bq-old']);
    expect((await jobEnd({ ...A(root), taskId: 'bq-old', status: 'completed' })).ok).toBe(true);
    expect(goalStatus(root, MID, 'codex').jobs.find((j) => j.taskId === 'bq-old').status).toBe('completed');
    const kinds = readEvents(root, MID).map((e) => e.kind);
    expect(kinds.filter((k) => k === 'goal.stop')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'goal.resume')).toHaveLength(1);
  });

  // V5-08 #408
  it('a stop of the predecessor store is idempotent on replay of the resume and never rewrites the original events', async () => {
    const root = seed();
    const original = bytes(root);
    await stopGoal(A(root));
    await resumeGoal(A(root));
    expect((await resumeGoal(A(root))).resumed).toBe(false);
    expect(bytes(root).startsWith(original)).toBe(true);
    expect(readEvents(root, MID).map((e) => e.seq)).toEqual([...Array(readEvents(root, MID).length).keys()].map((i) => i + 1));
  });

  // V5-08 #217 #410
  it('a predecessor job with no recorded process is reported unknown and is never settled as dead by reconcile', async () => {
    const root = seed();
    const live = jobLiveness(A(root)).find((j) => j.taskId === 'bq-old');
    expect(live).toMatchObject({ status: 'running', pid: null, liveness: 'unknown' });
    const rec = await reconcileJobs(A(root));
    expect(rec.find((j) => j.taskId === 'bq-old')).toMatchObject({ settled: false });
    expect(goalStatus(root, MID, 'codex').jobs.find((j) => j.taskId === 'bq-old').status).toBe('running');
  });

  // V5-08 #413 #419
  it('a resume on the upgraded store is refused while another session holds the new controller lease and succeeds once it is released', async () => {
    const root = seed();
    await stopGoal(A(root));
    await acquireController({ projectRoot: root, missionId: MID, sessionKey: 'other' });
    const refused = await resumeGoal(A(root));
    expect(refused).toMatchObject({ ok: false, resumed: false });
    expect(goalStatus(root, MID, 'codex').stopped).toBeTruthy();
    const { releaseController } = await import('../../template_project/.claude/ukit/runtime/mission/controller.mjs');
    await releaseController({ projectRoot: root, missionId: MID, sessionKey: 'other' });
    expect(await resumeGoal(A(root))).toMatchObject({ ok: true, resumed: true });
    expect(goalStatus(root, MID, 'codex').stopped).toBeFalsy();
  });

  // V5-08 #417 #418
  it('the shipped ukit binary reads the predecessor store: status names the mission and the old open job', () => {
    const root = seed();
    const r = spawnSync(process.execPath, [BIN, 'mission', 'job', 'status'], { cwd: root, encoding: 'utf8', timeout: 30000 });
    expect(`${r.stdout}${r.stderr}`).toMatch(/job bq-old running/);
    expect(`${r.stdout}${r.stderr}`).toMatch(/job bq-done/);
  });
});
