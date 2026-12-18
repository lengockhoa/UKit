import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime/resumable-run.mjs');
const GUARD = path.join(ROOT, 'template_project/.claude/hooks/handoff-model-guard.sh');
const mod = await import(RT);

async function fixture(status = 'pending') {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-claim-'));
  await fs.mkdir(path.join(dir, 'docs/AI_HANDOFF'), { recursive: true });
  await fs.mkdir(path.join(dir, '.ukit/storage'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/AI_HANDOFF/INDEX.md'),
    `| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|---|---|---|---|---|---|---|---|\n| TASK-001 | a | - | S | ${status} | - | - | tasks/001.md |\n`);
  return dir;
}
function delegate(dir, id, toolUse) {
  const payload = { tool_name: 'Agent', tool_use_id: toolUse, session_id: 's1',
    tool_input: { subagent_type: 'feature-implementer', prompt: `execute ${id} now` } };
  return spawnSync('bash', [GUARD], { input: JSON.stringify(payload), cwd: dir, encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
}

test('guard: corrupt delegation authority refuses an unclaimed executor without changing evidence', async () => {
  const dir = await fixture();
  await fs.mkdir(path.dirname(mod.taskClaimsPath(dir)), { recursive: true });
  const corrupt = JSON.stringify({ claims: {}, delegations: [] });
  await fs.writeFile(mod.taskClaimsPath(dir), corrupt);
  const result = delegate(dir, 'TASK-001', 'corrupt-authority');
  assert.equal(result.status, 2, 'an executor must not launch without its exclusive claim');
  assert.match(result.stderr + result.stdout, /claim.*unavailable/i);
  assert.equal(await fs.readFile(mod.taskClaimsPath(dir), 'utf8'), corrupt);
});

test('guard: expired delegation is not proof of worker death; terminal notification permits successor', async () => {
  const dir = await fixture();
  const old = await mod.acquireTaskClaim(dir, 'TASK-001', {
    owner: 'deleg:old-unconfirmed', sessionId: 's1', ttlMs: 1, now: 1000,
  });
  assert.equal(old.ok, true);
  const before = await fs.readFile(mod.taskClaimsPath(dir), 'utf8');
  const result = delegate(dir, 'TASK-001', 'successor-unconfirmed');
  assert.equal(result.status, 2, 'elapsed TTL alone must never authorize a competing executor');
  assert.match(result.stdout + result.stderr, /termination-unconfirmed/);
  assert.equal(await fs.readFile(mod.taskClaimsPath(dir), 'utf8'), before);
  const transcript_path = path.join(dir, 'host-events.jsonl');
  await fs.writeFile(transcript_path, JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: '<task-notification><tool-use-id>old-unconfirmed</tool-use-id><status>killed</status></task-notification>' }) + '\n');
  const { runHook } = await import('../../template_project/.claude/hooks/record-execution.mjs');
  await runHook({ projectRoot: dir, env: {}, payload: { hook_event_name: 'UserPromptSubmit', session_id: 's1', transcript_path } });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false);
  assert.equal(delegate(dir, 'TASK-001', 'successor-confirmed').status, 0);
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claim.owner, 'deleg:successor-confirmed');
});

test('async Agent launch acknowledgement retains the running delegation claim', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'async-launch');
  const { runHook } = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
  await runHook({ projectRoot: dir, env: {}, payload: {
    hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'async-launch', session_id: 's1',
    tool_input: { subagent_type: 'feature-implementer', prompt: 'execute TASK-001 now' },
    tool_response: { output: 'Async agent launched successfully. agentId: worker-123' },
  } });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true);
});

test('missing completion identity never releases a session-fallback sibling', async () => {
  const dir = await fixture();
  await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:s1', sessionId: 's1' });
  const { runHook } = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
  await runHook({ projectRoot: dir, env: {}, payload: {
    tool_name: 'Agent', session_id: 's1', tool_input: { subagent_type: 'feature-implementer', prompt: 'execute TASK-001' },
    tool_response: { output: 'done' },
  } });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true);
});

test('parent activity cannot renew an orphan delegation forever', async () => {
  const dir = await fixture();
  const ttlMs = mod.DELEGATED_CLAIM_TTL_MS;
  const start = 1_000_000;
  await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:orphan', sessionId: 's1', ttlMs, now: start });
  for (let step = 1; step <= 20; step++) {
    await mod.renewSessionClaims(dir, 's1', { now: start + step * ttlMs / 2 });
  }
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001', { now: start + 10 * ttlMs })).active, false);
  const successor = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:replacement', now: start + 10 * ttlMs });
  assert.equal(successor.ok, true);
});

