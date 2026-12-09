// 5.2.25 review: real Codex rollouts end sub-agents through wait_agent / close_agent, not the spawn output.
// Fixture shape copied from local Codex sessions (spawn -> {agent_id}, wait_agent -> {status:{<id>:{completed}}},
// close_agent -> {previous_status}). Also: recovery never re-activates a goal that close-check closed. 7 cases.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { parseRolloutText, reconcileCodex } from '../../template_project/.claude/ukit/runtime/mission/codex-rollout.mjs';
import { dispatchStart, closeGoal, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEventsOfKinds } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const REAL = fs.readFileSync(new URL('../fixtures/codex/rollout-real-shape.jsonl', import.meta.url), 'utf8');
let home; let env;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-real-')); env = { CODEX_HOME: home, HOME: home }; });
afterEach(() => { cleanRoots(); fs.rmSync(home, { recursive: true, force: true }); });

const put = (cwd, text = REAL, name = 'rollout-2026-12-09T11-00-00-r.jsonl') => {
  const dir = path.join(home, 'sessions', '2026', '12', '09');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), text.replaceAll('__CWD__', cwd));
};
const disp = (c) => goalStatus(c.projectRoot, c.missionId, 'codex')?.dispatches || [];

describe('real Codex rollout shape', () => {
  it('wait_agent and close_agent end the spawned agents; a still-running agent stays open', () => {
    const r = parseRolloutText(REAL.replaceAll('__CWD__', '/x'));
    const by = Object.fromEntries(r.calls.map((c) => [c.callId, c]));
    expect(r.calls.map((c) => c.callId)).toEqual(['call_r1', 'call_r2', 'call_r3', 'call_r4']);
    expect(by.call_r1).toMatchObject({ agentId: 'agent-1', end: { status: 'completed' } });
    expect(by.call_r2.end.status).toBe('failed');
    expect(by.call_r3.end).toBeUndefined();
    expect(by.call_r4.end.status).toBe('killed'); // closed while not terminal
  });
  it('a timed-out wait ends nothing and the first terminal status wins', () => {
    const r = parseRolloutText(REAL.replaceAll('__CWD__', '/x'));
    expect(r.calls[0].end.ts).toBe(Date.parse('2026-12-09T11:00:12.000Z'));
  });
  it('reconcile leaves only the still-running agent holding a slot', async () => {
    const c = await setup('codex');
    put(c.projectRoot);
    const r = await reconcileCodex({ projectRoot: c.projectRoot, env });
    expect(r).toMatchObject({ ok: true, started: 4, ended: 3 });
    expect(disp(c).filter((d) => d.status === 'running').map((d) => d.toolUseId)).toEqual(['cx-call_r3']);
  });
  it('eight finished real-shape spawns never fill the subagent cap', async () => {
    const c = await setup('codex');
    const lines = [REAL.split('\n')[0]];
    for (let i = 0; i < 8; i += 1) {
      const ts = `2026-12-09T11:01:${String(i * 2).padStart(2, '0')}.000Z`;
      const ts2 = `2026-12-09T11:01:${String(i * 2 + 1).padStart(2, '0')}.000Z`;
      lines.push(JSON.stringify({ timestamp: ts, type: 'response_item', payload: { type: 'function_call', name: 'spawn_agent', call_id: `call_s${i}`, arguments: JSON.stringify({ message: `job ${i}` }) } }));
      lines.push(JSON.stringify({ timestamp: ts, type: 'response_item', payload: { type: 'function_call_output', call_id: `call_s${i}`, output: JSON.stringify({ agent_id: `ag-${i}`, nickname: 'n' }) } }));
      lines.push(JSON.stringify({ timestamp: ts2, type: 'response_item', payload: { type: 'function_call', name: 'close_agent', call_id: `call_k${i}`, arguments: JSON.stringify({ target: `ag-${i}` }) } }));
      lines.push(JSON.stringify({ timestamp: ts2, type: 'response_item', payload: { type: 'function_call_output', call_id: `call_k${i}`, output: JSON.stringify({ previous_status: { completed: 'ok' } }) } }));
    }
    put(c.projectRoot, `${lines.join('\n')}\n`);
    expect(await reconcileCodex({ projectRoot: c.projectRoot, env })).toMatchObject({ started: 8, ended: 8 });
    const next = await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'codex', engine: 'codex', toolUseId: 'hand-1', description: 'next' });
    expect(next.ok).toBe(true);
    expect(next.overCap).toBeFalsy();
  });
  it('an open recovered spawn is deferred while the agent records dispatches by hand (no double count)', async () => {
    const c = await setup('codex');
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'codex', engine: 'codex', toolUseId: 'hand-1', description: 'Still running' });
    put(c.projectRoot);
    const r = await reconcileCodex({ projectRoot: c.projectRoot, env });
    expect(r).toMatchObject({ started: 3, deferred: 1 });
    expect(disp(c).filter((d) => d.status === 'running').map((d) => d.toolUseId)).toEqual(['hand-1']);
  });
  it('restore after close-check never re-activates the closed goal', async () => {
    const c = await setup('codex');
    put(c.projectRoot);
    await reconcileCodex({ projectRoot: c.projectRoot, env });
    expect(goalStatus(c.projectRoot, c.missionId, 'codex')).not.toBeNull();
    await closeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'codex', reason: 'close-check' });
    const activations = () => readEventsOfKinds(c.projectRoot, c.missionId, ['goal.activate']).length;
    const before = activations();
    const r = await reconcileCodex({ projectRoot: c.projectRoot, env });
    expect(r).toMatchObject({ started: 0, ended: 0 });
    expect(activations()).toBe(before);
    expect(goalStatus(c.projectRoot, c.missionId, 'codex')).toBeNull();
  });
  it('a pre-close open call never joins a newer active goal', async () => {
    const c = await setup('codex');
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'codex', engine: 'codex', toolUseId: 'old-goal', description: 'x' });
    await closeGoal({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'codex', reason: 'close-check' });
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'codex', engine: 'codex', toolUseId: 'cx-new', description: 'new goal' });
    put(c.projectRoot); // every rollout call is dated before the close (2026-12-09)
    const r = await reconcileCodex({ projectRoot: c.projectRoot, env });
    expect(r).toMatchObject({ started: 0, deferred: 4 });
    expect(disp(c).map((d) => d.toolUseId)).toEqual(['cx-new']);
  });
});
