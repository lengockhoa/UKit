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

test('omp bridge: delegation tools (task, vibe_spawn, hub start) route to the claim-bearing matcher group', async () => {
  const bridge = await import(path.join(ROOT, 'template_project/.omp/hooks/pre/ukit-bridge.js'));
  for (const [tool, input] of [['task', {}], ['vibe_spawn', {}], ['hub', { op: 'start' }], ['agent', {}]]) {
    assert.equal(bridge.mapToolName(tool, input), 'Task', tool);
  }
  assert.deepEqual(bridge.HOOK_EVENT_MAP.tool_call['MultiEdit|NotebookEdit|Agent|Task'], ['delegation-gate.mjs', 'handoff-model-guard.sh']);
  assert.deepEqual(bridge.HOOK_EVENT_MAP.tool_result['MultiEdit|NotebookEdit|Agent|Task'], ['record-execution.mjs']);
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
