import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
  const c = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/handoff-queue.mjs')).href);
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
// ── status taxonomy: the same vocabulary must not answer every question ─────────────────────
test('classifyTaskStatus separates delivered / review-obligation / cancelled / unresolved / history', async () => {
  const c = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/handoff-queue.mjs')).href);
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