test('host notification releases its delegation but cannot release a same-owner newer-cycle grant', async () => {
  const { runHook } = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
  for (const status of ['completed', 'failed', 'killed']) {
    const dir = await fixture();
    await fs.writeFile(path.join(dir, 'docs/AI_HANDOFF/RUN.md'), 'Cycle: cycle-1\n');
    delegate(dir, 'TASK-001', 'notify1');
    const notification = `<task-notification><task-id>worker-distinct-id</task-id><tool-use-id>notify1</tool-use-id><status>${status}</status></task-notification>`;
    const transcript_path = path.join(dir, 'transcript.jsonl');
    await runHook({ projectRoot: dir, env: {}, payload: { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: notification } });
    assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true, 'prompt alone is not host authority');
    await fs.writeFile(transcript_path, JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: notification }) + '\n');
    await runHook({ projectRoot: dir, env: {}, payload: { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: notification, transcript_path } });
    assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false, status);
    delegate(dir, 'TASK-001', 'notify1');
    await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:notify1', sessionId: 's1', cycle: 'cycle-2' });
    await runHook({ projectRoot: dir, env: {}, payload: { hook_event_name: 'UserPromptSubmit', session_id: 's1', prompt: notification, transcript_path } });
    assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claim.cycle, 'cycle-02');
  }
});

test('worker queue envelope quoting a notification cannot release a claim', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'quoted-notify');
  const transcript_path = path.join(dir, 'transcript.jsonl');
  const content = '<agent-message agent_id="worker">Quoted: <task-notification><tool-use-id>quoted-notify</tool-use-id><status>completed</status></task-notification></agent-message>';
  await fs.writeFile(transcript_path, JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content }) + '\n');
  const { runHook } = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
  await runHook({ projectRoot: dir, env: {}, payload: { hook_event_name: 'UserPromptSubmit', session_id: 's1', transcript_path } });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true);
});

test('synchronous report quoting launch text still releases its original claim', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'quoted-launch');
  const { runHook } = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
  await runHook({ projectRoot: dir, env: {}, payload: { tool_name: 'Agent', tool_use_id: 'quoted-launch', session_id: 's1',
    tool_input: { subagent_type: 'feature-implementer', prompt: 'execute TASK-001' },
    tool_response: { output: 'Fixed the parser for: Async agent launched successfully. Tests pass.' } } });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false);
});

test('malformed delegation tuple cannot bypass the grant fence', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'bad-tuple');
  const storePath = mod.taskClaimsPath(dir);
  const store = JSON.parse(await fs.readFile(storePath, 'utf8'));
  for (const grant of Object.values(store.delegations)) delete grant.grantId;
  await fs.writeFile(storePath, JSON.stringify(store));
  await mod.releaseCompletedDelegation(dir, 'bad-tuple', 's1');
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true);
});

test('transcript reconciliation bounds its scan to the newest megabyte', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'bounded-notify');
  const transcript_path = path.join(dir, 'transcript.jsonl');
  const notification = JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content:
    '<task-notification><tool-use-id>bounded-notify</tool-use-id><status>completed</status></task-notification>' }) + '\n';
  await fs.writeFile(transcript_path, notification + (JSON.stringify({ type: 'irrelevant', content: 'x'.repeat(1024) }) + '\n').repeat(1100));
  const { runHook } = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
  const payload = { hook_event_name: 'UserPromptSubmit', session_id: 's1', transcript_path };
  await runHook({ projectRoot: dir, env: {}, payload });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true, 'old notifications outside the scan window leave termination unconfirmed');
  await runHook({ projectRoot: dir, env: {}, payload });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false, 'bounded historical backfill recovers the persisted original terminal event without TTL takeover');
  await fs.appendFile(transcript_path, notification);
  await runHook({ projectRoot: dir, env: {}, payload });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false, 'duplicate terminal event stays idempotent');
});

