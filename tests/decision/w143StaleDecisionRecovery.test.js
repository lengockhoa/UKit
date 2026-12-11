// @test-size medium
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyRouteDecisionAccept, hasAcceptCachedResult, writeAcceptCachedResult, ACCEPT_KEY,
} from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';

const cfg = (stage = 'default', accept = { enabled: true }) => ({ decisionPlane: { enabled: true, stage, accept } });
const route = (floor = 'normal') => ({ intent: { kind: 'mutation' }, riskFloor: { floor } });
const res = (value = 'review', extra = {}) => ({
  status: 'accepted', contractVersion: 'c1', observedModel: 'stub',
  answers: [{ decisionKey: ACCEPT_KEY, value, confidence: 0.95, validationStatus: 'valid', ...extra }],
});
const MID = 'm-stale';
let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'w143-stale-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const cacheFile = () => path.join(root, '.ukit', 'storage', 'cache', 'accept-decisions.json');
const setActive = () => {
  const dir = path.join(root, '.ukit', 'storage', 'mission');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: {} }));
};
const lease = (sessionKey, now) => acquireController({ projectRoot: root, missionId: MID, sessionKey, now, ttlMs: 1000 });
const apply = async (rs, prompt = 'p', config = cfg()) => {
  const out = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await out?.logged;
  return out;
};

describe('V5-03 stale decision validation and recovery', () => {
  // V5-03 #201
  it('a cached answer is revalidated at apply time: a high-risk route refuses a cached informational answer and keeps the deterministic kind', async () => {
    writeAcceptCachedResult(root, 'p', res('informational'));
    const rs = route('high-risk');
    const out = await apply(rs);
    expect(out.applied).toBe(false);
    expect(out.reason).toBe('guard-blocked');
    expect(rs.intent.kind).toBe('mutation');
    expect(rs.decisionPlane.accept).toMatchObject({ applied: false, reason: 'guard-blocked', previousValue: 'mutation', appliedValue: 'mutation' });
    const ok = route('normal');
    writeAcceptCachedResult(root, 'p2', res('informational'));
    expect((await apply(ok, 'p2')).applied).toBe(true);
    expect(ok.intent.kind).toBe('informational');
  });

  // V5-03 #201
  it('a cached answer that lost its validity is refused with the exact typed reason instead of applying', async () => {
    const cases = [
      [res('review', { confidence: 0.3 }), 'low-confidence'],
      [res('not-a-kind'), 'off-candidate'],
      [res('review', { validationStatus: 'invalid' }), 'invalid-answer'],
    ];
    for (const [result, reason] of cases) {
      const rs = route();
      writeAcceptCachedResult(root, `p-${reason}`, result);
      const out = await apply(rs, `p-${reason}`);
      expect({ reason, got: out.reason, applied: out.applied }).toEqual({ reason, got: reason, applied: false });
      expect(rs.intent.kind).toBe('mutation');
    }
  });

  // V5-03 #201
  it('only definitive gateway answers are cached so a timeout is retried while an accepted answer is reused once', () => {
    writeAcceptCachedResult(root, 'p', { status: 'timeout', answers: [] });
    writeAcceptCachedResult(root, 'q', { status: 'unavailable' });
    expect(hasAcceptCachedResult(root, 'p')).toBe(false);
    expect(hasAcceptCachedResult(root, 'q')).toBe(false);
    writeAcceptCachedResult(root, 'r', res());
    expect(hasAcceptCachedResult(root, 'r')).toBe(true);
    expect(hasAcceptCachedResult(root, 'other prompt')).toBe(false);
  });

  // V5-03 #413
  it('precise failure reason: a lease takeover is reported as controller-changed in route receipt and the deterministic route is the fallback', async () => {
    setActive();
    await lease('A', 1000);
    writeAcceptCachedResult(root, 'p', res());
    await lease('B', 5000);
    const rs = route();
    const out = await apply(rs);
    expect(out.reason).toBe('controller-changed');
    expect(rs.decisionPlane.accept.reason).toBe('controller-changed');
    expect(rs.decisionPlane.accept.appliedValue).toBe('mutation');
    expect(rs.intent.kind).toBe('mutation');
  });

  // V5-03 #413
  it('correct resumption: the same controller generation resumes and applies, and a corrupt cache file recovers to an unavailable receipt', async () => {
    setActive();
    await lease('A', 1000);
    writeAcceptCachedResult(root, 'p', res());
    const rs = route();
    expect((await apply(rs)).applied).toBe(true);
    expect(rs.intent.kind).toBe('review');
    fs.writeFileSync(cacheFile(), '{not json');
    const rs2 = route();
    const out = await apply(rs2);
    expect(out.reason).toBe('unavailable');
    expect(rs2.intent.kind).toBe('mutation');
    writeAcceptCachedResult(root, 'p', res());
    expect(JSON.parse(fs.readFileSync(cacheFile(), 'utf8')).entries).toBeTypeOf('object');
  });

  // V5-03 #413
  it('mode and configuration coverage: shadow stage or disabled accept never reads the cache and leave the route byte identical', async () => {
    writeAcceptCachedResult(root, 'p', res());
    for (const config of [cfg('shadow'), cfg('off'), cfg('default', { enabled: false }), {}]) {
      const rs = route();
      const before = JSON.stringify(rs);
      const out = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: 'p' });
      expect(out).toBeNull();
      expect(JSON.stringify(rs)).toBe(before);
    }
  });
});
