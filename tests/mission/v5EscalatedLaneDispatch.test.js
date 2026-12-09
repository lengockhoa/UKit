// V5-03 #500 — production path: a fix-loop lane-deepening decision (real applyFixLoopEscalation), persisted on the
// session's route state in the router's compact shape (real compactRouteSummary), is read by the real PreToolUse
// dispatch hook (dispatchStep) and changes the lane recorded for the subagent dispatch. Negative cases: shadow
// stage, a 'blocked' lane, and another session's route state never change the dispatch.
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
const PROMPT = 'Update the copyright year in the footer to 2026.';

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

function writeRouteState(root, sessionId, routeSummary) {
  const f = path.join(root, '.claude', 'ukit', 'skill-router-state.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ sessionId, routeSummary: compactRouteSummary(routeSummary) }));
}

async function dispatch(c, config, id) {
  await dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name: 'Agent', tool_use_id: id, tool_input: { description: 'footer', prompt: PROMPT, subagent_type: 'general' } } });
  return readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data?.toolUseId === id)?.data;
}

describe('V5-03 #500: route escalation reaches the production dispatch', () => {
  it('baseline: without an escalated route the dispatch keeps the router lane', async () => {
    const c = await setup('s500');
    const d = await dispatch(c, cfg('default'), 'b0');
    expect(d.lane).toBe('local-fix');
  });

  it('stage default: the persisted escalatedLane becomes the dispatch lane, with tier and reason', async () => {
    const c = await setup('s500');
    const config = cfg('default');
    const rs = await decide(config);
    expect(rs.escalatedLane).toBe('find-cause');
    writeRouteState(c.projectRoot, c.sessionKey, rs);
    const d = await dispatch(c, config, 'e1');
    expect(d.lane).toBe('find-cause');
    expect(d.tier).toBe('code');
    expect(d.escalatedFrom).toBeUndefined(); // same tier: only the lane deepened
    expect(d.laneReason).toMatch(/^lane local-fix->find-cause fix-loop:/);
  });

  it('stage shadow: the decision is recorded but the dispatch lane does not change', async () => {
    const c = await setup('s500');
    writeRouteState(c.projectRoot, c.sessionKey, await decide(cfg('default')));
    const d = await dispatch(c, cfg('shadow'), 's1');
    expect(d.lane).toBe('local-fix');
  });

  it('a blocked escalation is never used as a lane', async () => {
    const c = await setup('s500');
    writeRouteState(c.projectRoot, c.sessionKey, { executionMode: 'local-fix', escalatedLane: 'blocked', escalateReason: 'fix-loop: exhausted' });
    const d = await dispatch(c, cfg('default'), 'k1');
    expect(d.lane).toBe('local-fix');
  });

  it("another session's route state does not change this session's dispatch", async () => {
    const c = await setup('s500');
    const config = cfg('default');
    writeRouteState(c.projectRoot, 'other-session', await decide(config));
    const d = await dispatch(c, config, 'o1');
    expect(d.lane).toBe('local-fix');
  });
});
