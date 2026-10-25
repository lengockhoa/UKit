import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

// Claim/watchdog fencing repair (independent review CRITICAL):
//   - a different-cycle claim renewed by its live session must not be displaced;
//   - a stale lower-cycle acquire must not steal a newer-cycle active claim;
//   - a same-owner cycle rewrite is a new grant (generation bump, old token fenced);
//   - a late old-cycle release must not delete the newer-cycle claim;
//   - legacy unstamped claims stay protected.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime/resumable-run.mjs');
const rt = await import(RT);
const now = 1_000_000_000_000;
const ttlMs = 30 * 60 * 1000;
const mk = () => fs.mkdtemp(path.join(os.tmpdir(), 'ukit-claim-fencing-'));

test('different cycle alone must not displace a worker renewed by its live session', async () => {
  const d = await mk();
  await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:live', sessionId: 'S1', cycle: '01', now, ttlMs });
  await rt.renewSessionClaims(d, 'S1', { cycle: '01', now: now + 300000 });
  const next = await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:new', cycle: '02', now: now + 300001, ttlMs });
  assert.equal(next.ok, false, JSON.stringify(next));
});

test('a stale lower-cycle acquire cannot steal a newer-cycle active claim', async () => {
  const d = await mk();
  await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:new', cycle: '02', now, ttlMs });
  const late = await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:old', cycle: '01', now: now + 1, ttlMs });
  assert.equal(late.ok, false, JSON.stringify(late));
});

test('cross-cycle same-owner grant bumps generation (old token fenced)', async () => {
  const d = await mk();
  const a = await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '01', now, ttlMs });
  const b = await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '02', now: now + 1, ttlMs });
  assert.ok(b.claim.generation > a.claim.generation, JSON.stringify({ a, b }));
});

test('late old-cycle release cannot delete the newer-cycle claim', async () => {
  const d = await mk();
  await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '01', now, ttlMs });
  await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '02', now: now + 1, ttlMs });
  const r = await rt.releaseTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '01' });
  assert.equal(r.ok, false, JSON.stringify(r));
  const still = await rt.readTaskClaim(d, 'TASK-001', { now: now + 2 });
  assert.equal(still.claimed, true);
  assert.equal(still.claim.cycle, 'cycle-02');
});

test('legacy unstamped active claim is protected from a cycle-stamped acquire', async () => {
  const d = await mk();
  await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:legacy', now, ttlMs });
  const next = await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:new', cycle: '02', now: now + 1, ttlMs });
  assert.equal(next.ok, false, JSON.stringify(next));
});

test('previous-cycle ghost is reconciled only after its TTL lapses (generation 2)', async () => {
  const d = await mk();
  await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:ghost', cycle: '01', now, ttlMs });
  const early = await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:new', cycle: '02', now: now + 60000, ttlMs });
  assert.equal(early.ok, false, JSON.stringify(early));
  const next = await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:new', cycle: '02', now: now + ttlMs + 1, ttlMs });
  assert.equal(next.ok, true, JSON.stringify(next));
  assert.equal(next.claim.generation, 2);
});

test('same-owner late fence: old generation cannot release after its cycle was re-granted', async () => {
  const d = await mk();
  const a = await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '01', now, ttlMs });
  await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '02', now: now + 1, ttlMs });
  const r = await rt.releaseTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '02', generation: a.claim.generation });
  assert.equal(r.ok, false, JSON.stringify(r));
  const still = await rt.readTaskClaim(d, 'TASK-001', { now: now + 2 });
  assert.equal(still.claim.generation, 2);
});

test('current-cycle same-owner release with the current generation succeeds', async () => {
  const d = await mk();
  await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '01', now, ttlMs });
  const b = await rt.acquireTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '02', now: now + 1, ttlMs });
  const r = await rt.releaseTaskClaim(d, 'TASK-001', { owner: 'deleg:S1', cycle: '02', generation: b.claim.generation });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.released, true);
});

// ── blocked run with independent READY work (stop-coordinator) ─────────────
// Real coordinator, disposable project. `Phase: blocked` releases only when no in-scope
// executable INDEX row remains; a ready independent row must keep the run open.
const COORD_RUNTIME = path.join(ROOT, 'template_project/.claude/ukit/runtime');

