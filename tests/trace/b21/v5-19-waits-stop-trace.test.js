// b21 lane 6 — V5-19 consequential waits and authentic owner STOP trace, through the real mission runtime and CLI.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { DELAY_REASONS, recordDelayStart, recordDelayEnd, summarizeMissionDelays } from '../../../template_project/.claude/ukit/runtime/mission/delay.mjs';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionOwnerStopFor, standingOwnerStop } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('V5-19 consequential waits', () => {
  it('[V5-19:084] waits on a provider, worktree ownership, a resource or verification are each recorded under their own reason (not folded into "other"), and an unknown reason still falls back to "other"', async () => {
    const c = await setup();
    for (const r of ['provider', 'worktree', 'resource', 'verification']) expect(DELAY_REASONS).toContain(r);
    const reasons = { p1: 'provider', w1: 'worktree', r1: 'resource', v1: 'verification', x1: 'made-up' };
    for (const [id, reason] of Object.entries(reasons)) {
      await recordDelayStart({ ...c, id, reason, note: `waiting on ${reason}` });
      await recordDelayEnd({ ...c, id });
    }
    const sum = summarizeMissionDelays(c.projectRoot, c.missionId);
    expect(Object.fromEntries(sum.intervals.map((i) => [i.id, i.reason]))).toEqual({ p1: 'provider', w1: 'worktree', r1: 'resource', v1: 'verification', x1: 'other' });
    expect(Object.keys(sum.delayMs.byReason).sort()).toEqual(['other', 'provider', 'resource', 'verification', 'worktree']);
    expect(sum.openIntervals).toBe(0);
  });

  it('[V5-19:084] the mission CLI records a worktree-ownership wait with its reason and an unended wait stays open (UNKNOWN), never inferred as finished', async () => {
    const c = await setup();
    const lines = [];
    const run = (...argv) => runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
    await run('capture', 'ship the parser fix');
    await run('delay', 'start', 'wt1', 'worktree', 'worktree held by another session');
    await run('delay', 'start', 'v1', 'verification', 'release gate running');
    await run('delay', 'end', 'wt1');
    const sum = summarizeMissionDelays(c.projectRoot, c.missionId);
    expect(sum.intervals.map((i) => [i.id, i.reason, i.ms === null])).toEqual([['wt1', 'worktree', false], ['v1', 'verification', true]]);
    expect(sum.openIntervals).toBe(1);
    expect(sum.delayMs.byReason.verification).toBe('UNKNOWN');
  });
});

describe('V5-19 STOP trace', () => {
  it('[V5-19:182] an authentic owner STOP is recorded on the owner prompt and fences only the stopping mission session; a system prompt with the same word records no STOP', async () => {
    const c = await setup('owner-sess');
    const send = (prompt, extra = {}) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ...extra } });
    await send('Refactor the parser module');
    await send('stop', { ukit_prompt_origin: 'system' });
    let ps = listPrompts(c.projectRoot, c.missionId);
    expect(ps.map((p) => [p.promptId, p.origin, p.ownerStop])).toEqual([['P-1', 'user', false], ['P-2', 'system', false]]);
    expect(standingOwnerStop(ps)).toBeNull();
    expect(missionOwnerStopFor(c.projectRoot, [c.sessionKey])).toBe(false);
    await send('stop');
    ps = listPrompts(c.projectRoot, c.missionId);
    expect(ps.at(-1)).toMatchObject({ promptId: 'P-3', origin: 'user', ownerStop: true });
    expect(standingOwnerStop(ps)).toEqual({ promptId: 'P-3' });
    // fence scope: the session bound to this mission is fenced; an unbound session id is not
    expect(missionOwnerStopFor(c.projectRoot, [c.sessionKey])).toBe(true);
    expect(missionOwnerStopFor(c.projectRoot, ['some-other-session'])).toBe(false);
    // a new owner task lifts the fence
    await send('Continue the parser refactor now');
    expect(standingOwnerStop(listPrompts(c.projectRoot, c.missionId))).toBeNull();
    expect(missionOwnerStopFor(c.projectRoot, [c.sessionKey])).toBe(false);
  });
});
