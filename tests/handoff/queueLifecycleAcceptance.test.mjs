// 3.4.79 owner final acceptance: header compatibility (6 vs 8 columns), the queue/task state
// model the runtime really supports, non-destructive stale/superseded detection, and the
// consumer migration procedure (backup → dry-run → apply on a COPY → idempotent → rollback,
// collision and crash recovery). Drives the real runtime on isolated fixtures only.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUNTIME = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const coord = await import(pathToFileURL(path.join(RUNTIME, 'stop-coordinator.mjs')).href);
const { archiveCycleSnapshot } = await import(pathToFileURL(path.join(RUNTIME, 'resumable-run.mjs')).href);

const HEAD8 = '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n';
const HEAD6 = '| ID | Title | Priority | Status | Owner | File |\n|----|-------|----------|--------|-------|------|\n';
const HEAD9 = '| Task | Name | Dependencies | Wave | Status | Reviewer | Milestone | Spec | Notes |\n|--|--|--|--|--|--|--|--|--|\n';
const AI = (d) => path.join(d, 'docs', 'AI_HANDOFF');
const ids = (n) => Array.from({ length: n }, (_, i) => `TASK-${String(i + 1).padStart(3, '0')}`);
const OWNED = { status: 'OWNED' };
const row8 = (id, st) => `| ${id} | t | P1 | S | ${st} | - | r | tasks/${id}.md |`;