async function coordSandbox(runLines, indexRows) {
  const d = await mk();
  // stop-coordinator.mjs statically imports handoff-task-scope.mjs — the frozen TaskScope
  // selector must be staged beside it or the sandboxed evaluator fails to load.
  for (const name of ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs', 'handoff-intent.mjs']) {
    await fs.mkdir(path.join(d, '.claude/ukit/runtime'), { recursive: true });
    await fs.copyFile(path.join(COORD_RUNTIME, name), path.join(d, '.claude/ukit/runtime', name));
  }
  await fs.writeFile(path.join(d, '.claude/ukit/runtime/execution-ledger.mjs'), '');
  await fs.mkdir(path.join(d, '.ukit/storage'), { recursive: true });
  await fs.writeFile(path.join(d, '.ukit/storage/config.json'),
    JSON.stringify({ handoff: { fullstack: { stopGateEnabled: true, stopGateScope: 'project' } } }));
  await fs.mkdir(path.join(d, 'docs/AI_HANDOFF'), { recursive: true });
  await fs.writeFile(path.join(d, 'docs/AI_HANDOFF/RUN.md'), `${runLines.join('\n')}\n`);
  // Real 8-column INDEX schema (no Deps column); dependencies live in each task file.
  await fs.mkdir(path.join(d, 'docs/AI_HANDOFF/tasks'), { recursive: true });
  for (const r of indexRows.filter((x) => !x.raw)) {
    const list = r.deps === 'none' ? '- (none)' : `- ${r.deps}`;
    await fs.writeFile(path.join(d, 'docs/AI_HANDOFF/tasks', `${r.id}.md`), `# ${r.id}\n\n## Dependencies\n\n${list}\n\n## Interfaces\n`);
  }
  await fs.writeFile(path.join(d, 'docs/AI_HANDOFF/INDEX.md'),
    `# Index\n\n| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|---|---|---|---|---|---|---|---|\n${indexRows.map((r) => r.raw ?? `| ${r.id} | t | P1 | M | ${r.status} | - | - | tasks/${r.id}.md |`).join('\n')}\n`);
  return d;
}

let stopSeq = 0;
function stopDecision(d) {
  // A fresh session id per stop: the same session within the dedupe window is not re-evaluated.
  stopSeq += 1;
  const r = spawnSync(process.execPath, [path.join(d, '.claude/ukit/runtime/stop-coordinator.mjs'), '--evaluate-stop'], {
    cwd: d, env: { ...process.env, CLAUDE_PROJECT_DIR: d },
    input: JSON.stringify({ hook_event_name: 'Stop', session_id: `sess-blk-${stopSeq}` }), encoding: 'utf8', timeout: 20000,
  });
  const line = String(r.stdout || '').split('\n').map((s) => s.trim()).find(Boolean);
  return { status: r.status, decision: line ? JSON.parse(line) : null };
}

const BLOCKED_RUN = ['Command: handoff-fullstack', 'Goal: g', 'Base: main', 'Phase: blocked',
  'Cursor: TASK-001 credential missing', 'Next: none'];
const row = (id, status) => ({ id, status, deps: 'none' });
const dep = (id, status, deps) => ({ id, status, deps });

test('blocked run with an independent READY row is not released (blocker is not run-wide)', async () => {
  const d = await coordSandbox(BLOCKED_RUN, [row('TASK-001', 'blocked'), row('TASK-002', 'ready')]);
  const { status, decision } = stopDecision(d);
  assert.equal(status, 0);
  assert.ok(decision && decision.decision === 'block', JSON.stringify(decision));
  assert.match(decision.reason, /CONTINUE IMMEDIATELY/);
});

