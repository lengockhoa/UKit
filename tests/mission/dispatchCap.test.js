// V5-04/05: concurrent-subagent cap per main task + per-assignment lane on the dispatch record.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { dispatchStart, resolveSubagentCap, resolveParallelDefault, STALE_RUNNING_MS } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import fs from 'node:fs';
import path from 'node:path';

afterEach(cleanRoots);
// Durability (fsync after every journal/event append) is ~30 ms per hook call on a loaded disk and is not what these
// tests assert (cap, lanes, slot accounting); the writes themselves still happen. Restored in afterAll.
beforeAll(() => { vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });
const hook = (c, payload, env) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env, payload: { session_id: c.sessionKey, ...payload } });
const pre = (c, id, input = {}, env) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', ...input } }, env);
const post = (c, id, extra = {}) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, ...extra });
const dispatches = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch');
const fill = async (c, n) => { for (let i = 0; i < n; i++) await pre(c, `t${i}`, { run_in_background: true }); };

describe('subagent cap', () => {
  it('config clamps to 1..8 and parallel default never exceeds it', () => {
    expect(resolveSubagentCap(null)).toBe(8);
    expect(resolveSubagentCap({ orchestration: { maxConcurrentSubagents: 99 } })).toBe(8);
    expect(resolveSubagentCap({ orchestration: { maxConcurrentSubagents: 0 } })).toBe(1);
    expect(resolveSubagentCap({ orchestration: { maxConcurrentSubagents: 'x' } })).toBe(8);
    expect(resolveParallelDefault({ handoff: { maxParallelAgents: 12 }, orchestration: { maxConcurrentSubagents: 4 } })).toBe(4);
    expect(resolveParallelDefault({ handoff: { maxParallelAgents: 2 } })).toBe(2);
  });
  it('eight run freely; the ninth is denied with a short reason', async () => {
    const c = await setup();
    for (let i = 0; i < 8; i++) expect((await pre(c, `t${i}`, { run_in_background: true })).stdout).toBe('');
    const r = await pre(c, 't8', { run_in_background: true });
    const d = JSON.parse(r.stdout).hookSpecificOutput;
    expect(d).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'deny' });
    expect(d.permissionDecisionReason).toBe('8 subagents already running for this task; wait for one to finish or run it inline.');
    expect(r.code).toBe(0);
    expect((await pre(c, 't9', {}, { UKIT_HOOK_CHAIN_RUNNER: '1' })).code).toBe(2);
  });
  it('a denied dispatch holds no slot; a replayed hook is not flagged', async () => {
    const c = await setup();
    await fill(c, 8);
    await pre(c, 'extra', { run_in_background: true });
    expect((await pre(c, 't3', { run_in_background: true })).stdout).toBe(''); // replay of a running one
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: `<task-notification><tool-use-id>t0</tool-use-id><status>completed</status></task-notification>` });
    expect((await pre(c, 'next')).stdout).toBe('');
  });
  it('ending one frees a slot (foreground PostToolUse)', async () => {
    const c = await setup();
    for (let i = 0; i < 8; i++) await pre(c, `f${i}`);
    expect((await pre(c, 'f8')).stdout).toContain('deny');
    await post(c, 'f0');
    expect((await pre(c, 'f9')).stdout).toBe('');
  });
  it('host async launch ack (no run_in_background) holds the slot until the task-notification', async () => {
    const c = await setup();
    const ack = { tool_response: { isAsync: true, status: 'async_launched', agentId: 'a1' } };
    for (let i = 0; i < 8; i++) { await pre(c, `h${i}`); await post(c, `h${i}`, i % 2 ? ack : { tool_response: [{ type: 'text', text: 'Async agent launched successfully.\nagentId: x' }] }); }
    expect((await pre(c, 'h8')).stdout).toContain('deny');
    const ev = readEvents(c.projectRoot, c.missionId);
    expect(ev.filter((e) => e.kind === 'dispatch.async')).toHaveLength(8);
    expect(ev.filter((e) => e.kind === 'dispatch.end' && e.data.toolUseId !== 'h8')).toHaveLength(0);
    await post(c, 'h0', ack); // duplicate ack is a no-op
    expect((await pre(c, 'h9')).stdout).toContain('deny');
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: `<task-notification><tool-use-id>h0</tool-use-id><status>completed</status></task-notification>` });
    expect((await pre(c, 'h10')).stdout).toBe('');
  });
  it('a foreground result that merely quotes the launch text on a later line frees its slot', async () => {
    const c = await setup();
    await pre(c, 'q0');
    await post(c, 'q0', { tool_response: [{ type: 'text', text: 'Done.\nAsync agent launched successfully. (quoted from a log)' }] });
    const ev = readEvents(c.projectRoot, c.missionId);
    expect(ev.filter((e) => e.kind === 'dispatch.async')).toHaveLength(0);
    expect(ev.filter((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'q0')).toHaveLength(1);
  });
  it('a stale running dispatch is not counted', async () => {
    const c = await setup();
    const base = { projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, cap: 2 };
    const old = Date.now() - STALE_RUNNING_MS - 60000;
    await dispatchStart({ ...base, toolUseId: 'old1', now: old });
    await dispatchStart({ ...base, toolUseId: 'old2', now: old + 1 });
    const r = await dispatchStart({ ...base, toolUseId: 'new1', now: Date.now() });
    expect(r.overCap).toBeUndefined();
    expect((await dispatchStart({ ...base, toolUseId: 'new2' })).overCap).toBeUndefined();
    expect(await dispatchStart({ ...base, toolUseId: 'new3' })).toMatchObject({ overCap: true, running: 2, cap: 2 });
  });
  // Live 8-agent run 2026-12-09: a finished agent's dispatch.end was spooled to pending.jsonl on a lock timeout and
  // nothing drained it, so the slot stayed taken and the 8th real agent was denied (cap behaved as 7).
  it('a spooled dispatch.end frees its slot before the next start counts', async () => {
    const c = await setup();
    const base = { projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, cap: 2 };
    await dispatchStart({ ...base, toolUseId: 's1' });
    await dispatchStart({ ...base, toolUseId: 's2' });
    const goalId = dispatches(c)[0].data.goalId;
    fs.writeFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'pending.jsonl'), `${JSON.stringify({ kind: 'dispatch.end', dedupeKey: 'dispatch.end:s1', sessionKey: c.sessionKey, data: { goalId, toolUseId: 's1', status: 'completed' } })}\n`);
    expect((await dispatchStart({ ...base, toolUseId: 's3' })).overCap).toBeUndefined();
    expect(fs.existsSync(path.join(missionDir(c.projectRoot, c.missionId), 'pending.jsonl'))).toBe(false);
    expect(await dispatchStart({ ...base, toolUseId: 's4' })).toMatchObject({ overCap: true, running: 2 });
  });
  it('library flags overCap and still records the dispatch', async () => {
    const c = await setup();
    const base = { projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, cap: 1 };
    await dispatchStart({ ...base, toolUseId: 'a' });
    expect(await dispatchStart({ ...base, toolUseId: 'b' })).toMatchObject({ ok: true, overCap: true, running: 1, cap: 1 });
    expect(dispatches(c)).toHaveLength(2);
  });
});