async function sandbox(t) {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-qacc-'));
  t.after(() => fs.rm(d, { recursive: true, force: true }));
  await fs.mkdir(AI(d), { recursive: true });
  return d;
}
async function put(d, rel, text) {
  const f = path.join(AI(d), rel);
  await fs.mkdir(path.dirname(f), { recursive: true });
  await fs.writeFile(f, text);
}
async function blueprint(d, slug, header, tasks) {
  await put(d, `queued/${slug}/HANDOFF.md`, `# ${slug}\n${header}\n`);
  for (const id of tasks) await put(d, `queued/${slug}/tasks/${id}.md`, `# ${id}\n- Status: queued_blueprint\n`);
}
async function runAll(d, index = HEAD8) {
  await put(d, 'INDEX.md', `# Handoff Task Index\n\n${index}`);
  await put(d, 'RUN.md', 'Command: handoff-fullstack\nGoal: all\nGoalScope: run-all\nPhase: done\n');
}
async function digest(dir) {
  const h = crypto.createHash('sha256');
  async function walk(p) {
    for (const e of (await fs.readdir(p, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const f = path.join(p, e.name);
      h.update(`${path.relative(dir, f)}\n`);
      if (e.isDirectory()) await walk(f);
      else h.update(await fs.readFile(f));
    }
  }
  await walk(dir);
  return h.digest('hex');
}
const cursor = (d) => coord.evaluateHandoffCursor({ ownership: OWNED, projectRoot: d });
const classify = (d) => coord.classifyQueuedBlueprints(d);
const stateOf = (r, slug) => r.allKnownHandoffs.find((x) => x.slug === slug)?.state;

// ─── ACC-HDR: 6-column vs 8-column compatibility (fail closed, never rewritten) ─────

test('ACC-HDR-01 8-column live INDEX is the supported layout: a done row releases', async (t) => {
  const d = await sandbox(t);
  await runAll(d, HEAD8 + row8('TASK-001', 'done') + '\n');
  assert.equal((await cursor(d)).kind, 'none');
});

test('ACC-HDR-02 6-column live INDEX is not reinterpreted: blocks as malformed and the file is byte-identical', async (t) => {
  const d = await sandbox(t);
  await runAll(d, HEAD6 + '| TASK-001 | t | P1 | done | - | tasks/TASK-001.md |\n');
  const before = await digest(AI(d));
  const r = await cursor(d);
  assert.equal(r.kind, 'block');
  assert.match(r.reason, /malformed task row \(expected 8 columns\)/);
  assert.equal(await digest(AI(d)), before, 'legacy data is never silently rewritten');
});

test('ACC-HDR-03 6- and 9-column archive snapshots are refused by the snapshot writer without overwrite', async (t) => {
  for (const [label, raw] of [
    ['6-col', HEAD6 + '| TASK-001 | t | P1 | done | - | tasks/TASK-001.md |\n'],
    ['9-col', HEAD9 + '| TASK-001 | n | - | 1 | done | r | M1 | s | - |\n'],
  ]) {
    const d = await sandbox(t);
    await runAll(d);
    await put(d, 'ARCHIVE/cycle-05/TASK-001.md', '# TASK-001\n- Status: ready\n');
    await put(d, 'ARCHIVE/cycle-05/INDEX.md', raw);
    const before = await digest(AI(d));
    const res = await archiveCycleSnapshot(d, 5);
    assert.deepEqual(res, { ok: false, reason: 'prior-snapshot-malformed' }, label);
    assert.equal(await digest(AI(d)), before, `${label}: snapshot + task header untouched`);
  }
});

test('ACC-HDR-04 superseded claim over a 6-column snapshot fails closed (still counted) with RECONCILE diagnostic', async (t) => {
  const d = await sandbox(t);
  await blueprint(d, 'old', 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-05', ['TASK-001']);
  await put(d, 'ARCHIVE/cycle-05/TASK-001.md', '# TASK-001\n');
  await put(d, 'ARCHIVE/cycle-05/INDEX.md', HEAD6 + '| TASK-001 | t | P1 | done | - | tasks/TASK-001.md |\n');
  await runAll(d);
  const r = await classify(d);
  assert.equal(stateOf(r, 'old'), 'invalid');
  assert.deepEqual(await coord.pendingQueuedBlueprints(d), ['old']);
  assert.equal((await cursor(d)).kind, 'block');
});

// ─── ACC-STATE: the state model the runtime really supports ───────────────

test('ACC-STATE-01 queued package states: pending / deliberate-future / stale / superseded / invalid', async (t) => {
  const d = await sandbox(t);
  await blueprint(d, 'p-pending', '', ['TASK-001']);
  await blueprint(d, 'p-future', 'QueueIntent: deliberate-future', ['TASK-001']);
  await blueprint(d, 'p-stale', 'QueueIntent: stale\nQueueSupersededBy: archive:cycle-01', ['TASK-001']);
  await blueprint(d, 'p-sup', 'QueueIntent: superseded\nQueueSupersededBy: queue:p-pending', ['TASK-001']);
  await blueprint(d, 'p-bad', 'QueueIntent: superseded', ['TASK-001']);
  await put(d, 'ARCHIVE/cycle-01/TASK-001.md', '# TASK-001\n');
  await put(d, 'ARCHIVE/cycle-01/INDEX.md', `# Archived INDEX snapshot (cycle-01)\n\n${HEAD8}${row8('TASK-001', 'done')}\n`);
  const r = await classify(d);
  assert.deepEqual(Object.fromEntries(r.allKnownHandoffs.map((x) => [x.slug, x.state])), {
    'p-bad': 'invalid', 'p-future': 'deliberate-future', 'p-pending': 'pending', 'p-stale': 'stale', 'p-sup': 'superseded',
  });
  assert.deepEqual(r.eligiblePendingHandoffs, ['p-pending']);
  assert.deepEqual(r.invalidOrBlockedHandoffs.map((x) => x.slug), ['p-bad']);
});

test('ACC-STATE-02 live task statuses map onto the supported classes (no invented states)', () => {
  const map = Object.fromEntries(['done', 'cancelled_superseded', 'cancelled', 'archived', 'blocked', 'needs_breakdown', 'ready', 'in_progress', 'queued']
    .map((s) => [s, coord.classifyTaskStatus(s, 'TASK-001')]));
  assert.equal(map.done, 'delivered');
  assert.equal(map.cancelled_superseded, 'cancelled-grounded');
  assert.equal(map.cancelled, 'unresolved', 'bare cancelled never proves completion');
  assert.equal(map.archived, 'history');
  assert.equal(map.blocked, 'blocked');
  assert.equal(map.needs_breakdown, 'needs-planning');
  for (const s of ['ready', 'in_progress', 'queued']) assert.ok(!['delivered', 'cancelled-grounded', 'history'].includes(map[s]), `${s} is open work`);
});

test('ACC-STATE-03 active / in-progress / blocked live work keeps the run open next to excluded packages', async (t) => {
  for (const st of ['ready', 'in_progress', 'blocked']) {
    const d = await sandbox(t);
    await blueprint(d, 'gone', 'QueueIntent: stale\nQueueSupersededBy: archive:cycle-01', ['TASK-001']);
    await put(d, 'ARCHIVE/cycle-01/TASK-001.md', '# TASK-001\n');
    await put(d, 'ARCHIVE/cycle-01/INDEX.md', `# Archived INDEX snapshot (cycle-01)\n\n${HEAD8}${row8('TASK-001', 'done')}\n`);
    await runAll(d, HEAD8 + row8('TASK-009', st) + '\n');
    assert.notEqual((await cursor(d)).kind, 'none', `${st} live task must not be released by queue exclusion`);
  }
});

// ─── ACC-SAFE: detection never cancels, archives or completes valid work ───

test('ACC-SAFE-01 stale/superseded detection never mutates task state, archives, or moves packages', async (t) => {
  const d = await sandbox(t);
  await blueprint(d, 'live', '', ids(2));
  await blueprint(d, 'claimed', 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-01', ids(3));
  await put(d, 'ARCHIVE/cycle-01/TASK-001.md', '# TASK-001\n');
  await put(d, 'ARCHIVE/cycle-01/INDEX.md', `# Archived INDEX snapshot (cycle-01)\n\n${HEAD8}${row8('TASK-001', 'done')}\n`);
  await runAll(d);
  const before = await digest(AI(d));
  const r = await classify(d);
  await cursor(d);
  await coord.pendingQueuedBlueprints(d);
  assert.equal(await digest(AI(d)), before);
  assert.equal(stateOf(r, 'claimed'), 'invalid', 'partial evidence (1 of 3) never retires the package');
  assert.deepEqual(r.eligiblePendingHandoffs, ['live']);
  const text = await fs.readFile(path.join(AI(d), 'queued/live/tasks/TASK-001.md'), 'utf8');
  assert.match(text, /Status: queued_blueprint/, 'no task is flipped to DONE/ARCHIVED');
});

// ─── ACC-MIG: consumer migration on a COPY (backup, dry-run, apply, idempotent, rollback) ──

async function consumerCopy(t) {
  const d = await sandbox(t);
  await blueprint(d, 'slice-x', 'QueueIntent: superseded\nQueueSupersededBy: archive:cycle-098', ids(3));
  for (const id of ids(3)) await put(d, `archive/cycle-098/tasks/${id}.md`, `# ${id}\n- Status: done\n`);
  for (const id of ids(3)) await put(d, `archive/cycle-098/${id}.md`, `# ${id}\n- Status: done\n`);
  await put(d, 'archive/cycle-098/INDEX.md', HEAD9 + ids(3).map((id) => `| ${id} | n | - | 1 | done | r | M1 | s | - |`).join('\n') + '\n');
  await runAll(d);
  return d;
}
const MIGRATED = `# Archived INDEX snapshot (cycle-098)\n\n${HEAD8}${ids(3).map((id) => row8(id, 'done')).join('\n')}\n`;

test('ACC-MIG-01 backup → dry-run (read-only) → apply 8-column re-snapshot → idempotent → rollback restores bytes', async (t) => {
  const d = await consumerCopy(t);
  const backup = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-qacc-bak-'));
  t.after(() => fs.rm(backup, { recursive: true, force: true }));
  await fs.cp(AI(d), backup, { recursive: true });
  const original = await digest(AI(d));
  // dry-run: inspection only
  const dry = await classify(d);
  assert.equal(stateOf(dry, 'slice-x'), 'invalid');
  assert.match(dry.invalidOrBlockedHandoffs[0].diagnostics.join(' '), /malformed/);
  assert.equal(await digest(AI(d)), original, 'dry-run is read-only');
  // apply (owner action) on the copy
  await put(d, 'archive/cycle-098/INDEX.md', MIGRATED);
  const applied = await classify(d);
  assert.equal(stateOf(applied, 'slice-x'), 'superseded');
  assert.equal((await cursor(d)).kind, 'none');
  // idempotent: re-applying the same snapshot and re-evaluating changes nothing
  const afterApply = await digest(AI(d));
  await put(d, 'archive/cycle-098/INDEX.md', MIGRATED);
  await classify(d);
  await cursor(d);
  assert.equal(await digest(AI(d)), afterApply);
  // rollback: restore the backup → original bytes and original (fail-closed) verdict
  await fs.rm(AI(d), { recursive: true, force: true });
  await fs.cp(backup, AI(d), { recursive: true });
  assert.equal(await digest(AI(d)), original);
  assert.equal(stateOf(await classify(d), 'slice-x'), 'invalid');
});

test('ACC-MIG-02 three-digit cycles: archiveCycleSnapshot must receive the string, a number pads to two digits', async (t) => {
  const d = await sandbox(t);
  await runAll(d);
  await put(d, 'ARCHIVE/cycle-098/TASK-001.md', '# TASK-001\n- Status: ready\n');
  await put(d, 'ARCHIVE/cycle-098/INDEX.md', `# Archived INDEX snapshot (cycle 098)\n\n${HEAD8}${row8('TASK-001', 'done')}\n`);
  assert.deepEqual(await archiveCycleSnapshot(d, 98), { ok: false, reason: 'no-task-files' }, 'number 98 → cycle-98 (documented in migration notes)');
  const ok = await archiveCycleSnapshot(d, '098');
  assert.equal(ok.ok, true);
  assert.equal(ok.cycle, '098');
});

test('ACC-MIG-03 collision: an existing snapshot row is immutable; a live row with the same id never overwrites it', async (t) => {
  const d = await sandbox(t);
  await runAll(d, HEAD8 + row8('TASK-001', 'ready') + '\n');
  await put(d, 'ARCHIVE/cycle-04/TASK-001.md', '# TASK-001\n- Status: done\n');
  await put(d, 'ARCHIVE/cycle-04/INDEX.md', `# Archived INDEX snapshot (cycle 04)\n\n${HEAD8}${row8('TASK-001', 'done')}\n`);
  const res = await archiveCycleSnapshot(d, 4);
  assert.equal(res.ok, true);
  assert.match(await fs.readFile(path.join(AI(d), 'ARCHIVE/cycle-04/INDEX.md'), 'utf8'), /\| TASK-001 \| t \| P1 \| S \| done \|/);
  assert.equal((await archiveCycleSnapshot(d, 4)).unchanged, true, 'second run is a no-op');
});

test('ACC-MIG-04 crash recovery: an orphan .tmp snapshot is not evidence and a retry completes cleanly', async (t) => {
  const d = await sandbox(t);
  await blueprint(d, 'slice-y', 'QueueIntent: stale\nQueueSupersededBy: archive:cycle-06', ['TASK-001']);
  await runAll(d, HEAD8 + row8('TASK-001', 'done') + '\n');
  await put(d, 'ARCHIVE/cycle-06/TASK-001.md', '# TASK-001\n- Status: ready\n');
  await put(d, 'ARCHIVE/cycle-06/INDEX.md.12345.tmp', `# Archived INDEX snapshot (cycle 06)\n\n${HEAD8}${row8('TASK-001', 'done')}\n`);
  assert.equal(stateOf(await classify(d), 'slice-y'), 'invalid', 'half-written snapshot proves nothing');
  const res = await archiveCycleSnapshot(d, 6);
  assert.equal(res.ok, true);
  assert.equal(stateOf(await classify(d), 'slice-y'), 'stale');
});