test('historical reconciliation covers growth between parent events without a cursor gap', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'growth-event');
  const transcript_path = path.join(dir, 'growth.jsonl');
  const padding = (JSON.stringify({ type: 'irrelevant', content: 'x'.repeat(1024) }) + '\n').repeat(1100);
  await fs.writeFile(transcript_path, padding);
  const { runHook } = await import('../../template_project/.claude/hooks/record-execution.mjs');
  const invoke = () => runHook({ projectRoot: dir, env: {}, payload: { session_id: 's1', transcript_path } });
  await invoke();
  await fs.appendFile(transcript_path, JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content:
    '<task-notification><tool-use-id>growth-event</tool-use-id><status>completed</status></task-notification>' }) + '\n' + padding + padding);
  for (let i = 0; i < 8; i++) await invoke();
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false);
});

test('historical recovery covers cumulative growth across tail and backfill turns', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'cumulative-growth');
  const transcript_path = path.join(dir, 'cumulative.jsonl');
  const padding = (JSON.stringify({ type: 'irrelevant', content: 'x'.repeat(1024) }) + '\n').repeat(700);
  await fs.writeFile(transcript_path, padding + padding + padding);
  const { runHook } = await import('../../template_project/.claude/hooks/record-execution.mjs');
  const invoke = () => runHook({ projectRoot: dir, env: {}, payload: { session_id: 's1', transcript_path } });
  await invoke();
  await fs.appendFile(transcript_path, JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content:
    '<task-notification><tool-use-id>cumulative-growth</tool-use-id><status>completed</status></task-notification>' }) + '\n' + padding);
  await invoke();
  await fs.appendFile(transcript_path, padding);
  for (let i = 0; i < 12; i++) await invoke();
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false);
});

test('historical reconciliation remains session-bound and resets after transcript truncation', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'historical-session');
  const transcript_path = path.join(dir, 'history.jsonl');
  const notification = JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content:
    '<task-notification><tool-use-id>historical-session</tool-use-id><status>completed</status></task-notification>' }) + '\n';
  const padding = (JSON.stringify({ type: 'irrelevant', content: 'x'.repeat(1024) }) + '\n').repeat(2200);
  await fs.writeFile(transcript_path, notification + padding);
  const { runHook } = await import('../../template_project/.claude/hooks/record-execution.mjs');
  const invoke = (session_id) => runHook({ projectRoot: dir, env: {}, payload: { session_id, transcript_path } });
  for (let i = 0; i < 6; i++) await invoke('wrong-session');
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true);
  for (let i = 0; i < 6; i++) await invoke('s1');
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false);
  delegate(dir, 'TASK-001', 'after-truncation');
  const next = notification.replace('historical-session', 'after-truncation');
  await fs.writeFile(transcript_path, next.slice(0, -1));
  await invoke('s1');
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true, 'incomplete newest line cannot authorize release');
  await fs.appendFile(transcript_path, '\n');
  await invoke('s1');
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false);
});

test('delegation authority store is bounded without retargeting old completions', async () => {
  const dir = await fixture();
  const delegations = Object.fromEntries(Array.from({ length: 4096 }, (_, i) => [`deleg:old-${i}/task-001`, {
    owner: `deleg:old-${i}`, taskId: 'task-001', sessionId: 's1', generation: 1, grantId: `old-${i}`, cycle: null,
  }]));
  await fs.mkdir(path.dirname(mod.taskClaimsPath(dir)), { recursive: true });
  await fs.writeFile(mod.taskClaimsPath(dir), JSON.stringify({ claims: {}, delegations }));
  const before = await fs.readFile(mod.taskClaimsPath(dir), 'utf8');
  const dispatch = await mod.acquireTaskClaim(dir, 'TASK-001', {
    owner: 'deleg:new', sessionId: 's1', requireTermination: true,
  });
  assert.equal(dispatch.ok, false, 'real dispatch requires durable terminal release authority');
  assert.equal(dispatch.reason, 'delegation-registry-full');
  assert.equal(await fs.readFile(mod.taskClaimsPath(dir), 'utf8'), before);
  const acquired = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:new', sessionId: 's1' });
  assert.equal(acquired.completionRecovery, 'lease-only');
  const store = JSON.parse(await fs.readFile(mod.taskClaimsPath(dir), 'utf8'));
  assert.equal(Object.keys(store.delegations).length, 4096);
  await mod.releaseCompletedDelegation(dir, 'new', 's1');
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true, 'low-level unfenced caller retains its unresolved claim at saturation');
});

