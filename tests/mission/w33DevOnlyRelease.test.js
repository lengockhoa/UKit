// Wave 3 (N=3) V5-09: development-only applicability - a historic npm release mention is context, not a publish obligation,
// so repeated Stop callbacks never request an irrelevant release; a genuine publish request still stays open.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { readActive, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { closureCheck, wantsPublish } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { setPlan, setCandidate, recordRelease, readPlan, nextStep, updateMilestone } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const hook = (c, payload) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, ...payload } });
const say = (c, prompt) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt });
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
const A = (c, extra = {}) => ({ projectRoot: c.projectRoot, missionId: c.missionId, ...extra });

const DEV = 'Version 1.4.0 was published to npm last week. Fix the rounding bug in src/totals.js.';
const SHIP = 'Fix the rounding bug in src/totals.js and publish the fix to npm.';

async function mission(text) {
  const c = await setup('s1');
  await say(c, text);
  c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
  return c;
}
async function verifyAll(c) {
  const g = await loadGraph(c);
  for (const ac of Object.values(g.state.acs)) g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#totals' });
  await persistGraph(g, c);
}

describe('historic release mention vs release deliverable', () => {
  // V5-09 #125
  it('a historic npm release mention is not a deliverable; a present request to publish is', () => {
    for (const t of ['Last release was published to npm by CI.', 'Version 1.4.0 was published to npm last week.', 'Write the release notes and link them to npm docs.', 'Bản 1.4.0 đã phát hành lên npm tuần trước.']) expect(wantsPublish(t), t).toBe(false);
    for (const t of ['Publish to npm.', 'Release it to npm.', 'Release fx 1.0.1 to npm.', 'Release @acme/fx to npm.', 'Release the fx package v1.0.1 to npm.', 'Now publish 1.4.1 to npm.', 'It was published to npm before; publish the new 1.5.0 to npm too.', 'Hãy đẩy lên npm.']) expect(wantsPublish(t), t).toBe(true);
  });

  // V5-09 #126
  // V5-09 #328
  it('the inapplicable release is recorded from the real scope, with its requirement and reason', async () => {
    const c = await mission(DEV);
    const g = await loadGraph(c);
    const hist = Object.values(g.state.reqs).find((r) => /published to npm/.test(r.text));
    const r = await check(c);
    expect(r.release).toBeUndefined();
    expect(r.releaseScope).toEqual({ applicable: false, requirement: hist.id, reason: 'historic-release-mention' });
    expect(await cli(c, 'close-check')).toContain(`release: not applicable (historic-release-mention, ${hist.id})`);
  });
});

describe('repeated Stop callbacks in a development-only mission', () => {
  // V5-09 #322
  // V5-09 #325
  it('three Stop callbacks with old publication context request no release and add no release obligation', async () => {
    const c = await mission(DEV);
    const outs = [];
    for (let i = 0; i < 3; i += 1) outs.push(await hook(c, { hook_event_name: 'Stop' }));
    for (const o of outs) expect(String(o.stdout || '')).not.toMatch(/publish|release/i);
    const r = await check(c);
    expect(r.items.filter((i) => /release|publish/.test(i))).toEqual([]);
    expect(readEvents(c.projectRoot, c.missionId).some((e) => e.kind === 'mutation.intent' || e.kind === 'release.record')).toBe(false);
  });

  // V5-09 #327
  it('records both outcomes bound to their requirement: dev-only closes on its evidence, a real publish request stays open', async () => {
    const dev = await mission(DEV);
    await verifyAll(dev);
    for (let i = 0; i < 2; i += 1) await hook(dev, { hook_event_name: 'Stop' });
    const d = await check(dev);
    expect(d.verdict).toBe('closable');
    const ship = await mission(SHIP);
    await verifyAll(ship);
    for (let i = 0; i < 2; i += 1) await hook(ship, { hook_event_name: 'Stop' });
    const s = await check(ship);
    const pubReq = Object.values((await loadGraph(ship)).state.reqs).find((r) => wantsPublish(r.text));
    expect(s.verdict).toBe('not-closable');
    expect(s.release).toMatchObject({ code: 'release-receipt-missing', requirement: pubReq.id });
  });

  // V5-09 #137
  // V5-09 #337
  it('a candidate change keeps the dev mission free of release work; a new owner publish request reopens the obligation', async () => {
    const c = await mission(DEV);
    await verifyAll(c);
    await setPlan(A(c, { objective: 'rounding fix', milestones: [{ id: 'M1', title: 'fix' }] }));
    await updateMilestone(A(c, { id: 'M1', status: 'done' }));
    await setCandidate(A(c, { id: 'c2', version: '1.4.1' }));
    expect((await check(c)).verdict).toBe('closable');
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('complete');
    await say(c, 'Now publish 1.4.1 to npm.');
    c.missionId = readActive(c.projectRoot).sessions.s1.missionId;
    const g = await loadGraph(c);
    expect(Object.values(g.state.reqs).some((r) => wantsPublish(r.text))).toBe(true);
    for (const ac of Object.values(g.state.acs)) if (ac.status !== 'verified') g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#totals' });
    await persistGraph(g, c);
    const r = await check(c);
    expect(r.release?.code).toBe('release-receipt-missing');
    expect(r.releaseScope).toBeUndefined();
  });

  // V5-09 #427
  it('no task is declared done from an irrelevant release record', async () => {
    const c = await mission(DEV);
    await setPlan(A(c, { objective: 'rounding fix', milestones: [{ id: 'M1', title: 'fix' }] }));
    await recordRelease(A(c, { version: '1.4.0', verifiedRef: 'old-ci-run' }));
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.unverified.length).toBeGreaterThan(0);
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'milestone', milestone: 'M1' });
  });
});
