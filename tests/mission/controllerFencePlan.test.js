// V5-08: the controller lease fence also covers plan-level and evidence writes (library, hook path, Codex CLI path).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import * as plan from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const T0 = 1_800_000_000_000;
const TTL = 60_000;
const base = (c, sessionKey) => ({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey });
const start = async () => {
  const c = await setup('A');
  await runHook({ projectRoot: c.projectRoot, deadlineMs: 3000, payload: { session_id: 'A', hook_event_name: 'UserPromptSubmit', prompt: 'Run the full test suite and fix failures.' } });
  return c;
};

describe('controller fence on plan writes', () => {
  it('plan writes are unchanged with no lease, for any session', async () => {
    const c = await start();
    expect((await plan.setPlan({ ...base(c, 'B'), objective: 'o', milestones: [{ id: 'm1' }] })).ok).toBe(true);
    expect((await plan.updateMilestone({ ...base(c, 'B'), id: 'm1', status: 'done' })).ok).toBe(true);
    expect((await plan.addEvidence({ ...base(c, 'B'), kind: 'test', ref: 'r' })).ok).toBe(true);
  });
  it('non-controller plan writes (milestone, blocker, intent, receipt, job, evidence) are refused; holder proceeds', async () => {
    const c = await start();
    await plan.setPlan({ ...base(c, 'A'), objective: 'o', milestones: [{ id: 'm1' }] });
    await acquireController({ ...base(c, 'A'), ttlMs: 10 * 60_000 });
    const calls = [
      plan.updateMilestone({ ...base(c, 'B'), id: 'm1', status: 'done' }),
      plan.setPlanBlocker({ ...base(c, 'B'), id: 'b1', cause: 'x' }),
      plan.intendMutation({ ...base(c, 'B'), id: 'i1', action: 'a' }),
      plan.confirmMutation({ ...base(c, 'B'), id: 'i1', outcome: 'success' }),
      plan.startJob({ ...base(c, 'B'), jobId: 'j1', kind: 'k' }),
      plan.addEvidence({ ...base(c, 'B'), kind: 'test', ref: 'r' }),
    ];
    for (const r of await Promise.all(calls)) expect(r).toMatchObject({ ok: false, reason: 'controller-held', controllerHeld: true });
    expect(plan.readPlan(c.projectRoot, c.missionId).milestones.find((m) => m.id === 'm1').status).not.toBe('done');
    expect((await plan.updateMilestone({ ...base(c, 'A'), id: 'm1', status: 'done' })).ok).toBe(true);
    expect((await plan.addEvidence({ ...base(c, 'A'), kind: 'test', ref: 'r' })).ok).toBe(true);
  });
  it('a stale controller generation after takeover is refused for plan writes', async () => {
    const c = await start();
    await acquireController({ ...base(c, 'A'), ttlMs: TTL, now: T0 });
    await acquireController({ ...base(c, 'B'), ttlMs: 10 * 60_000, now: T0 + TTL + 1 });
    // B took over as generation 2 (heartbeat in the future vs the real clock, so it stays active) and A is fenced
    expect(await plan.setNext({ ...base(c, 'A'), action: 'x', controllerGeneration: 1 })).toMatchObject({ ok: false, reason: 'controller-held' });
    expect((await plan.setNext({ ...base(c, 'B'), action: 'x', controllerGeneration: 2 })).ok).toBe(true);
  });
  it('hook path: a playbook-reply evidence write from a non-controller session is not recorded', async () => {
    const c = await start();
    await plan.setPlan({ ...base(c, 'A'), objective: 'o', milestones: [{ id: 'm1' }] });
    const hooks = await import('../../template_project/.claude/ukit/runtime/mission/hooks.mjs');
    const pb = path.join(c.projectRoot, 'pb.md');
    fs.copyFileSync(path.resolve('template_user/playbooks/bug-fix.md'), pb);
    const evCount = () => (plan.readPlan(c.projectRoot, c.missionId)?.evidence || []).filter((e) => e.kind === 'playbook-reply').length;
    const reply = () => hooks.replyCheckStep({ projectRoot: c.projectRoot, payload: { session_id: 'A' }, replyText: 'no', playbookId: 'bug-fix', playbookFile: pb });
    await reply();
    expect(evCount()).toBe(1); // control: no lease, recorded as before
    await acquireController({ ...base(c, 'B'), ttlMs: 10 * 60_000 }); // another session now holds the lease
    await reply();
    expect(evCount()).toBe(1); // session A (non-controller) is fenced
  });
});

describe('controller fence on the Codex CLI path', () => {
  let root; let lines;
  const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
  const out = () => lines.join('\n');
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-mission-fence-')); lines = []; process.exitCode = 0; });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

  it('plan and verify writes: unchanged without a lease, refused for a non-controller with one', async () => {
    await run('capture', 'Add a CSV export to the reports page.');
    lines = []; await run('--session', 'other', 'plan', 'next', 'do-a-thing');
    expect(out()).toMatch(/plan next action set failed|next action set/); // no lease: allowed
    expect(process.exitCode).toBe(0);
    await run('controller', 'acquire');
    lines = []; await run('--session', 'other', 'plan', 'milestone', 'm1', 'done');
    expect(out()).toMatch(/refused \(controller-held\).*controller lease/);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0; lines = [];
    await run('--session', 'other', 'verify', 'all', 'test', 'some-ref');
    expect(out()).toMatch(/refused \(controller-held\).*only the controller may record evidence/);
    expect(process.exitCode).toBe(1);
    process.exitCode = 0; lines = [];
    await run('verify', 'all', 'test', 'some-ref');
    expect(out()).not.toMatch(/controller-held/);
  });
});