test('real dispatch refuses a reused launch identity after its original handback', async () => {
  const dir = await fixture();
  const first = await mod.acquireTaskClaim(dir, 'TASK-001', {
    owner: 'deleg:once-only', sessionId: 's1', requireTermination: true,
  });
  assert.equal(first.ok, true);
  await mod.releaseCompletedDelegation(dir, 'once-only', 's1');
  const before = await fs.readFile(mod.taskClaimsPath(dir), 'utf8');
  const reused = await mod.acquireTaskClaim(dir, 'TASK-001', {
    owner: 'deleg:once-only', sessionId: 's1', requireTermination: true,
  });
  assert.equal(reused.ok, false);
  assert.equal(reused.reason, 'delegation-identity-reused');
  assert.equal(await fs.readFile(mod.taskClaimsPath(dir), 'utf8'), before);
});

test('OMP reusable job identities retain unresolved claims without terminal authority', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'omp-call');
  const transcript_path = path.join(dir, 'omp.jsonl');
  const launch = { type: 'message', message: { role: 'toolResult', toolName: 'task', toolCallId: 'omp-call',
    details: { async: { state: 'running', jobId: 'worker-a', type: 'task' }, progress: [{ id: 'worker-a' }, { id: 'worker-b' }] } } };
  const completed = (jobId, status) => ({ type: 'custom_message', customType: 'async-result',
    details: { meta: { source: { type: 'report', value: 'background job delivery' } }, jobs: [{ jobId, type: 'task', status }] } });
  await fs.writeFile(transcript_path, [launch, completed('worker-a', 'completed')].map(JSON.stringify).join('\n') + '\n');
  const { runHook } = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
  const payload = { hook_event_name: 'UserPromptSubmit', session_id: 's1', transcript_path, ukit_harness: 'omp' };
  await runHook({ projectRoot: dir, env: { UKIT_HARNESS: 'omp' }, payload });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true);
  await fs.appendFile(transcript_path, JSON.stringify(completed('worker-b', 'failed')) + '\n');
  await runHook({ projectRoot: dir, env: { UKIT_HARNESS: 'omp' }, payload });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true, 'jobId alone cannot authorize release');
  // A recycled job id and duplicate old terminal event must not release a new delegation.
  await mod.acquireTaskClaim(dir, 'TASK-002', { owner: 'deleg:omp-new', sessionId: 's1' });
  const newer = structuredClone(launch);
  newer.message.toolCallId = 'omp-new';
  await fs.appendFile(transcript_path, [newer, completed('worker-a', 'completed'), completed('worker-b', 'completed')].map(JSON.stringify).join('\n') + '\n');
  await runHook({ projectRoot: dir, env: { UKIT_HARNESS: 'omp' }, payload });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-002')).claimed, true);
});

test('id-less delegation cannot acquire a shared session fallback identity', () => {
  assert.equal(mod.delegatedClaimOwner({ session_id: 's1' }), null);
});

test('structured async launch metadata retains the claim', async () => {
  for (const tool_response of [{ backgroundTaskId: 'worker' }, { agentId: 'worker', status: 'running' },
    { async: { state: 'running', jobId: 'omp-worker', type: 'task' } }]) {
    const dir = await fixture();
    delegate(dir, 'TASK-001', 'structured-launch');
    const { runHook } = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
    const verdict = await runHook({ projectRoot: dir, env: {}, payload: { tool_name: 'Agent', tool_use_id: 'structured-launch', session_id: 's1',
      tool_input: { subagent_type: 'feature-implementer', prompt: 'execute TASK-001' }, tool_response } });
    assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true);
    if (tool_response.async) assert.match(verdict.stdout, /OMP.*termination.*unconfirmed.*TTL.*not.*death/);
  }
});

test('late synchronous result cannot release a same-owner successor grant', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'sync-old');
  await mod.releaseTaskClaim(dir, 'TASK-001', { owner: 'deleg:sync-old' });
  await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:sync-old', sessionId: 's1' });
  const { runHook } = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
  await runHook({ projectRoot: dir, env: {}, payload: { tool_name: 'Agent', tool_use_id: 'sync-old', session_id: 's1',
    tool_input: { subagent_type: 'feature-implementer', prompt: 'execute TASK-001' }, tool_response: { output: 'done' } } });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true);
});

test('delegatedClaimTargets: executor agents only, first TASK id', () => {
  assert.deepEqual(mod.delegatedClaimTargets({ subagent_type: 'feature-implementer', prompt: 'do task-003 after TASK-001' }),
    [{ taskId: 'TASK-003', agent: 'feature-implementer' }]);
  assert.deepEqual(mod.delegatedClaimTargets({ subagent_type: 'code-reviewer', prompt: 'TASK-003' }), []);
});

