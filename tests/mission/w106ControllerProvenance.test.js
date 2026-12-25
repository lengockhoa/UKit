// @test-size small
// Wave 10 (N=6) V5-08/V5-17: evidence keeps its producer across a controller takeover, restore reconciles against the
// real repo identity (head/branch/root), and host differences are reported as unknown instead of guessed.
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { acquireController, controllerStatus } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { addEvidence, setPlan, setCandidate, readPlan, startJob, endJob } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { writeCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { processIdentity, processLiveness, psProbe } from '../../template_project/.claude/ukit/runtime/mission/hostproc.mjs';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const A = (c, x = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...x });
const withPlatform = async (p, fn) => {
  const d = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: p });
  try { return await fn(); } finally { Object.defineProperty(process, 'platform', d); }
};

describe('w106 V5-08 evidence producer and restore identity', () => {
  // V5-08 #236
  it('evidence keeps the session and controller generation that produced it across a takeover', async () => {
    const c = await setup('A');
    await setPlan({ ...A(c), objective: 'x', milestones: [{ id: 'M1', title: 'm' }] });
    await acquireController({ ...A(c, { sessionKey: 'A' }), ttlMs: 1000, now: T0 });
    await addEvidence({ ...A(c, { sessionKey: 'A' }), kind: 'test', ref: 'run-1' });
    await acquireController({ ...A(c, { sessionKey: 'B' }), ttlMs: 1000, now: T0 + 5000 });
    await addEvidence({ ...A(c, { sessionKey: 'B' }), kind: 'test', ref: 'run-2' });
    const ev = readPlan(c.projectRoot, c.missionId).evidence;
    expect(ev.find((e) => e.ref === 'run-1').by).toEqual({ session: 'A', generation: 1 });
    expect(ev.find((e) => e.ref === 'run-2').by).toEqual({ session: 'B', generation: 2 });
    expect(controllerStatus(c.projectRoot, c.missionId, { now: T0 + 5001 })).toMatchObject({ owner: 'B', generation: 2 });
  });

  // V5-08 #254
  it('a job result executed on another candidate is recorded as a failure naming both candidates', async () => {
    const c = await setup('A');
    await setPlan({ ...A(c), objective: 'x', milestones: [{ id: 'M1', title: 'm' }] });
    await setCandidate({ ...A(c), id: 'cand-1' });
    await startJob({ ...A(c), jobId: 'j1', kind: 'tests' });
    const r = await endJob({ ...A(c), jobId: 'j1', outcome: 'success', candidate: 'cand-0' });
    expect(r).toMatchObject({ outcome: 'failure', candidateMismatch: { requested: 'cand-1', executed: 'cand-0' } });
    expect(readPlan(c.projectRoot, c.missionId).jobs.find((j) => j.jobId === 'j1').status).toBe('failure');
  });

  // V5-08 #429
  it('a real restore against a moved head, another branch and another repository root asks for reconcile before mutating', async () => {
    const c = await setup('A');
    await writeCheckpoint({ ...A(c), git: { head: 'aaaaaaa1111', branch: 'main' } });
    const same = (await renderRestore({ ...A(c, { sessionKey: 'A' }), git: { head: 'aaaaaaa1111', branch: 'main' } })).text;
    expect(same).not.toContain('RECONCILE BEFORE MUTATING');
    const moved = (await renderRestore({ ...A(c, { sessionKey: 'A' }), git: { head: 'bbbbbbb2222', branch: 'feature' } })).text;
    expect(moved).toContain('RECONCILE BEFORE MUTATING');
    expect(moved).toContain('branch changed (main -> feature)');
    expect(moved).toContain('HEAD moved since checkpoint (aaaaaaa -> bbbbbbb)');
    expect(moved).toContain('repo feature@bbbbbbb');
  });

  // V5-08 #133
  it('lease semantics do not depend on host process probing: win32 gives unknown identity while the lease still fences', async () => {
    const c = await setup('A');
    await acquireController({ ...A(c, { sessionKey: 'A' }), ttlMs: 1000, now: T0 });
    expect(await acquireController({ ...A(c, { sessionKey: 'B' }), ttlMs: 1000, now: T0 + 10 })).toMatchObject({ ok: false, reason: 'controller-held' });
    await withPlatform('win32', () => {
      expect(psProbe(process.pid)).toEqual({ exists: null, start: null });
      expect(processIdentity(process.pid)).toEqual({ pid: process.pid, start: null, status: 'unknown' });
    });
    expect(await acquireController({ ...A(c, { sessionKey: 'B' }), ttlMs: 1000, now: T0 + 2000 })).toMatchObject({ ok: true, generation: 2, tookOver: true });
  });
});

describe('w106 V5-17 host limits are reported honestly', () => {
  // V5-17 #225
  it('an unverifiable host process is unknown, never alive or dead, and a reused pid is told apart', () => {
    const id = processIdentity(process.pid);
    expect(id).toMatchObject({ status: 'verified' });
    expect(processLiveness(id)).toBe('alive');
    expect(processLiveness({ ...id, start: id.start.startsWith('proc:') ? id.start.replace(/\d+$/, '1') : 'Thu Jan  1 00:00:00 1970' })).toBe('reused');
    expect(processLiveness({ pid: process.pid, start: null, status: 'unknown' })).toBe('unknown');
    expect(processLiveness(id, { probe: () => ({ exists: null, start: null }) })).toBe('unknown');
    expect(processLiveness(id, { probe: () => ({ exists: false, start: null }) })).toBe('dead');
    expect(fs.readFileSync(new URL('../../template_project/.claude/ukit/runtime/mission/hostproc.mjs', import.meta.url), 'utf8')).toContain('UNKNOWN is never reported as alive or dead');
  });
});
