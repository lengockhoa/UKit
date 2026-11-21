// WP5: mission continuity gate in the stop coordinator.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { evaluateMissionGate } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const RELEASE = { decision: null, terminalOutcome: 'COMPLETE_AND_STOP', policies: [] };
const gate = (c, merged = RELEASE, extra = {}) => evaluateMissionGate({ merged, projectRoot: c.projectRoot, payload: { session_id: c.sessionKey }, ...extra });

async function withTask(c) {
  await feed(c, 'Please add a CSV export to the reports page');
  const g = await loadGraph(c);
  return g;
}
function writeLedger(c, receipts) {
  const dir = path.join(c.projectRoot, '.ukit', 'storage', 'cache', 'exec-ledger');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'l.json'), JSON.stringify({ receipts }));
}

describe('evaluateMissionGate', () => {
  it('owner STOP always releases', async () => {
    const c = await setup();
    await withTask(c);
    const out = await gate(c, RELEASE, { ownerStop: true });
    expect(out.decision).toBeNull();
  });
  it('no mission / disabled is a no-op', async () => {
    const c = await setup();
    expect((await gate(c)).decision).toBeNull();
    await withTask(c);
    fs.mkdirSync(path.join(c.projectRoot, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(c.projectRoot, '.ukit', 'storage', 'config.json'), JSON.stringify({ mission: { enabled: false } }));
    expect((await gate(c)).decision).toBeNull();
  });
  it('incomplete mission with a READY task continues, naming <=3 items', async () => {
    const c = await setup();
    const g = await withTask(c);
    for (const t of ['a', 'b', 'c', 'd']) g.addTask({ reqIds: Object.keys(g.state.reqs).slice(0, 1), title: `extra ${t}` });
    await persistGraph(g, c);
    const out = await gate(c);
    expect(out.decision).toBe('block');
    expect(out.policyOwner).toBe('mission-gate');
    expect(out.reason).toMatch(/\+\d+ more/);
    expect((out.reason.split('Next: ')[1].split('.')[0].split('; ')).length).toBeLessThanOrEqual(3);
  });
  it('R6-1: a completion WAIT on a pending background job/agent releases the mission gate with an advisory', async () => {
    const c = await setup();
    await withTask(c);
    const waiting = { decision: null, systemMessage: 'UKit WAIT: background job b1 is pending.', waitingOn: 'b1', policies: [] };
    const out = await gate(c, waiting);
    expect(out.decision).toBeNull();
    expect(out.systemMessage).toMatch(/UKit WAIT/);
    expect(out.systemMessage).toMatch(/\[ukit-mission\] waiting on b1/);
    // without the wait the same mission still blocks
    expect((await gate(c)).decision).toBe('block');
  });
  it('does not double-block an existing block', async () => {
    const c = await setup();
    await withTask(c);
    const prior = { decision: 'block', reason: 'x', policyOwner: 'completion-gate' };
    expect(await gate(c, prior)).toBe(prior);
  });
  it('hypothesis / todo-completed work is not complete', async () => {
    const c = await setup();
    const g = await withTask(c);
    for (const t of Object.values(g.state.tasks)) g.setTaskStatus(t.id, 'done_unverified');
    await persistGraph(g, c);
    expect(g.isComplete().complete).toBe(false);
    const out = await gate(c);
    expect(out.decision).toBe('block');
  });
  it('complete with ledger evidence releases and records evidence', async () => {
    const c = await setup();
    const g = await withTask(c);
    for (const t of Object.values(g.state.tasks)) g.setTaskStatus(t.id, 'done_unverified');
    await persistGraph(g, c);
    writeLedger(c, [{ kind: 'verification', success: true, verdict: { kind: 'test-verified', ts: new Date(Date.now() + 60000).toISOString() }, command: 'npx vitest run' }]);
    const out = await gate(c);
    expect(out.decision).toBeNull();
    const after = await loadGraph(c);
    expect(after.isComplete().complete).toBe(true);
    expect(Object.values(after.state.acs).every((a) => a.evidence?.[0]?.kind === 'receipt')).toBe(true);
  });
  it('failed verification does not verify', async () => {
    const c = await setup();
    const g = await withTask(c);
    for (const t of Object.values(g.state.tasks)) g.setTaskStatus(t.id, 'done_unverified');
    await persistGraph(g, c);
    writeLedger(c, [{ kind: 'verification', success: false, verdict: { kind: 'failed' } }]);
    expect((await gate(c)).decision).toBe('block');
  });
  it('blocked-only remaining work releases with a BLOCKED summary', async () => {
    const c = await setup();
    const g = await withTask(c);
    for (const t of Object.values(g.state.tasks)) { g.setTaskStatus(t.id, 'blocked'); g.setBlocker(t.id, { code: 'perm', reason: 'denied' }); }
    await persistGraph(g, c);
    const out = await gate(c);
    expect(out.decision).toBeNull();
    expect(out.systemMessage).toMatch(/BLOCKED/);
  });
  it('is bounded: repeated no-progress blocks release', async () => {
    const c = await setup();
    await withTask(c);
    const results = [];
    for (let i = 0; i < 5; i += 1) results.push((await gate(c)).decision);
    expect(results.slice(0, 2)).toEqual(['block', 'block']);
    expect(results.at(-1)).toBeNull();
  });
  it('block count is capped per mission', async () => {
    const c = await setup();
    await withTask(c);
    fs.mkdirSync(missionDir(c.projectRoot, c.missionId), { recursive: true });
    fs.writeFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'gate.json'), JSON.stringify({ blocks: 20, sig: 'x', same: 0 }));
    expect((await gate(c)).decision).toBeNull();
  });
  it('fails open on corrupt state and bad input', async () => {
    const c = await setup();
    await withTask(c);
    fs.writeFileSync(path.join(c.projectRoot, '.ukit', 'storage', 'mission', 'active.json'), '{bad');
    expect((await gate(c)).decision).toBeNull();
    expect(await evaluateMissionGate({})).toBeUndefined();
    expect((await evaluateMissionGate({ merged: RELEASE, projectRoot: '/nonexistent/zzz' })).decision).toBeNull();
  });

  it('R8-3: a no-mutation read-only release advises instead of blocking', async () => {
    const c = await setup();
    await withTask(c);
    const out = await gate(c, { ...RELEASE, gateRelease: 'no-mutation-order' });
    expect(out.decision).toBeNull();
    expect(out.systemMessage).toMatch(/read-only turn/);
  });
  it('R8-3: a latest user prompt classified as question advises instead of blocking', async () => {
    const c = await setup();
    await withTask(c);
    await feed(c, 'bug đó đã fix rồi phải không');
    const out = await gate(c);
    expect(out.decision).toBeNull();
    expect(out.systemMessage).toMatch(/read-only turn/);
  });
  it('R8-3: the completion gate release reason survives the coordinator merge', async () => {
    const { coordinateStopDecisions } = await import('../../template_project/.claude/ukit/runtime/stop-coordinator.mjs');
    const m = coordinateStopDecisions({ completion: { kind: 'advisory', systemMessage: 'x', gateRelease: 'no-mutation-order' }, watchdog: { kind: 'complete' }, handoff: { kind: 'complete' } });
    expect(m.gateRelease).toBe('no-mutation-order');
  });
  it('R8-7: the gate ignores requirements an older classifier stored as defects but are questions', async () => {
    const c = await setup();
    const g = await loadGraph(c);
    const r = g.addRequirement({ promptId: 'P-1', text: 'bug đó đã fix rồi phải không', kind: 'defect' });
    g.addTask({ reqIds: [r.id], title: r.text });
    await persistGraph(g, c);
    expect((await gate(c)).decision).toBeNull();
  });
});
