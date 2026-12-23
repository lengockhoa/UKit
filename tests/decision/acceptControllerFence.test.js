// V5-03: accept-cache entries are bound to the session controller (lease generation/holder) observed at launch.
// Stub data only; 8 cases (integration budget).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyRouteDecisionAccept, hasAcceptCachedResult, writeAcceptCachedResult, ACCEPT_KEY,
} from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { acquireController } from '../../template_project/.claude/ukit/runtime/mission/controller.mjs';

const CFG = { decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true } } };
const route = () => ({ intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } });
const accepted = (value = 'review') => ({
  status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model',
  answers: [{ decisionKey: ACCEPT_KEY, value, confidence: 0.95, validationStatus: 'valid' }],
});
const MID = 'm-fence';
let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-accept-fence-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

function setActive() {
  const dir = path.join(root, '.ukit', 'storage', 'mission');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: {} }));
}
const lease = (sessionKey, now) => acquireController({ projectRoot: root, missionId: MID, sessionKey, now, ttlMs: 1000 });
async function apply(prompt) {
  const rs = route();
  const outcome = applyRouteDecisionAccept({ rootDir: root, config: CFG, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { rs, outcome };
}

describe('accept entry fenced to the launch-time controller', () => {
  it('no lease: behaviour unchanged, answer applies', async () => {
    writeAcceptCachedResult(root, 'p', accepted());
    const r = await apply('p');
    expect(r.outcome.applied).toBe(true);
    expect(r.rs.intent.kind).toBe('review');
  });

  it('same controller at launch and accept: applies', async () => {
    setActive();
    await lease('A', 1000);
    writeAcceptCachedResult(root, 'p', accepted());
    expect((await apply('p')).rs.intent.kind).toBe('review');
  });

  it('lease takeover between launch and accept: refused with reason, deterministic route stands', async () => {
    setActive();
    await lease('A', 1000);
    writeAcceptCachedResult(root, 'p', accepted());
    await lease('B', 5000); // A expired -> B takes over, generation bumps
    const r = await apply('p');
    expect(r.outcome.applied).toBe(false);
    expect(r.outcome.reason).toBe('controller-changed');
    expect(r.rs.decisionPlane.accept.reason).toBe('controller-changed');
    expect(r.rs.intent.kind).toBe('mutation');
  });

  it('a refused answer is asked again: it stops counting as answered, and the new controller answer applies', async () => {
    setActive();
    await lease('A', 1000);
    writeAcceptCachedResult(root, 'p', accepted());
    expect(hasAcceptCachedResult(root, 'p')).toBe(true);
    await lease('B', 5000);
    expect(hasAcceptCachedResult(root, 'p')).toBe(false);
    expect(hasAcceptCachedResult(root, 'p', { includeStale: true })).toBe(true); // the late path still records why
    writeAcceptCachedResult(root, 'p', accepted('investigation'));
    expect(hasAcceptCachedResult(root, 'p')).toBe(true);
    expect((await apply('p')).rs.intent.kind).toBe('investigation');
  });

  it('launch observation (not write time) is what binds: takeover before a late write is still refused', async () => {
    setActive();
    await lease('A', 1000);
    const launched = { missionId: MID, owner: 'A', generation: 1 };
    await lease('B', 5000);
    writeAcceptCachedResult(root, 'p', accepted(), launched);
    expect((await apply('p')).outcome.reason).toBe('controller-changed');
  });

  it('same holder re-granted after expiry (generation bump) is refused', async () => {
    setActive();
    await lease('A', 1000);
    writeAcceptCachedResult(root, 'p', accepted());
    await lease('A', 9000);
    expect((await apply('p')).outcome.applied).toBe(false);
  });

  it('lease appearing only after a no-lease launch does not fence (opt-in)', async () => {
    writeAcceptCachedResult(root, 'p', accepted());
    setActive();
    await lease('A', 1000);
    expect((await apply('p')).outcome.applied).toBe(true);
  });

  it('a stale entry never leaks into another prompt', async () => {
    setActive();
    await lease('A', 1000);
    writeAcceptCachedResult(root, 'old', accepted());
    await lease('B', 5000);
    const other = await apply('new');
    expect(other.outcome.applied).toBe(false);
    expect(other.outcome.reason).toBe('unavailable');
    expect(other.rs.intent.kind).toBe('mutation');
  });
});
