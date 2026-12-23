// @test-size small
// A worker the host has ended frees its slot at the next admission, not when its notice happens to be delivered.
// The transcript lines have the shape Claude Code 2.1.332 writes (docs/release/evidence/v5-b48-l3-concurrency.json).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { captureStep, dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cleanRoots, mkRoot } from '../../mission/_wp3-helpers.js';

afterEach(cleanRoots);
const config = { orchestration: { maxConcurrentSubagents: 2, criticalFreeMb: 0 } };
const missionOf = (projectRoot) => ensureMission({ projectRoot, sessionKey: 's1' }).missionId;
const notice = (id, status = 'completed', result = 'ok') => `<task-notification>\n<task-id>a${id}</task-id>\n<tool-use-id>${id}</tool-use-id>\n<status>${status}</status>\n<summary>Agent finished</summary>\n<result>${result}</result>\n</task-notification>`;
const queued = (content, sessionId = 's1', operation = 'enqueue') => ({ type: 'queue-operation', operation, timestamp: new Date().toISOString(), sessionId, content });

function session() {
  const root = mkRoot();
  const transcript = path.join(root, 'session.jsonl');
  fs.writeFileSync(transcript, '');
  const base = { session_id: 's1', transcript_path: transcript, tool_name: 'Agent' };
  const input = (n, extra) => ({ description: `w${n}`, subagent_type: 'general-purpose', run_in_background: true, prompt: `Write src/f${n}.js only.`, ...extra });
  return {
    root,
    log: (...lines) => fs.appendFileSync(transcript, `${lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')}\n`),
    start: (n, extra = {}, payload = {}) => dispatchStep({ projectRoot: root, config, payload: { ...base, hook_event_name: 'PreToolUse', tool_use_id: `t${n}`, tool_input: input(n, extra), ...payload } }),
    launched: (n) => dispatchStep({ projectRoot: root, config, payload: { ...base, hook_event_name: 'PostToolUse', tool_use_id: `t${n}`, tool_input: input(n), tool_response: { isAsync: true, status: 'async_launched', agentId: `at${n}` } } }),
    status: () => Object.fromEntries(goalStatus(root, missionOf(root), 's1').dispatches.map((d) => [d.toolUseId, d.status])),
  };
}
async function full() {
  const s = session();
  for (const n of [1, 2]) { expect((await s.start(n)).overCap).toBeFalsy(); await s.launched(n); }
  expect((await s.start(3)).overCap).toBe(true);
  return s;
}

describe('freed worker slots', () => {
  it('admits the next worker as soon as the host has queued the end of a running one', async () => {
    const s = await full();
    s.log(queued(notice('t1')));
    const next = await s.start(4);
    expect(next.overCap).toBeFalsy();
    expect(next.verdict?.permissionDecision).not.toBe('deny');
    expect(s.status()).toMatchObject({ t1: 'completed', t2: 'running', t4: 'running' });
    expect((await s.start(5)).overCap).toBe(true); // one end frees one slot
  });

  it('counts the same notice once when the host delivers it later', async () => {
    const s = await full();
    s.log(queued(notice('t1', 'failed')));
    await s.start(4);
    await captureStep({ projectRoot: s.root, config, payload: { session_id: 's1', hook_event_name: 'UserPromptSubmit', prompt: notice('t1', 'completed') } });
    expect(s.status().t1).toBe('failed');
    expect((await s.start(5)).overCap).toBe(true);
  });

  it('frees nothing for a quoted notice, another session, a delivery record or an unreadable transcript', async () => {
    const s = await full();
    s.log('{not json',
      { type: 'user', sessionId: 's1', message: { role: 'user', content: [{ type: 'tool_result', content: notice('t1') }] } },
      { type: 'assistant', sessionId: 's1', message: { content: [{ type: 'text', text: notice('t1') }] } },
      queued(`look: ${notice('t1')}`), queued(notice('t1'), 's2'), queued(notice('t1'), 's1', 'remove'),
      queued(notice('t9', 'completed', `done ${notice('t1')}`)));
    expect((await s.start(4)).overCap).toBe(true);
    expect((await s.start(5, {}, { transcript_path: path.join(s.root, 'missing.jsonl') })).overCap).toBe(true);
    expect(s.status()).toMatchObject({ t1: 'running', t2: 'running' });
  });

  it('leaves Codex and omp dispatches on their own end events', async () => {
    const s = await full();
    s.log(queued(notice('t1')));
    for (const [i, ukit_harness] of ['omp', 'codex'].entries()) expect((await s.start(6 + i, {}, { ukit_harness })).overCap).toBe(true);
  });

  it('records a code-reviewer worker in the review lane whatever its brief quotes', async () => {
    const s = session();
    const prompt = 'Find the cause of any bug in the merged change: run the tests, look for crashes and errors in src/f1.js and report the failures. Do not edit any file.';
    expect((await s.start(1, { subagent_type: 'code-reviewer', prompt })).ok).toBe(true);
    expect((await s.start(2, { subagent_type: 'general-purpose', prompt })).ok).toBe(true);
    const by = Object.fromEntries(goalStatus(s.root, missionOf(s.root), 's1').dispatches.map((d) => [d.toolUseId, d]));
    expect(by.t1).toMatchObject({ lane: 'review-release', tier: 'smart' });
    expect(by.t2.lane).not.toBe('review-release');
  });
  it('keeps an implementer in a build or fix lane and the read-only explorer out of the write lanes', async () => {
    const s = session(); const lanes = {};
    const go = async (n, subagent_type, prompt) => { expect((await s.start(n, { subagent_type, prompt })).ok).toBe(true); lanes[n] = goalStatus(s.root, missionOf(s.root), 's1').dispatches.find((d) => d.toolUseId === `t${n}`).lane; };
    const build = 'Create src/m7.js. Otherwise code E_BASE62 for bad input. Error messages must not throw. The run fails here because sibling modules are absent; report any crash.';
    await go(1, 'feature-implementer', build); await go(2, 'feature-implementer', 'Fix the crash in src/a.js: it throws an error on empty input.');
    await go(3, 'Explore', 'Build a list of every mismatch between docs/spec.md and src/m2.js and implement nothing else.'); await go(4, 'bug-debugger', 'Find the root cause of the crash in src/a.js.');
    expect(lanes[1]).toBe('local-build'); expect(['local-fix', 'tiny-fix']).toContain(lanes[2]);
    expect(['map-impact', 'informational', 'find-cause']).toContain(lanes[3]); expect(lanes[4]).toBe('find-cause');
    await go(5, 'feature-implementer', 'Create src/m2.js with the two exported functions docs/spec.md lists, then run its own check.');
    await go(6, 'bug-debugger', 'Read src/window.js and explain why the last page is empty. Do not edit any file.');
    expect(lanes[5]).toBe('local-build'); expect(lanes[6]).toBe('find-cause');
  });
});