test('claim lifecycle: no duplicate concurrent claim, release, stale takeover', async () => {
  const dir = await fixture();
  const a = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:a' });
  assert.equal(a.ok, true);
  const b = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:b' });
  assert.equal(b.ok, false);
  assert.equal(await mod.countActiveTaskClaims(dir), 1);
  await mod.releaseTaskClaim(dir, 'TASK-001', { owner: 'deleg:a' });
  assert.equal(await mod.countActiveTaskClaims(dir), 0);
  await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:a', ttlMs: 1 });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal((await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:b' })).ok, true);
});

test('guard: done task is never re-dispatched; second concurrent dispatch is denied', async () => {
  const done = await fixture('done');
  const r = delegate(done, 'TASK-001', 't1');
  assert.match(r.stdout + r.stderr, /already done/);
  const dir = await fixture('pending');
  const first = delegate(dir, 'TASK-001', 't1');
  assert.doesNotMatch(first.stdout + first.stderr, /already being executed/);
  assert.equal(await mod.countActiveTaskClaims(dir), 1);
  const second = delegate(dir, 'TASK-001', 't2');
  assert.match(second.stdout + second.stderr, /already being executed/);
});

// ── identity resolution ────────────────────────────────────────────────────
test('identity: structured id wins; verb-led id beats dependencies; ambiguity validates against the store', () => {
  const t = (input, opts) => mod.delegatedClaimTargets({ subagent_type: 'feature-implementer', ...input }, opts);
  assert.deepEqual(t({ task_id: 'task-007', prompt: 'execute TASK-001' }), [{ taskId: 'TASK-007', agent: 'feature-implementer' }]);
  assert.deepEqual(t({ prompt: 'After TASK-001 lands, implement TASK-003' }), [{ taskId: 'TASK-003', agent: 'feature-implementer' }]);
  // Ambiguous (no verb, several ids): only an id the task store knows is claimed — never a guess.
  assert.deepEqual(t({ prompt: 'see TASK-900 and TASK-002' }, { isKnownTask: (id) => id === 'TASK-002' }),
    [{ taskId: 'TASK-002', agent: 'feature-implementer' }]);
  assert.deepEqual(t({ prompt: 'see TASK-900 and TASK-901' }, { isKnownTask: () => false }), []);
  assert.deepEqual(t({ prompt: 'see TASK-900 and TASK-901' }), []);
});

test('identity: omp `tasks[]` fan-out claims each entry independently, de-duplicated', () => {
  const targets = mod.delegatedClaimTargets({ tasks: [
    { agent: 'feature-implementer', task: 'execute TASK-001' },
    { agent: 'feature-implementer', task: 'execute TASK-002' },
    { agent: 'bug-debugger', task: 'fix TASK-002' },
    { agent: 'code-reviewer', task: 'review TASK-003' },
  ] });
  assert.deepEqual(targets.map((x) => x.taskId), ['TASK-001', 'TASK-002']);
});

