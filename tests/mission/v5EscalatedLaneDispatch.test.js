// V5-03 #500 — production path: a fix-loop lane-deepening decision (real applyFixLoopEscalation), persisted on the
// session's route state in the router's compact shape (real compactRouteSummary, which keeps the escalation lease),
// is read by the real PreToolUse dispatch hook (dispatchStep) and changes the lane of the dispatch for the LOOPING
// work only. Negative cases: shadow stage, a 'blocked' lane, another session's state, an unrelated dispatch (other
// lane / review), an expired or spent lease, a missing lease, and an incomplete route publication.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { applyFixLoopEscalation } from '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs';
import { compactRouteSummary } from '../../template_project/.claude/ukit/index/route-task.mjs';
import { dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

const cfg = (stage) => ({
  decisionPlane: { enabled: true, stage: 'default', timeoutMs: 500 },
  routing: { escalation: { stage } },
  orchestration: { escalation: { enabled: true, debugLoopThreshold: 2, laneDeepening: true } },
});
// Router lanes of these briefs (modeOnly routeTask): looping work local-fix, unrelated local-build, review-release.
const LOOP = { description: 'footer', prompt: 'Update the copyright year in the footer to 2026.' };
const OTHER = { description: 'toolbar', prompt: 'Rename the label "Save" to "Submit" in the toolbar.' };
const REVIEW = { description: 'review', prompt: 'Review the release candidate diff for security issues before publish.' };

async function decide(config, lane = 'find-cause') {
  const routeSummary = { executionMode: 'local-fix', historySignals: { fixLoopCount: 2, priorAttemptCount: 2, sameSymptomReask: true } };
  await applyFixLoopEscalation({
    routeSummary, config, routeFingerprint: 'fp-500',
    ask: async () => ({ status: 'accepted', answers: [
      { decisionKey: 'lane.deepening.v1', value: lane, validationStatus: 'valid' },
      { decisionKey: 'verification.depth.v1', value: 'runnable', validationStatus: 'valid' },
    ] }),
    appendReceipt: () => {},
  });
  return routeSummary;
}

function writeRouteState(root, sessionId, routeSummary, extra = {}) {
  const f = path.join(root, '.claude', 'ukit', 'skill-router-state.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ sessionId, routeSummary: compactRouteSummary(routeSummary), ...extra }));
}

async function dispatch(c, config, id, brief = LOOP) {
  await dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name: 'Agent', tool_use_id: id, tool_input: { ...brief, subagent_type: 'general' } } });
  return readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data?.toolUseId === id)?.data;
}

describe('V5-03 #500: route escalation reaches the production dispatch', () => {
  it('compactRouteSummary keeps the escalation lease (the hook and the next emission need it)', async () => {
    const lease = compactRouteSummary(await decide(cfg('default'))).escalationLease;
    expect(lease).toMatchObject({ baseLane: 'local-fix', toLane: 'find-cause' });
    expect(lease.expiresAt).toBeGreaterThan(Date.now());
  });

  it('baseline: without an escalated route the dispatch keeps the router lane', async () => {
    const c = await setup('s500');
    expect((await dispatch(c, cfg('default'), 'b0')).lane).toBe('local-fix');
  });

  for (const stage of ['default', 'canary']) {
    it(`stage ${stage}: the looping work's dispatch gets the escalated lane, tier and reason`, async () => {
      const c = await setup('s500');
      const config = cfg(stage);
      const rs = await decide(cfg('default'));
      expect(rs.escalatedLane).toBe('find-cause');
      writeRouteState(c.projectRoot, c.sessionKey, rs);
      const d = await dispatch(c, config, `e-${stage}`);
      expect(d.lane).toBe('find-cause');
      expect(d.tier).toBe('code');
      expect(d.escalatedFrom).toBeUndefined(); // same tier: only the lane deepened
      expect(d.laneReason).toMatch(/^lane local-fix->find-cause fix-loop:/);
    });
  }

  it('an unrelated dispatch in the same session keeps its own lane (other lane, review)', async () => {
    const c = await setup('s500');
    writeRouteState(c.projectRoot, c.sessionKey, await decide(cfg('default')));
    expect((await dispatch(c, cfg('default'), 'u1', OTHER)).lane).toBe('local-build');
    const r = await dispatch(c, cfg('default'), 'u2', REVIEW);
    expect(r.lane).toBe('review-release');
    expect(r.tier).toBe('smart');
  });

  it('stage shadow: the decision is recorded but the dispatch lane does not change', async () => {
    const c = await setup('s500');
    writeRouteState(c.projectRoot, c.sessionKey, await decide(cfg('default')));
    expect((await dispatch(c, cfg('shadow'), 's1')).lane).toBe('local-fix');
  });

  it('an expired, spent or missing lease never changes the lane', async () => {
    const c = await setup('s500');
    const rs = await decide(cfg('default'));
    writeRouteState(c.projectRoot, c.sessionKey, { ...rs, escalationLease: { ...rs.escalationLease, expiresAt: Date.now() - 1 } });
    expect((await dispatch(c, cfg('default'), 'x1')).lane).toBe('local-fix');
    writeRouteState(c.projectRoot, c.sessionKey, { ...rs, escalationLease: { ...rs.escalationLease, remaining: 0 } });
    expect((await dispatch(c, cfg('default'), 'x2')).lane).toBe('local-fix');
    const { escalationLease, ...noLease } = rs;
    writeRouteState(c.projectRoot, c.sessionKey, noLease);
    expect((await dispatch(c, cfg('default'), 'x3')).lane).toBe('local-fix');
  });

  it('a review dispatch is never deepened, even when the review lane itself looped', async () => {
    const c = await setup('s500');
    const rs = await decide(cfg('default'), 'map-impact');
    const now = Date.now();
    writeRouteState(c.projectRoot, c.sessionKey, { ...rs, executionMode: 'review-release', escalatedLane: 'map-impact',
      escalationLease: { ...rs.escalationLease, baseLane: 'review-release', toLane: 'map-impact', expiresAt: now + 60000 } });
    const d = await dispatch(c, cfg('default'), 'r1', REVIEW);
    expect(d.lane).toBe('review-release');
    expect(d.tier).toBe('smart');
  });

  // readRouteState already returns {routePublicationIncomplete} without a routeSummary here; the hook's own check is
  // defence in depth on top of that (no lease → no change either way). This pins the end-to-end behaviour.
  it('an incomplete route publication is not trusted', async () => {
    const c = await setup('s500');
    writeRouteState(c.projectRoot, c.sessionKey, await decide(cfg('default')), { routePersistenceRevision: 'rev-without-sidecar' });
    expect((await dispatch(c, cfg('default'), 'p1')).lane).toBe('local-fix');
  });

  it('a blocked escalation is never used as a lane', async () => {
    const c = await setup('s500');
    const rs = await decide(cfg('default'));
    writeRouteState(c.projectRoot, c.sessionKey, { ...rs, escalatedLane: 'blocked', escalationLease: { ...rs.escalationLease, toLane: 'blocked' } });
    expect((await dispatch(c, cfg('default'), 'k1')).lane).toBe('local-fix');
  });

  it("another session's route state does not change this session's dispatch", async () => {
    const c = await setup('s500');
    writeRouteState(c.projectRoot, 'other-session', await decide(cfg('default')));
    expect((await dispatch(c, cfg('default'), 'o1')).lane).toBe('local-fix');
  });
});