test('exhausted blocker (only blocked/cancelled rows) still releases with no decision', async () => {
  // Grounded cancellation is exhausted only once its real successor is delivered.
  const d = await coordSandbox(BLOCKED_RUN, [row('TASK-001', 'blocked'), row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', 'done')]);
  const { status, decision } = stopDecision(d);
  assert.equal(status, 0);
  assert.equal(decision, null, JSON.stringify(decision));
});

test('READY row that depends on the blocker is not independent: exhausted blocker releases', async () => {
  const d = await coordSandbox(BLOCKED_RUN, [row('TASK-001', 'blocked'), dep('TASK-002', 'ready', 'TASK-001')]);
  const { decision } = stopDecision(d);
  assert.equal(decision, null, JSON.stringify(decision));
});

test('cycle-02 reusing TASK-001 does not inherit cycle-01 failing/stall streak', async () => {
  const runCycle = (c) => [`Command: handoff-fullstack`, 'Goal: g', 'Base: main', 'Phase: I2', `Cycle: ${c}`, 'Cursor: TASK-001 wait', 'Next: execute TASK-001'];
  const d = await coordSandbox(runCycle('01'), [row('TASK-001', 'in_progress')]);
  const stateDir = path.join(d, '.ukit/storage/cache/stop-coordinator');
  // Two cycle-01 stops accrue a streak on TASK-001.
  stopDecision(d);
  stopDecision(d);
  const before = JSON.parse(await fs.readFile(path.join(stateDir, 'state.json'), 'utf8'));
  assert.ok(before.handoff.count >= 2, JSON.stringify(before.handoff));
  // Cycle-02 mints the same id with the same cursor and snapshot.
  await fs.writeFile(path.join(d, 'docs/AI_HANDOFF/RUN.md'), `${runCycle('02').join('\n')}\n`);
  stopDecision(d);
  const after = JSON.parse(await fs.readFile(path.join(stateDir, 'state.json'), 'utf8'));
  assert.equal(after.handoff.count, 1, JSON.stringify(after.handoff));
  assert.equal(after.handoffTask.failingCount, 0);
});

test('paused run releases with the PAUSED advisory even when a READY row exists (pause precedence)', async () => {
  const d = await coordSandbox([...BLOCKED_RUN, 'Paused: yes'], [row('TASK-001', 'blocked'), row('TASK-002', 'ready')]);
  const { decision } = stopDecision(d);
  assert.ok(decision && decision.decision !== 'block', JSON.stringify(decision));
  assert.match(decision.systemMessage, /PAUSED/);
});

test('blocked run with a malformed INDEX row does not mint release (unknown counts as open)', async () => {
  const d = await coordSandbox(BLOCKED_RUN, [row('TASK-001', 'blocked'), { raw: '| TASK-002 | broken row |' }]);
  const { decision } = stopDecision(d);
  assert.ok(decision && decision.decision === 'block', JSON.stringify(decision));
});

test('same-owner older-cycle acquire is denied and stale heartbeat is fenced', async () => {
  const { acquireTaskClaim, heartbeatTaskClaim } = await import(
    '../../template_project/.claude/ukit/runtime/resumable-run.mjs'
  );
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-claim-'));
  const g1 = await acquireTaskClaim(root, 'TASK-001', { owner: 'w', cycle: 'cycle-01' });
  const g2 = await acquireTaskClaim(root, 'TASK-001', { owner: 'w', cycle: 'cycle-02' });
  assert.equal(g2.claim.generation, g1.claim.generation + 1);
  const stale = await acquireTaskClaim(root, 'TASK-001', { owner: 'w', cycle: 'cycle-01' });
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, 'stale-cycle');
  assert.equal((await heartbeatTaskClaim(root, 'TASK-001', { owner: 'w', cycle: 'cycle-01' })).ok, false);
  const byGen = await heartbeatTaskClaim(root, 'TASK-001', { owner: 'w', generation: g1.claim.generation });
  assert.equal(byGen.reason, 'generation-mismatch');
  assert.equal((await heartbeatTaskClaim(root, 'TASK-001', { owner: 'w', cycle: 'cycle-02' })).ok, true);
});

test('ghost claim of an ARCHIVED older cycle (different owner) is superseded; un-archived older cycle keeps the deny', async () => {
  const { acquireTaskClaim, releaseTaskClaim } = await import(
    '../../template_project/.claude/ukit/runtime/resumable-run.mjs'
  );
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-ghost-'));
  const first = await acquireTaskClaim(root, 'TASK-001', { owner: 'worker-a', cycle: 'cycle-01' });
  assert.equal(first.ok, true);
  // cycle advanced but cycle-01 is NOT archived: worker-a may still be live → deny
  const live = await acquireTaskClaim(root, 'TASK-001', { owner: 'worker-b', cycle: 'cycle-02' });
  assert.equal(live.ok, false);
  assert.equal(live.reason, 'active-claim');
  // cycle-01 archived (completed-only) → ghost superseded without a manual release. Proof of the
  // archive is the archived INDEX snapshot with a terminal row for the claimed task.
  await fs.mkdir(path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-01'), { recursive: true });
  await fs.writeFile(
    path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-01/INDEX.md'),
    '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|---|---|---|---|---|---|---|---|\n| TASK-001 | t | P1 | M | done | - | - | tasks/TASK-001.md |\n',
  );
  const taken = await acquireTaskClaim(root, 'TASK-001', { owner: 'worker-b', cycle: 'cycle-02' });
  assert.equal(taken.ok, true);
  assert.equal(taken.claim.generation, first.claim.generation + 1);
  // the ghost's late release / renewal cannot touch the new generation's claim
  const late = await releaseTaskClaim(root, 'TASK-001', { owner: 'worker-a', cycle: 'cycle-01', generation: first.claim.generation });
  assert.equal(late.ok, false);
  const stillB = await acquireTaskClaim(root, 'TASK-001', { owner: 'worker-c', cycle: 'cycle-02' });
  assert.equal(stillB.reason, 'active-claim');
});

test('a same-cycle live different-owner claim is never displaced, archive or not', async () => {
  const { acquireTaskClaim } = await import('../../template_project/.claude/ukit/runtime/resumable-run.mjs');
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-live-'));
  await fs.mkdir(path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-01'), { recursive: true });
  await acquireTaskClaim(root, 'TASK-001', { owner: 'a', cycle: 'cycle-02' });
  const other = await acquireTaskClaim(root, 'TASK-001', { owner: 'b', cycle: 'cycle-02' });
  assert.equal(other.reason, 'active-claim');
});

// ── status taxonomy: the same vocabulary must not answer every question ─────────────────────
test('classifyTaskStatus separates delivered / review-obligation / cancelled / unresolved / history', async () => {
  const c = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/stop-coordinator.mjs')).href);
  const k = (s) => c.classifyTaskStatus(s, 'TASK-001');
  assert.equal(k('done'), 'delivered');
  for (const s of ['approved', 'approved_minor', 'approved_with_minor', 'pending_review']) assert.equal(k(s), 'review-obligation', s);
  assert.equal(k('cancelled_superseded'), 'cancelled-grounded');
  assert.equal(k('cancelled'), 'unresolved');
  assert.equal(k('archived'), 'history');
  assert.equal(k('blocked'), 'blocked');
  for (const s of ['ready', 'in_progress', 'changes_requested', 'critical_block', 'merge_conflict', 'queued_blueprint', 'whatever']) assert.equal(k(s), 'dispatchable', s);
  // FS-04: needs_breakdown is planner-gated work — its own class, never executor-dispatchable.
  assert.equal(k('needs_breakdown'), 'needs-planning');
});

test('completion predicate: approved* and bare cancelled do NOT prove delivery', async () => {
  for (const status of ['approved', 'approved_minor', 'cancelled']) {
    const d = await coordSandbox(['Command: handoff-fullstack', 'Goal: g', 'Base: main', 'Phase: done', 'ExitPredicate: all(index:all-done)', 'Cursor: x', 'Next: none'],
      [row('TASK-001', 'done'), row('TASK-002', status)]);
    const { decision } = stopDecision(d);
    assert.ok(decision && decision.decision === 'block', `${status}: ${JSON.stringify(decision)}`);
  }
  const ok = await coordSandbox(['Command: handoff-fullstack', 'Goal: g', 'Base: main', 'Phase: done', 'ExitPredicate: all(index:all-done)', 'Cursor: x', 'Next: none'],
    [row('TASK-001', 'done'), row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', 'done')]);
  assert.equal(stopDecision(ok).decision, null);
});

test('blocked predicate: approved*/pending_review/bare cancelled/repair rows keep the run open (no slug mapping needed)', async () => {
  for (const status of ['approved', 'approved_minor', 'pending_review', 'cancelled', 'changes_requested']) {
    const d = await coordSandbox(BLOCKED_RUN, [row('TASK-001', 'blocked'), row('TASK-001-R1', status)]);
    const { decision } = stopDecision(d);
    assert.ok(decision && decision.decision === 'block', `${status}: ${JSON.stringify(decision)}`);
  }
  // unknown ScopeQueue slug does not drop an INDEX repair row from the obligation
  const d = await coordSandbox([...BLOCKED_RUN, 'ScopeQueue: some-other-slug'], [row('TASK-001', 'blocked'), row('TASK-003-R1', 'ready')]);
  assert.equal(stopDecision(d).decision?.decision, 'block');
  // archived history + delivered + grounded cancellation alone release the blocker
  const gone = await coordSandbox(BLOCKED_RUN, [row('TASK-001', 'blocked'), row('TASK-002', 'archived'), row('TASK-003', 'done'), row('TASK-004', 'cancelled_superseded'), row('TASK-004-R1', 'done')]);
  assert.equal(stopDecision(gone).decision, null);
});