// ── lease renewal & fencing ─────────────────────────────────────────────────
test('long-running task: session activity renews the lease past the TTL; a silent session loses it', async () => {
  const dir = await fixture();
  const T0 = 1_000_000;
  const TTL = 30 * 60 * 1000;
  const a = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:a', sessionId: 's1', ttlMs: TTL, now: T0 });
  assert.equal(a.claim.generation, 1);
  // 25 min in: activity renews. 50 min in (> TTL since acquire): still held because of renewal.
  assert.equal((await mod.renewSessionClaims(dir, 's1', { now: T0 + 25 * 60_000 })).renewed, 1);
  assert.equal((await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:b', now: T0 + 50 * 60_000 })).ok, false);
  assert.equal(await mod.verifyTaskClaimFence(dir, 'TASK-001', { owner: 'deleg:a', generation: 1, now: T0 + 50 * 60_000 }), true);
  // Another session's activity never renews this claim.
  assert.equal((await mod.renewSessionClaims(dir, 'other', { now: T0 + 60 * 60_000 })).renewed, 0);
  // Silent for a full TTL → takeover with a bumped generation; the old owner is fenced out.
  const b = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:b', sessionId: 's2', now: T0 + 25 * 60_000 + TTL + 1 });
  assert.equal(b.ok, true);
  assert.equal(b.tookOver, true);
  assert.equal(b.claim.generation, 2);
  const late = T0 + 25 * 60_000 + TTL + 2;
  assert.equal(await mod.verifyTaskClaimFence(dir, 'TASK-001', { owner: 'deleg:a', generation: 1, now: late }), false);
  assert.equal(await mod.verifyTaskClaimFence(dir, 'TASK-001', { owner: 'deleg:b', generation: 2, now: late }), true);
});

test('release is owner-only and idempotent (duplicate delivery); original owner cannot release a takeover', async () => {
  const dir = await fixture();
  await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:a', ttlMs: 1, now: 1000 });
  await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:b', now: 5000 });
  assert.equal((await mod.releaseTaskClaim(dir, 'TASK-001', { owner: 'deleg:a' })).reason, 'owner-mismatch');
  assert.equal((await mod.releaseTaskClaim(dir, 'TASK-001', { owner: 'deleg:b' })).released, true);
  assert.equal((await mod.releaseTaskClaim(dir, 'TASK-001', { owner: 'deleg:b' })).released, false);
});

test('concurrency: N racers on one task → exactly one winner; independent tasks all proceed', async () => {
  const dir = await fixture();
  const racers = await Promise.all(Array.from({ length: 8 }, (_, i) =>
    mod.acquireTaskClaim(dir, 'TASK-001', { owner: `deleg:r${i}` })));
  assert.equal(racers.filter((r) => r.ok).length, 1);
  const independent = await Promise.all(['TASK-010', 'TASK-011', 'TASK-012'].map((id) =>
    mod.acquireTaskClaim(dir, id, { owner: `deleg:${id}` })));
  assert.equal(independent.every((r) => r.ok), true);
  assert.equal(await mod.countActiveTaskClaims(dir), 4);
});

// ── guard + hook paths ──────────────────────────────────────────────────────
test('guard: cancelled task is not dispatched; multi-id prompt claims only the verb-led task', async () => {
  const cancelled = await fixture('cancelled');
  assert.match((() => { const r = delegate(cancelled, 'TASK-001', 'c1'); return r.stdout + r.stderr; })(), /already cancelled/);
  const dir = await fixture();
  const payload = { tool_name: 'Agent', tool_use_id: 'm1', session_id: 's1',
    tool_input: { subagent_type: 'feature-implementer', prompt: 'depends on TASK-009; execute TASK-001' } };
  spawnSync('bash', [GUARD], { input: JSON.stringify(payload), cwd: dir, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).active, true);
  assert.equal((await mod.readTaskClaim(dir, 'TASK-009')).claimed, false);
});

test('record-execution hook: result releases the claim; missing PostToolUse leaves it to the lease, not to a duplicate', async () => {
  const dir = await fixture();
  delegate(dir, 'TASK-001', 'h1');
  assert.equal(await mod.countActiveTaskClaims(dir), 1);
  // PostToolUse missing: a second dispatch is still denied while the lease is live.
  assert.match(delegate(dir, 'TASK-001', 'h2').stdout + delegate(dir, 'TASK-001', 'h2').stderr, /already being executed/);
  const HOOK = path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs');
  const post = { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'h1', session_id: 's1',
    tool_input: { subagent_type: 'feature-implementer', prompt: 'execute TASK-001 now' }, tool_output: { output: 'ok' } };
  const inputFile = path.join(dir, 'post-payload.json');
  await fs.writeFile(inputFile, JSON.stringify(post));
  const run = () => spawnSync('node', [HOOK], { cwd: dir, encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, PROJECT_ROOT: dir, INPUT_FILE: inputFile } });
  run();
  assert.equal(await mod.countActiveTaskClaims(dir), 0);
  run(); // result delivered twice
  assert.equal(await mod.countActiveTaskClaims(dir), 0);
});

test('record-execution: ambiguous multi-task prompt releases the acquired task, not a different owner', async () => {
  const dir = await fixture();
  const payload = { tool_name: 'Agent', tool_use_id: 'multi-post', session_id: 's1',
    tool_input: { subagent_type: 'feature-implementer', prompt: 'Bookkeeping for TASK-900, TASK-001 and TASK-002' } };
  await mod.acquireTaskClaim(dir, 'TASK-002', { owner: 'deleg:other', sessionId: 's2' });
  const pre = spawnSync('bash', [GUARD], { input: JSON.stringify(payload), cwd: dir, encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
  assert.notEqual(pre.status, 2);
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claim.owner, 'deleg:multi-post');
  const { runHook } = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
  // The task store may have advanced before the result: release binds to the acquired owner,
  // not a fresh INDEX lookup that could now select a different task.
  await fs.writeFile(path.join(dir, 'docs/AI_HANDOFF/INDEX.md'), '');
  const post = { ...payload, hook_event_name: 'PostToolUse', tool_response: { output: 'completed' } };
  await runHook({ payload: post, projectRoot: dir, env: {} });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false);
  assert.equal((await mod.readTaskClaim(dir, 'TASK-002')).claim.owner, 'deleg:other');
  await runHook({ payload: post, projectRoot: dir, env: {} });
  assert.equal((await mod.readTaskClaim(dir, 'TASK-002')).claim.owner, 'deleg:other');
});

test('omp bridge: delegation tools (task, vibe_spawn, hub start) route to the claim-bearing matcher group', async () => {
  const bridge = await import(path.join(ROOT, 'template_project/.omp/hooks/pre/ukit-bridge.js'));
  for (const [tool, input] of [['task', {}], ['vibe_spawn', {}], ['hub', { op: 'start' }], ['agent', {}]]) {
    assert.equal(bridge.mapToolName(tool, input), 'Task', tool);
  }
  assert.deepEqual(bridge.HOOK_EVENT_MAP.tool_call['MultiEdit|NotebookEdit|Agent|Task'], ['sol-review-gate.mjs', 'security-batch-guard.mjs', 'protect-files.mjs', 'delegation-gate.mjs', 'handoff-model-guard.mjs', 'mission-capture.mjs']);
  assert.deepEqual(bridge.HOOK_EVENT_MAP.tool_result['MultiEdit|NotebookEdit|Agent|Task'], ['record-execution.mjs', 'mission-capture.mjs']);
});

// ── main-agent ownership: the direct (non-delegated) execution path ─────────────────────────
async function runFixture(phase = 'I3') {
  const dir = await fixture('pending');
  await fs.writeFile(path.join(dir, 'docs/AI_HANDOFF/RUN.md'), `Command: handoff-fullstack\nPhase: ${phase}\nGoalScope: run-all\n`);
  await fs.mkdir(path.join(dir, 'src'), { recursive: true });
  return dir;
}
function mainEdit(dir, file, extra = {}) {
  const payload = { tool_name: 'Edit', session_id: 'main-s1', tool_input: { file_path: path.join(dir, file), old_string: 'a', new_string: 'b' }, ...extra };
  return spawnSync('bash', [GUARD], { input: JSON.stringify(payload), cwd: dir, encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, UKIT_HARNESS: 'claude-code' } });
}

