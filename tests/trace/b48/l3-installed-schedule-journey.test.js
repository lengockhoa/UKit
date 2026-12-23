// @test-size large
// V5-04 on the installed package: this tree is packed, installed into an isolated prefix/HOME and driven once through the hook
// commands of the installed settings, the installed CLI and the installed helper scripts (_l3-schedule-journey.mjs).
// This file reads the whole sequence.
// Controlled replay: the script plays the primary agent and the workers are child processes; no AI host runs here. The git trees,
// commits, landings, the test suite, its processes and its memory are real.
// Plan: one heavy fixture in beforeAll, every case only reads what it observed, removed in afterAll.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { installAndDrive, readers, verdict } from './_l3-schedule-journey.mjs';

let work; let O; let S; let ev; let row; let start; let endOf; let runs;
beforeAll(async () => { work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l3-sj-')); O = await installAndDrive(work); S = O.steps; ev = O.events; ({ row, start, endOf, runs } = readers(O)); }, 900_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const replay = async (list) => { const dir = fs.mkdtempSync(path.join(work, 'rep-')); const id = ev[0].missionId; const at = path.join(dir, '.ukit/storage/mission', id); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'events.jsonl'), list.map((e) => `${JSON.stringify(e)}\n`).join('')); const { scheduleEvidence } = await import(path.join(O.packageRoot, 'template_project/.claude/ukit/runtime/mission/schedule.mjs')); return scheduleEvidence({ projectRoot: dir, missionId: id }); };

describe('installed scheduling journey', () => {
  it('V5-04:140 the operation goes from the installed package through the registered hook to the scheduler that owns it', () => {
    expect(O.install.exit).toBe(0);
    expect(O.packageRoot.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    for (const rel of ['template_project/.claude/hooks/mission-capture.mjs', 'template_project/.claude/ukit/runtime/mission/schedule.mjs', 'template_project/.claude/ukit/runtime/mission/worktree-binding.mjs', 'template_project/.claude/ukit/index/land-worktree.mjs']) expect(sha(path.join(O.packageRoot, rel)), rel).toBe(sha(path.join(PACKAGE_ROOT, rel)));
    // the hook payload named the launch folder; the scheduler recorded the writer, its own tree and the file it owns
    expect(start('f-alpha').data).toMatchObject({ host: 'claude', files: ['src/f1.js'], isolated: '<root>/w-alpha', worktree: '<root>/w-alpha' });
    expect(S.lands[0]).toMatchObject({ exit: 0, receipt: true });
  });

  it('V5-04:014 work with free files, capacity and memory overlaps; work that lacks one of them waits', () => {
    expect(S.eight.map((x) => x.denied)).toEqual(Array(8).fill(null));
    expect(S.workers.map((w) => w.code)).toEqual(Array(8).fill(0));
    expect(Math.min(...S.workers.map((w) => w.t1))).toBeGreaterThan(Math.max(...S.workers.map((w) => w.t0))); // all eight processes alive together
    expect(S.sameFile.denied).toMatch(/^File src\/contract\.js is being written by running dispatch c-owner/);
    expect(S.heavy.denied).toMatch(/^1 heavy job\(s\) already running/);
    expect(S.pressure.denied).toMatch(/^Memory is low/);
    expect([S.afterOwner, S.heavyAfter, S.recovered].map((x) => x.denied)).toEqual([null, null, null]);
  });

  it('V5-04:015 one primary integrates; the task cap counts a nested worker and a lower host limit wins over it', () => {
    expect(S.during.states).toMatchObject({ active: 8 });
    expect(start('f-theta').data).toMatchObject({ parentAgent: 'agent-alpha', cap: 8, capBound: 'max' });
    expect(S.ninth.denied).toMatch(/^8 subagents already running for this task/);
    expect(S.resumedView.caps.dispatchCap).toBe(2);
    expect(S.waitAgain.denied).toMatch(/^2 subagents already running for this task \(claude host limit\)/);
    expect(start('s-wait2').data).toMatchObject({ cap: 2, capBound: 'host:claude' });
    // one session holds the record, and only it recorded the combined proof
    expect(S.control.takeover).toMatchObject({ exit: 1, out: expect.stringContaining('controller-held; held by jrn-a') });
    expect(new Set(runs('node check.mjs').map((e) => e.sessionKey))).toEqual(new Set(['jrn-a']));
  });

  it('V5-04:099 a finished worker adds its result; readiness changes only when the owner of the task records proof', () => {
    const first = ev.findIndex((e) => e.kind === 'dispatch'); const proof = ev.findIndex((e) => e.kind === 'ac.update' || e.kind === 'task.update');
    const between = ev.slice(first, proof);
    expect(between.filter((e) => e.kind === 'dispatch.end' && e.data.status === 'completed').length).toBeGreaterThanOrEqual(10);
    expect(ev[proof].seq).toBeGreaterThan(endOf('f-theta').seq);
    expect(start('f-theta').data).toMatchObject({ taskId: 'T-1', taskRevision: 1, packet: { anchors: [expect.stringMatching(/^R-1 /)], proof: expect.stringContaining('AC-1') } });
    expect(S.control.held).toMatchObject({ exit: 1, out: expect.stringContaining('controller-held') });
    expect(S.control.afterRelease).toMatchObject({ exit: 0, out: expect.stringContaining('verified AC-2') });
  });

  it('V5-04:203 the owner\'s STOP reaches the running, the nested and the waiting assignment; nothing starts until the owner speaks', () => {
    expect(S.beforeStop.map((x) => x.denied && x.denied.slice(0, 14))).toEqual([null, null, null, 'File src/f5.js']);
    expect(ev.find((e) => e.kind === 'goal.stop').data.running).toEqual(['s-run', 's-nested', 's-writer']);
    expect(start('s-nested').data.parentAgent).toBe('agent-run');
    expect(S.whileStopped.map((x) => x.denied.slice(0, 23))).toEqual(Array(2).fill('Owner STOP is in effect')); // the second one from inside a worker
    expect(['s-run', 's-nested', 's-writer', 's-wait'].map((id) => row(id, S.stopNow).state)).toEqual(['cancelling', 'cancelling', 'cancelling', 'queued']); // the waiting one still waits and never started: see the last line
    expect(S.restoreStopped).toContain('OWNER STOP / BLOCKERS'); expect(S.restoreStopped).toContain('[STOPPED]');
    expect(ev.filter((e) => e.kind === 'dispatch' && e.seq > ev.find((x) => x.kind === 'goal.stop').seq && e.seq < ev.find((x) => x.kind === 'goal.resume').seq && !row(e.data.toolUseId).denial)).toEqual([]);
  });

  it('V5-04:401 late and repeated worker ends are counted once, start nothing and do not touch another project', () => {
    expect([S.endsOnce, S.endsTwice]).toEqual([1, 1]);
    expect(row('s-run', S.stoppedView).state).toBe('terminal'); expect(S.stoppedView.dispatches).toBe(S.stopNow.dispatches);
    expect(S.stoppedView.states.active).toBe(0); expect(S.afterResume.denied).toBeNull();
    expect(S.resumedView.states.active).toBe(2); // the two started after the resume, none of the old ones
    expect(O.otherProject).toEqual({ denied: null, exits: [0, 0] });
  });

  it('V5-04:416 STOP, resume and takeover keep to the project, the owner and the holder of the record', () => {
    expect(O.otherProject.denied).toBeNull(); // same session id in another project: this STOP and these limits do not apply there
    expect(S.control.takeover.out).toContain('controller-held; held by jrn-a'); expect(S.control.handBack.exit).toBe(0);
    expect(S.otherSession).toMatch(/^RECONCILE BEFORE MUTATING: controller lease held by jrn-a/);
    expect(S.resume.exits.every((x) => x === 0)).toBe(true); expect(ev.filter((e) => e.kind === 'goal.resume')).toHaveLength(1);
    expect(S.waitAgain.denied).toContain('claude host limit'); expect(S.waitDone.denied).toBeNull(); // the operation limit holds after the resume too
  });

  it('V5-04:256 the peak of eight is only reported when all eight really overlapped', async () => {
    expect((await replay(ev)).peakConcurrency).toBe(8);
    // the same journal in which the eighth starts after the first has ended
    const late = endOf('f-alpha').ts + 1;
    const partial = ev.map((e) => (e.data?.toolUseId === 'f-theta' && e.kind === 'dispatch' ? { ...e, ts: late, data: { ...e.data, startedAt: late } } : e)).filter((e) => !/^f-ninth/.test(e.data?.toolUseId ?? '')).sort((a, b) => a.ts - b.ts);
    expect((await replay(partial)).peakConcurrency).toBe(7);
  });

  it('V5-04:441 one sequence covers owner and dependents, isolation, the cap, the heavy job, proof, STOP, resume and measurement', () => {
    const at = (kind, id) => ev.findIndex((e) => e.kind === kind && (!id || e.data.toolUseId === id));
    const order = [at('prompt'), at('dispatch', 'c-owner'), at('dispatch.end', 'c-owner'), at('dispatch', 'f-theta'), at('dispatch.end', 'f-theta'), at('goal.job'), at('goal.job.end'), at('dispatch', 'p-three'), at('ac.update'), at('goal.stop'), at('goal.resume'), at('dispatch.end', 's-wait3')];
    expect(order.every((x) => x >= 0)).toBe(true);
    expect([order.slice(0, 5), order.slice(5, 8), order.slice(9)].every((g) => g.every((x, i) => !i || x > g[i - 1]))).toBe(true);
    expect(S.report).toMatchObject({ peakConcurrency: 8, denied: { byReason: { 'file-conflict': 4, 'over-cap': 3, 'heavy-cap': 1, 'memory-pressure': 1, 'owner-stop': 2 } } });
    expect(S.report.waits.samples).toBeGreaterThanOrEqual(3); expect(S.report.states.active).toBe(0);
    expect(verdict(S.fresh)).toEqual(['closable', '3/3']); expect(S.integrateMs).toBeGreaterThan(0);
  });
});