describe('per-assignment lane', () => {
  it('records a different lane for a typo fix and a release review', async () => {
    const c = await setup();
    await pre(c, 'a', { description: 'fix typo in README', prompt: 'fix typo in README' });
    await pre(c, 'b', { description: 'review the release candidate', prompt: 'review the release candidate and verify release readiness' });
    const [a, b] = dispatches(c).map((e) => e.data);
    expect(a.lane).toBeTruthy();
    expect(b).toMatchObject({ lane: 'review-release', effort: 'medium' });
    expect(a.lane).not.toBe(b.lane);
  });
  it('advises (never blocks) when a risky lane gets a lower-tier model', async () => {
    const c = await setup();
    const r = await pre(c, 'b', { description: 'review the release candidate', prompt: 'review the release candidate and verify release readiness', model: 'haiku' });
    expect(r.code).toBe(0);
    const o = JSON.parse(r.stdout).hookSpecificOutput;
    expect(o.permissionDecision).toBeUndefined();
    expect(o.additionalContext).toContain('smart');
    expect(dispatches(c)[0].data.requestedTier).toBe('lite');
  });
  it('three workload classes: read → lite, implement+test → code, high-risk → smart/high with reason', async () => {
    const c = await setup();
    await pre(c, 'r', { prompt: 'Read src/core/runtimeConfig.js and summarize how modelRoles are validated. Do not edit anything; report evidence with file:line.' });
    await pre(c, 'i', { prompt: 'Implement resolveDirector in src/core/runtimeConfig.js and add a unit test in tests/core/directorLanes.test.js.' });
    await pre(c, 's', { prompt: 'Redesign the cross-module architecture of the mission runtime and the release pipeline; security-sensitive migration of auth tokens.' });
    const [r, i, s] = dispatches(c).map((e) => e.data);
    expect(r).toMatchObject({ tier: 'lite', laneReason: 'read-only' });
    expect(i).toMatchObject({ tier: 'code', effort: 'medium' });
    expect(s).toMatchObject({ tier: 'smart', effort: 'high' });
    expect(s.laneReason).toMatch(/^high-risk: .*security-sensitive/);
  });
  it('no advisory when the model already matches', async () => {
    const c = await setup();
    expect((await pre(c, 'b', { prompt: 'review the release candidate and verify release readiness', model: 'opus' })).stdout).toBe('');
  });
  it('records observed vs requested model on dispatch end', async () => {
    const c = await setup();
    await pre(c, 'm', { model: 'sonnet' });
    await post(c, 'm', { tool_response: { model: 'claude-sonnet-x' } });
    const e = readEvents(c.projectRoot, c.missionId).find((x) => x.kind === 'dispatch.end');
    expect(e.data).toMatchObject({ observedModel: 'claude-sonnet-x', requestedModel: 'sonnet' });
  });
});