test('main agent: direct source edit during an implement phase is denied without a claim', async () => {
  const dir = await runFixture('I3');
  const r = mainEdit(dir, 'src/math.js');
  assert.equal(r.status, 2);
  assert.match(r.stdout + r.stderr, /main session may not implement/);
});

test('main agent: docs/runtime paths, non-implement phases and subagent payloads are not blocked', async () => {
  const dir = await runFixture('I3');
  assert.notEqual(mainEdit(dir, 'docs/AI_HANDOFF/RUN.md').status, 2);
  assert.notEqual(mainEdit(dir, 'src/math.js', { agent_id: 'sub-1' }).status, 2);
  const review = await runFixture('R2');
  assert.notEqual(mainEdit(review, 'src/math.js').status, 2);
});

test('main agent: landing scope metadata is allowed under docs; worktree product files stay protected', async () => {
  const dir = await runFixture('I3');
  for (const tool_name of ['Write', 'Edit']) {
    assert.notEqual(mainEdit(dir, 'docs/AI_HANDOFF/benchmark/TASK-001-scope.json', { tool_name }).status, 2);
    assert.equal(mainEdit(dir, '.worktrees/task-001/src/math.js', { tool_name }).status, 2);
  }
});

test('main agent: participates through the SAME claim registry, and is exclusive against delegates', async () => {
  const dir = await runFixture('I3');
  const claim = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'main:main-s1' });
  assert.equal(claim.ok, true);
  assert.notEqual(mainEdit(dir, 'src/math.js').status, 2, 'claim holder may edit');
  // a delegated dispatch of the same task is denied while the main agent holds the claim
  assert.match(delegate(dir, 'TASK-001', 'tX').stdout + delegate(dir, 'TASK-001', 'tX').stderr, /already being executed/);
  // another main session without a claim stays denied
  assert.equal(mainEdit(dir, 'src/math.js', { session_id: 'main-s2' }).status, 2);
  // resume: lease expiry hands the task over; the lapsed holder is denied again
  await mod.releaseTaskClaim(dir, 'TASK-001', { owner: 'main:main-s1' });
  assert.equal(mainEdit(dir, 'src/math.js').status, 2);
});

