import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Stale-claim across cycles hardening: task ids restart per cycle (each cycle
// archives and mints fresh TASK-001...), but claims.json keys by bare safeTaskId.
// A claim abandoned at a cycle boundary (worker lost, PostToolUse result never
// arrived) blocked the NEXT cycle's same-id task (observed live: Plan B's
// finished-agent TASK-001 claim blocked Plan C's implementer). Worse, lease
// renewal refreshed every active claim of the session, keeping the previous
// cycle's ghost alive indefinitely while the parent session kept working.
//
// Contract under test:
//   - claims carry the run cycle they were acquired under (`Cycle:` in RUN.md);
//   - a live SAME-cycle worker keeps exclusive ownership (unchanged);
//   - a DIFFERENT-cycle claim on a reused id is reconciled: the new cycle's
//     claimant takes over with a bumped generation (old owner fenced);
//   - renewal never refreshes a foreign-cycle claim (it expires by TTL);
//   - the watchdog's per-task anchors (firstSeen/hardBlocks) reset when the
//     cycle advances, so a fresh TASK-001 does not inherit the old clock.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime/resumable-run.mjs');
const WD = path.join(ROOT, 'template_project/.claude/ukit/runtime/task-watchdog.mjs');
const GUARD = path.join(ROOT, 'template_project/.claude/hooks/handoff-model-guard.sh');
const mod = await import(RT);
const wd = await import(WD);

const TTL = 30 * 60 * 1000;
const T0 = 1_000_000_000_000;

function indexTable(status) {
  return `| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n`
    + `|---|---|---|---|---|---|---|---|\n`
    + `| TASK-001 | a | - | S | ${status} | - | - | tasks/001.md |\n`
    + `| TASK-002 | b | - | S | ${status} | - | - | tasks/002.md |\n`;
}

async function fixture({ cycle = 'cycle-01', status = 'pending', inProgressTask = false } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-claim-cycle-'));
  await fs.mkdir(path.join(dir, 'docs/AI_HANDOFF/tasks'), { recursive: true });
  await fs.mkdir(path.join(dir, '.ukit/storage'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/AI_HANDOFF/INDEX.md'), indexTable(status));
  await fs.writeFile(path.join(dir, 'docs/AI_HANDOFF/RUN.md'),
    `Command: handoff-fullstack\nPhase: I2\nCycle: ${cycle}\n`);
  await fs.writeFile(path.join(dir, 'docs/AI_HANDOFF/tasks/TASK-001.md'),
    inProgressTask
      ? '# TASK-001\n\n- Status: `in_progress`\n- Size: `M`\n'
      : '# TASK-001\n\n- Status: `pending`\n- Size: `S`\n');
  return dir;
}

// Advance the fixture to the next cycle the way F3 does: archive moved off,
// INDEX reset with fresh ids (TASK-001 again), RUN cursor pins the new cycle.
async function advanceCycle(dir, nextCycle) {
  await fs.writeFile(path.join(dir, 'docs/AI_HANDOFF/INDEX.md'), indexTable('pending'));
  await fs.writeFile(path.join(dir, 'docs/AI_HANDOFF/RUN.md'),
    `Command: handoff-fullstack\nPhase: I2\nCycle: ${nextCycle}\n`);
}

function delegate(dir, id, toolUse, sessionId = 's1') {
  const payload = { tool_name: 'Agent', tool_use_id: toolUse, session_id: sessionId,
    tool_input: { subagent_type: 'feature-implementer', prompt: `execute ${id} now` } };
  return spawnSync('bash', [GUARD], { input: JSON.stringify(payload), cwd: dir, encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir } });
}

const out = (r) => r.stdout + r.stderr;

// ── cycle identity normalization ───────────────────────────────────────────
test('normalizeClaimCycle: RUN.md cycle spellings normalize; unknown → null (legacy path)', () => {
  assert.equal(typeof mod.normalizeClaimCycle, 'function', 'normalizeClaimCycle must be exported');
  assert.equal(mod.normalizeClaimCycle('cycle-02'), 'cycle-02');
  assert.equal(mod.normalizeClaimCycle('2'), 'cycle-02');
  assert.equal(mod.normalizeClaimCycle(' cycle-2 '), 'cycle-02');
  assert.equal(mod.normalizeClaimCycle(''), null);
  assert.equal(mod.normalizeClaimCycle('weird-token'), null);
  assert.equal(mod.normalizeClaimCycle(null), null);
});

// ── core: cross-cycle reconcile on a reused id ─────────────────────────────
test('cycle-01 ghost claim does not block cycle-02 TASK-001: takeover with bumped generation', async () => {
  const dir = await fixture({ cycle: 'cycle-01' });
  const c1 = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:planB', sessionId: 's1', cycle: 'cycle-01', now: T0, ttlMs: TTL });
  assert.equal(c1.ok, true);
  assert.equal(c1.claim.generation, 1);
  // Worker lost at the cycle boundary — no release ever ran. The cycle advanced,
  // but the ghost's lease is not yet expired: a different owner waits out the TTL
  // (retirement authority), it is never displaced on cycle difference alone.
  await advanceCycle(dir, 'cycle-02');
  const early = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:planC', sessionId: 's1', cycle: 'cycle-02', now: T0 + 5 * 60_000, ttlMs: TTL });
  assert.equal(early.ok, false, 'a live-leased previous-cycle claim is not displaced before TTL');
  const c2 = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:planC', sessionId: 's1', cycle: 'cycle-02', now: T0 + TTL + 1, ttlMs: TTL });
  assert.equal(c2.ok, true, 'a previous-cycle claim must be reconciled, not deny the new cycle');
  assert.equal(c2.tookOver, true);
  assert.equal(c2.claim.generation, 2);
  // Fencing: the lost cycle-01 worker can no longer commit; the new holder can.
  const late = T0 + TTL + 2;
  assert.equal(await mod.verifyTaskClaimFence(dir, 'TASK-001', { owner: 'deleg:planB', generation: 1, now: late }), false);
  assert.equal(await mod.verifyTaskClaimFence(dir, 'TASK-001', { owner: 'deleg:planC', generation: 2, now: late }), true);
  // Ownership: only the new holder can release; release is clean and idempotent.
  assert.equal((await mod.releaseTaskClaim(dir, 'TASK-001', { owner: 'deleg:planB' })).reason, 'owner-mismatch');
  assert.equal((await mod.releaseTaskClaim(dir, 'TASK-001', { owner: 'deleg:planC' })).released, true);
});

test('same-cycle live worker stays protected; legacy unstamped claims keep legacy behavior', async () => {
  const dir = await fixture({ cycle: 'cycle-02' });
  const a = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:a', cycle: 'cycle-02', now: T0, ttlMs: TTL });
  assert.equal(a.ok, true);
  // Live same-cycle worker: a second claimant inside the TTL is still denied.
  const b = await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:b', cycle: 'cycle-02', now: T0 + 60_000, ttlMs: TTL });
  assert.equal(b.ok, false, 'same-cycle live claim must not be taken over');
  assert.equal(b.reason, 'active-claim');
  // Upgrade safety: an active claim with NO cycle stamp is never reconciled by
  // cycle alone (only provably-foreign claims are).
  const legacyDir = await fixture({ cycle: 'cycle-02' });
  await mod.acquireTaskClaim(legacyDir, 'TASK-001', { owner: 'deleg:old', now: T0, ttlMs: TTL });
  const up = await mod.acquireTaskClaim(legacyDir, 'TASK-001', { owner: 'deleg:new', cycle: 'cycle-02', now: T0 + 60_000, ttlMs: TTL });
  assert.equal(up.ok, false, 'unstamped (legacy) claim keeps the active-claim deny');
});

// ── lease renewal must not resurrect a previous cycle's claim ──────────────
test('renewal skips foreign-cycle claims (ghost ages out); same-cycle claims renew as before', async () => {
  const dir = await fixture({ cycle: 'cycle-01' });
  await mod.acquireTaskClaim(dir, 'TASK-002', { owner: 'deleg:ghost', sessionId: 's1', cycle: 'cycle-01', now: T0, ttlMs: TTL });
  await advanceCycle(dir, 'cycle-02');
  // Parent session activity in cycle-02 must not refresh the cycle-01 ghost.
  assert.equal((await mod.renewSessionClaims(dir, 's1', { cycle: 'cycle-02', now: T0 + 10 * 60_000 })).renewed, 0);
  const ghost = await mod.readTaskClaim(dir, 'TASK-002', { now: T0 + 10 * 60_000 });
  assert.equal(ghost.claim.heartbeat, T0, 'foreign-cycle heartbeat must stay untouched');
  // Left alone, the ghost expires by TTL instead of living forever.
  assert.equal((await mod.readTaskClaim(dir, 'TASK-002', { now: T0 + TTL + 1 })).active, false);
  // Same-cycle claims renew exactly as before.
  await mod.acquireTaskClaim(dir, 'TASK-001', { owner: 'deleg:live', sessionId: 's1', cycle: 'cycle-02', now: T0 + 10 * 60_000, ttlMs: TTL });
  assert.equal((await mod.renewSessionClaims(dir, 's1', { cycle: 'cycle-02', now: T0 + 15 * 60_000 })).renewed, 1);
  // Unstamped (legacy) session claims renew regardless of the caller's cycle:
  // after the ghost expires, an unstamped takeover on the same id is renewed.
  // (The cycle-02 TASK-001 claim is due again in the same pass → 2 renewed.)
  await mod.acquireTaskClaim(dir, 'TASK-002', { owner: 'deleg:legacy', sessionId: 's1', now: T0 + TTL + 60_000, ttlMs: TTL });
  assert.equal((await mod.renewSessionClaims(dir, 's1', { cycle: 'cycle-02', now: T0 + TTL + 5 * 60_000 })).renewed, 2);
});

// ── guard-level: two full cycles reusing TASK-001 ──────────────────────────
test('guard: cycle-02 dispatch waits for terminal handback, not merely expired cycle-01 lease', async () => {
  const dir = await fixture({ cycle: 'cycle-01' });
  // Cycle 1: Plan B dispatched; the run died before the tool result released it.
  const first = delegate(dir, 'TASK-001', 'planB');
  assert.doesNotMatch(out(first), /already being executed/);
  assert.equal((await mod.readTaskClaim(dir, 'TASK-001')).claim.cycle, 'cycle-01');
  // Cycle 2 begins: INDEX reset, same id re-minted, RUN cursor advanced. Expiry
  // alone does not prove the cycle-01 worker lost its filesystem access.
  await advanceCycle(dir, 'cycle-02');
  const claimsFile = path.join(dir, '.ukit/storage/runs/claims.json');
  const stored = JSON.parse(await fs.readFile(claimsFile, 'utf8'));
  stored.claims['TASK-001'].heartbeat = 0;
  await fs.writeFile(claimsFile, JSON.stringify(stored));
  const before = await fs.readFile(claimsFile, 'utf8');
  const second = delegate(dir, 'TASK-001', 'planC');
  assert.equal(second.status, 2);
  assert.match(out(second), /termination-unconfirmed/);
  assert.equal(await fs.readFile(claimsFile, 'utf8'), before);
  await mod.releaseCompletedDelegation(dir, 'planB', 's1');
  const third = delegate(dir, 'TASK-001', 'planC');
  assert.equal(third.status, 0);
  const claim = await mod.readTaskClaim(dir, 'TASK-001');
  assert.equal(claim.claim.owner, 'deleg:planC');
  assert.equal(claim.claim.cycle, 'cycle-02');
});

test('guard: same-cycle duplicate dispatch is still denied (live worker protected)', async () => {
  const dir = await fixture({ cycle: 'cycle-02' });
  delegate(dir, 'TASK-001', 'first');
  const dupe = delegate(dir, 'TASK-001', 'second');
  assert.match(out(dupe), /already being executed/);
});

// ── watchdog: per-task anchors reset when the cycle advances ───────────────
test('watchdog: a new cycle starts TASK-001 with a fresh clock; the same cycle still enforces', async () => {
  const dir = await fixture({ cycle: 'cycle-01', inProgressTask: true });
  const statePath = path.join(dir, '.ukit/storage/cache/task-watchdog/state.json');
  await fs.mkdir(path.dirname(statePath), { recursive: true });
  // Cycle-01 leftovers: TASK-001 anchored 20 minutes ago and already tripped.
  await fs.writeFile(statePath, JSON.stringify({
    cycle: 'cycle-01',
    firstSeen: { 'TASK-001': T0 - 20 * 60_000 },
    hardBlocks: { 'TASK-001': 0 },
  }));
  await advanceCycle(dir, 'cycle-02');
  const fresh = await wd.evaluateStopWatchdog({ projectRoot: dir, now: T0, cycle: 'cycle-02' });
  assert.equal(fresh.kind, 'none', `fresh cycle-02 task must not inherit the cycle-01 hard trip: ${JSON.stringify(fresh)}`);
  const state = JSON.parse(await fs.readFile(statePath, 'utf8'));
  assert.equal(state.cycle, 'cycle-02');
  assert.equal(state.firstSeen['TASK-001'], T0, 'anchors re-anchor at the cycle-02 evaluation');
  // Positive control: within cycle-02 the budget still trips after hardMin (M = 15/30).
  const later = await wd.evaluateStopWatchdog({ projectRoot: dir, now: T0 + 31 * 60_000, cycle: 'cycle-02' });
  assert.equal(later.kind, 'block');
  assert.match(later.reason, /TASK-001/);
});