describe('omp batch tasks[]', () => {
  const batch = (c, id, n, extra = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: id, ukit_harness: 'omp', tool_input: { context: 'x', tasks: Array.from({ length: n }, (_, i) => ({ agent: 'general', name: `job${i}`, task: i === 1 ? 'review the release candidate and verify release readiness' : 'fix typo in README' })), ...extra } });
  const endBatch = (c, id, n) => hook(c, { hook_event_name: 'PostToolUse', tool_name: 'Task', tool_use_id: id, ukit_harness: 'omp', tool_input: { tasks: Array.from({ length: n }, () => ({})) } });
  const ends = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch.end');
  it('a batch of 3 records 3 dispatches, each with its own lane', async () => {
    const c = await setup();
    expect((await batch(c, 'b1', 3)).stdout).toBe('');
    const d = dispatches(c).map((e) => e.data);
    expect(d.map((x) => x.toolUseId)).toEqual(['b1:0', 'b1:1', 'b1:2']);
    expect(d[1].lane).toBe('review-release');
    expect(d[0].lane).not.toBe(d[1].lane);
  });
  it('6 running + batch of 3 is denied whole, naming running/cap/requested; holds no slot', async () => {
    const c = await setup();
    await fill(c, 6);
    const r = await batch(c, 'b2', 3);
    const reason = JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason;
    expect(reason).toContain('6 subagents already running');
    expect(reason).toContain('cap 8');
    expect(reason).toContain('requests 3');
    expect((await batch(c, 'b3', 2)).stdout).toBe('');
  });
  it('foreground batch completion frees all its slots', async () => {
    const c = await setup();
    await fill(c, 5);
    await batch(c, 'b4', 3);
    expect((await pre(c, 'x')).stdout).toContain('deny');
    await endBatch(c, 'b4', 3);
    expect((await batch(c, 'b5', 3)).stdout).toBe('');
  });
  it('background batch is freed by its notification', async () => {
    const c = await setup();
    await batch(c, 'b6', 3, { async: true });
    await endBatch(c, 'b6', 3);
    expect(ends(c)).toHaveLength(0);
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification><tool-use-id>b6</tool-use-id><status>completed</status></task-notification>' });
    expect(ends(c)).toHaveLength(3);
  });
  it('a background batch is freed even when another session holds a dispatch with the same bare id', async () => {
    const c = await setup();
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other-session', toolUseId: 'b9', host: 'claude' });
    await batch(c, 'b9', 2, { async: true });
    await endBatch(c, 'b9', 2);
    await hook(c, { hook_event_name: 'UserPromptSubmit', prompt: '<task-notification><tool-use-id>b9</tool-use-id><status>completed</status></task-notification>' });
    expect(ends(c).map((e) => e.data.toolUseId).sort()).toEqual(['b9:0', 'b9:1']);
    expect(dispatches(c).filter((e) => e.data.toolUseId === 'b9')).toHaveLength(1);
  });
});

describe('fail-open', () => {
  it('garbage payloads never throw or block', async () => {
    const c = await setup();
    for (const payload of [{ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_input: 'junk' }, { hook_event_name: 'PreToolUse', tool_name: 'Task' }, { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 5, tool_response: 7 }]) {
      const r = await hook(c, payload);
      expect(r.code).toBe(0);
      expect(r.stdout).not.toContain('deny');
    }
    expect(await dispatchStart({})).toMatchObject({ ok: false });
  });
});