test('main agent: concurrent claim attempts yield exactly one holder (CLI path)', async () => {
  const dir = await runFixture('I3');
  const cli = path.join(ROOT, 'template_project/.claude/ukit/runtime/resumable-run.mjs');
  const results = await Promise.all(['main:a', 'main:b', 'main:c'].map((owner) => new Promise((resolve) => {
    import('node:child_process').then(({ execFile }) => execFile('node', [cli, 'claim', dir, 'TASK-001', '--owner', owner], (err, out) => resolve(JSON.parse(out || '{}'))));
  })));
  assert.equal(results.filter((r) => r.ok).length, 1);
});

test('main agent: handoff.mainAgentExecution=allow is the explicit opt-out', async () => {
  const dir = await runFixture('I3');
  await fs.writeFile(path.join(dir, '.ukit/storage/config.json'), JSON.stringify({ handoff: { mainAgentExecution: 'allow' } }));
  assert.notEqual(mainEdit(dir, 'src/math.js').status, 2);
});

test('a pre-grant legacy delegated claim is released by its authenticated terminal handback (same tool-use id + session only)', async () => {
  const dir = await fixture();
  await fs.mkdir(path.dirname(mod.taskClaimsPath(dir)), { recursive: true });
  const legacy = { owner: 'deleg:toolu_legacy', heartbeat: Date.now() - 3600000, ttlMs: 1800000, generation: 1, cycle: 'cycle-01', sessionId: 's1' };
  await fs.writeFile(mod.taskClaimsPath(dir), JSON.stringify({ schemaVersion: 1, claims: { 'TASK-001': legacy } }));
  await mod.releaseCompletedDelegation(dir, 'toolu_other', 's1');
  await mod.releaseCompletedDelegation(dir, 'toolu_legacy', 's2');
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true, 'foreign id or foreign session must not release');
  await mod.releaseCompletedDelegation(dir, 'toolu_legacy', 's1');
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false);
});

test('a granted claim (grantId present) is never released through the legacy path by a mismatched handback', async () => {
  const dir = await fixture();
  const got = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:toolu_g1', sessionId: 's1', requireTermination: true });
  assert.equal(got.ok, true);
  await mod.releaseCompletedDelegation(dir, 'toolu_g2', 's1');
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, true);
});

test('a scan cursor written by older release semantics is not trusted: the legacy claim is still released', async () => {
  const crypto = await import('node:crypto');
  const dir = await fixture();
  await fs.mkdir(path.dirname(mod.taskClaimsPath(dir)), { recursive: true });
  await fs.writeFile(mod.taskClaimsPath(dir), JSON.stringify({ schemaVersion: 1, claims: {
    'TASK-001': { owner: 'deleg:toolu_old', heartbeat: Date.now() - 3600000, ttlMs: 1800000, generation: 1, cycle: null, sessionId: 's1' } } }));
  const transcript = path.join(dir, 'transcript.jsonl');
  const filler = `${JSON.stringify({ type: 'irrelevant', content: 'x'.repeat(1024) })}\n`.repeat(2600);
  await fs.writeFile(transcript, `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: '<task-notification><tool-use-id>toolu_old</tool-use-id><status>completed</status></task-notification>' })}\n${filler}`);
  const stat = await fs.stat(transcript);
  const key = crypto.createHash('sha256').update(`s1\0${path.resolve(transcript)}`).digest('hex');
  const cache = path.join(dir, '.ukit/storage/cache/delegation-transcripts', `${key}.json`);
  await fs.mkdir(path.dirname(cache), { recursive: true });
  // Unversioned cursor: backfill fully done, nothing left to scan.
  await fs.writeFile(cache, JSON.stringify({ dev: stat.dev, ino: stat.ino, size: stat.size, tailSize: stat.size, before: 0, backfill: true, launches: [] }));
  const hook = await import(path.join(ROOT, 'template_project/.claude/hooks/record-execution.mjs'));
  for (let i = 0; i < 8; i += 1) {
    await hook.runHook({ projectRoot: dir, env: {}, payload: { tool_name: 'Bash', session_id: 's1', transcript_path: transcript, tool_input: { command: 'x' } } });
  }
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claimed, false);
});
