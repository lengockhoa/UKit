// @test-size small
// V5-14 wave 10: a release grant is bound to action, version, candidate and channel; a changed candidate or channel
// invalidates it, owner STOP wins, and the guard names exactly what is missing. Temp dirs only.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, grantRelease, readPlan, guardCommand, publishDecision, explainMissing, publishChannel,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(() => cleanRoots());
const ready = async (c, gates = ['release-grant']) => {
  await setPlan({ ...c, objective: 'ship', milestones: [{ id: 'M1', title: 'a' }], releaseGates: gates });
  await setCandidate({ ...c, id: 'cand-A', version: '5.0.1' });
};
const st = (c) => readPlan(c.projectRoot, c.missionId);

describe('V5-14 grant bound to candidate, version and channel', () => {
  // V5-14 #141
  it('a grant for the current candidate and version makes the publish eligible', async () => {
    const c = await setup('b1'); await ready(c);
    expect(publishDecision(st(c), { version: '5.0.1' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    await grantRelease({ ...c, version: '5.0.1', by: 'owner' });
    expect(publishDecision(st(c), { version: '5.0.1' })).toEqual({ decision: 'eligible', missing: [] });
  });

  // V5-14 #141 #215
  it('a new candidate makes the earlier grant stale and the explanation names the superseded candidate', async () => {
    const c = await setup('b2'); await ready(c);
    await grantRelease({ ...c, version: '5.0.1' });
    await setCandidate({ ...c, id: 'cand-B', version: '5.0.1' });
    expect(publishDecision(st(c), { version: '5.0.1' }).decision).toBe('not-eligible');
    expect(explainMissing(st(c), { version: '5.0.1' })).toEqual(['release-grant: bound to superseded candidate cand-A, current is cand-B']);
    await grantRelease({ ...c, version: '5.0.1' });
    expect(publishDecision(st(c), { version: '5.0.1' }).decision).toBe('eligible');
  });

  // V5-14 #215
  it('a latest grant does not cover a next channel publish and the explanation says which was granted', async () => {
    const c = await setup('b3'); await ready(c);
    await grantRelease({ ...c, version: '5.0.1' });
    expect(publishDecision(st(c), { version: '5.0.1', channel: 'next' }).decision).toBe('not-eligible');
    expect(explainMissing(st(c), { version: '5.0.1', channel: 'next' })).toEqual(['release-grant: granted for publish@5.0.1, not publish@5.0.1#next']);
  });

  // V5-14 #215
  it('a channel grant covers exactly that channel and not latest', async () => {
    const c = await setup('b4'); await ready(c);
    await grantRelease({ ...c, version: '5.0.1', channel: 'next' });
    expect(st(c).evidence.find((e) => e.kind === 'release-grant').ref).toBe('publish@5.0.1#next');
    expect(publishDecision(st(c), { version: '5.0.1', channel: 'next' }).decision).toBe('eligible');
    expect(publishDecision(st(c), { version: '5.0.1', channel: 'latest' }).decision).toBe('not-eligible');
  });

  // V5-14 #135
  it('the guard refuses a publish with the missing gate and allows it after the matching grant', async () => {
    const c = await setup('b5'); await ready(c);
    expect(guardCommand('npm publish', { st: st(c) })).toMatchObject({ allowed: false, kind: 'publish', reason: 'release-gate', missing: ['release-grant'] });
    await grantRelease({ ...c, version: '5.0.1' });
    expect(guardCommand('npm publish', { st: st(c) }).allowed).toBe(true);
  });

  // V5-14 #135
  it('the guard reads the dist tag from the command so a next publish needs a next grant', async () => {
    const c = await setup('b6'); await ready(c);
    await grantRelease({ ...c, version: '5.0.1' });
    expect(guardCommand('npm publish --tag next', { st: st(c) })).toMatchObject({ allowed: false, reason: 'release-gate' });
    await grantRelease({ ...c, version: '5.0.1', channel: 'next' });
    expect(guardCommand('npm publish --tag next', { st: st(c) }).allowed).toBe(true);
  });

  // V5-14 #135
  it('an unsettled channel is refused even when a grant exists instead of guessing latest', async () => {
    const c = await setup('b7'); await ready(c);
    await grantRelease({ ...c, version: '5.0.1' });
    expect(guardCommand('npm publish --tag $T', { st: st(c) })).toMatchObject({ allowed: false, reason: 'channel-unverified' });
    expect(publishChannel('npm publish --tag a --tag b').ok).toBe(false);
    expect(publishChannel('npm publish', 'beta')).toEqual({ ok: true, channel: 'beta', source: 'config' });
  });

  // V5-14 #135
  it('an owner STOP refuses a publish even with every gate and grant in place', async () => {
    const c = await setup('b8'); await ready(c);
    await grantRelease({ ...c, version: '5.0.1' });
    expect(guardCommand('npm publish', { st: st(c), stop: true })).toMatchObject({ allowed: false, reason: 'owner-stop' });
  });

  // V5-14 #141
  it('a release already verified on the registry is never republished even with a fresh grant', async () => {
    const c = await setup('b9'); await ready(c);
    await grantRelease({ ...c, version: '5.0.1' });
    expect(publishDecision(st(c), { version: '5.0.1', registryVersion: '5.0.1' }).decision).toBe('published-unverified');
  });

  // V5-14 #215
  it('failed evidence never satisfies a gate and passing evidence goes stale when the candidate changes', async () => {
    const c = await setup('b10'); await ready(c, ['review']);
    await addEvidence({ ...c, kind: 'review', ref: 'r', ok: false });
    expect(publishDecision(st(c), { version: '5.0.1' }).missing).toEqual(['review']);
    await addEvidence({ ...c, kind: 'review', ref: 'r2' });
    expect(publishDecision(st(c), { version: '5.0.1' }).missing).toEqual([]);
    await setCandidate({ ...c, id: 'cand-B', version: '5.0.1' });
    expect(publishDecision(st(c), { version: '5.0.1' }).missing).toEqual(['review']);
  });
});
