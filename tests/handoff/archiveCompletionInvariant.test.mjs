// Archive / Goal completion invariant (AR-01..AR-12). Drives the REAL archive runtime
// (resumable-run.mjs archiveCycleSnapshot) and the REAL Stop evaluator (evaluateHandoffCursor).
// Invariant: INDEX.md owns the task lifecycle. Archiving snapshots the verified terminal INDEX
// rows beside the archived tasks; the predicate trusts that snapshot over a stale task header,
// never promotes a non-terminal row, and a bare `Status: done` header is only the legacy fallback.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rt = (f) => import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime', f)).href);
const coord = await rt('stop-coordinator.mjs');
const { archiveCycleSnapshot } = await rt('resumable-run.mjs');

const HEAD = '# Handoff Task Index\n\n| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n';
const AI = (d) => path.join(d, 'docs', 'AI_HANDOFF');
const row = (id, status) => `| ${id} | t | P1 | S | ${status} | - | - | tasks/${id}.md |\n`;

async function project() {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-ar-'));
  await fs.mkdir(path.join(AI(d), 'tasks'), { recursive: true });
  return d;
}
const setRun = (d, scope = 'run-all') => fs.writeFile(path.join(AI(d), 'RUN.md'),
  `Command: handoff-fullstack\nGoal: g\nPhase: done\nGoalScope: ${scope}\nExitPredicate: all(index:all-done)\n`);
const task = (d, id, header) => fs.writeFile(path.join(AI(d), 'tasks', `${id}.md`), `# ${id}\n\n- Status: \`${header}\`\n`);
const setIndex = (d, rows) => fs.writeFile(path.join(AI(d), 'INDEX.md'), HEAD + rows.map(([i, s]) => row(i, s)).join(''));
// F3 order: move tasks -> snapshot (while INDEX still has the rows) -> reset INDEX.
async function finalize(d, n, { snapshot = true } = {}) {
  const dir = path.join(AI(d), 'archive', `cycle-${String(n).padStart(2, '0')}`);
  await fs.mkdir(dir, { recursive: true });
  for (const f of await fs.readdir(path.join(AI(d), 'tasks'))) await fs.rename(path.join(AI(d), 'tasks', f), path.join(dir, f));
  const snap = snapshot ? await archiveCycleSnapshot(d, n) : null;
  await fs.writeFile(path.join(AI(d), 'INDEX.md'), HEAD);
  return snap;
}
const stop = (d) => coord.evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: d });
const queue = async (d, slug, extra = '') => {
  await fs.mkdir(path.join(AI(d), 'queued', slug), { recursive: true });
  await fs.writeFile(path.join(AI(d), 'queued', slug, 'HANDOFF.md'), `# ${slug}\n${extra}`);
};
const withProject = (fn) => async () => { const d = await project(); try { await fn(d); } finally { await fs.rm(d, { recursive: true, force: true }); } };

test('AR-01 completed task archived with Status: done -> goal completes', withProject(async (d) => {
  await task(d, 'TASK-001', 'done'); await setIndex(d, [['TASK-001', 'done']]); await setRun(d);
  await finalize(d, 1);
  assert.equal((await stop(d)).kind, 'none');
}));

test('AR-02 verified task archived with stale header `ready` -> authoritative INDEX status wins, no repair', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); await setRun(d);
  const snap = await finalize(d, 1);
  assert.equal(snap.ok, true);
  assert.equal(snap.snapshotted, 1);
  assert.equal((await stop(d)).kind, 'none', 'no repair round needed');
  // The archived header is reconciled with the authoritative status, audit trail intact.
  assert.match(await fs.readFile(path.join(AI(d), 'archive', 'cycle-01', 'TASK-001.md'), 'utf8'), /Status: `done`/);
  assert.match(await fs.readFile(path.join(AI(d), 'archive', 'cycle-01', 'INDEX.md'), 'utf8'), /TASK-001 .*done/);
}));

test('AR-03 task archived before verification/review (non-terminal INDEX) -> goal cannot complete', withProject(async (d) => {
  await task(d, 'TASK-001', 'done'); // a lying header must not help
  await setIndex(d, [['TASK-001', 'pending_review']]); await setRun(d);
  await finalize(d, 1);
  const r = await stop(d);
  assert.notEqual(r.kind, 'none');
  assert.match(JSON.stringify(r), /TASK-001=pending_review/);
  assert.doesNotMatch(await fs.readFile(path.join(AI(d), 'archive', 'cycle-01', 'TASK-001.md'), 'utf8'), /Status: `pending_review`/, 'header untouched by a non-terminal row');
}));

test('AR-04 header says done but INDEX says blocked/changes_requested -> still incomplete', withProject(async (d) => {
  await task(d, 'TASK-001', 'done'); await task(d, 'TASK-002', 'done');
  await setIndex(d, [['TASK-001', 'done'], ['TASK-002', 'changes_requested']]); await setRun(d);
  await finalize(d, 1);
  const r = await stop(d);
  assert.notEqual(r.kind, 'none');
  assert.match(JSON.stringify(r), /TASK-002=changes_requested/);
}));

test('AR-05 active goal with pending queued work continues', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); await setRun(d);
  await queue(d, 'next');
  await finalize(d, 1);
  const r = await stop(d);
  assert.notEqual(r.kind, 'none');
  assert.match(JSON.stringify(r), /queued blueprint/);
}));

test('AR-06 unrelated deliberate-future queue does not extend the goal; non-run-all ignores queue', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); await setRun(d);
  await queue(d, 'later', 'QueueIntent: deliberate-future\n');
  await finalize(d, 1);
  assert.equal((await stop(d)).kind, 'none');
  await queue(d, 'other'); await setRun(d, 'single');
  assert.equal((await stop(d)).kind, 'none', 'a single-cycle goal is not held by unrelated queued work');
}));

test('AR-07 cycle 1 finalized, cycle 2 pending -> goal not closed', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); await setRun(d);
  await finalize(d, 1);
  await task(d, 'TASK-002', 'ready'); await setIndex(d, [['TASK-002', 'in_progress']]);
  const r = await stop(d);
  assert.notEqual(r.kind, 'none');
  assert.match(JSON.stringify(r), /TASK-002=in_progress/);
}));

test('AR-08 final cycle completed and verified -> Stop released', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); await setRun(d);
  await finalize(d, 1);
  await task(d, 'TASK-002', 'ready'); await setIndex(d, [['TASK-002', 'approved_minor']]);
  await fs.rename(path.join(AI(d), 'tasks', 'TASK-002.md'), path.join(AI(d), 'tasks', 'TASK-002.md'));
  assert.notEqual((await stop(d)).kind, 'none', 'approved_minor is not terminal until INDEX says done');
  await setIndex(d, [['TASK-002', 'done']]);
  await finalize(d, 2);
  assert.equal((await stop(d)).kind, 'none');
}));

test('AR-09 interrupted archive recovers: crash after move / mid-snapshot, then retry', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); await setRun(d);
  // crash A: tasks moved, snapshot never ran, INDEX not yet reset (still authoritative).
  await finalize(d, 1, { snapshot: false });
  await setIndex(d, [['TASK-001', 'done']]);
  assert.equal((await stop(d)).kind, 'none', 'live INDEX rows still prove completion');
  // crash B: a half-written temp file from a killed snapshot must not poison the retry.
  await fs.writeFile(path.join(AI(d), 'archive', 'cycle-01', 'INDEX.md.999.tmp'), '| TASK-001 | garbage');
  const retry = await archiveCycleSnapshot(d, 1);
  assert.equal(retry.ok, true);
  await fs.writeFile(path.join(AI(d), 'INDEX.md'), HEAD);
  assert.equal((await stop(d)).kind, 'none');
  // Snapshot lost after the retry already reconciled the header: the audit record still proves it.
  await fs.rm(path.join(AI(d), 'archive', 'cycle-01', 'INDEX.md'));
  assert.equal((await stop(d)).kind, 'none');
  // Nothing was ever verified (no snapshot, stale header) -> fails closed rather than guessing.
  await fs.writeFile(path.join(AI(d), 'archive', 'cycle-01', 'TASK-001.md'), '# t\n\n- Status: `ready`\n');
  assert.notEqual((await stop(d)).kind, 'none');
}));

test('AR-10 reconciliation twice is idempotent (no rewrite, no duplicate rows)', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); await setRun(d);
  await finalize(d, 1);
  const snapPath = path.join(AI(d), 'archive', 'cycle-01', 'INDEX.md');
  const before = await fs.readFile(snapPath, 'utf8');
  const second = await archiveCycleSnapshot(d, 1); // INDEX already header-only: prior snapshot is reused
  assert.equal(second.ok, true);
  assert.equal(second.unchanged, true);
  assert.equal(second.stamped, 0);
  assert.equal(await fs.readFile(snapPath, 'utf8'), before);
  assert.equal((before.match(/^\| TASK-001 /gm) || []).length, 1);
}));

test('AR-11 legacy archive without a snapshot keeps header semantics', withProject(async (d) => {
  await task(d, 'TASK-001', 'done'); await setIndex(d, []); await setRun(d);
  await finalize(d, 1, { snapshot: false });
  assert.equal((await stop(d)).kind, 'none', 'legacy done header accepted');
  const d2 = await project();
  try {
    await task(d2, 'TASK-001', 'ready'); await setRun(d2);
    await finalize(d2, 1, { snapshot: false });
    const r = await stop(d2);
    assert.notEqual(r.kind, 'none', 'legacy stale header still fails closed');
    assert.match(JSON.stringify(r), /archive-cycle/, 'message names the recovery command');
  } finally { await fs.rm(d2, { recursive: true, force: true }); }
}));

test('AR-12 completed goal: repeated Stop evaluations release and rewrite nothing', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); await setRun(d);
  await finalize(d, 1);
  const files = async () => JSON.stringify(await Promise.all(
    ['INDEX.md', 'RUN.md', 'archive/cycle-01/INDEX.md', 'archive/cycle-01/TASK-001.md'].map((f) => fs.readFile(path.join(AI(d), f), 'utf8'))));
  const before = await files();
  for (let i = 0; i < 3; i += 1) assert.equal((await stop(d)).kind, 'none');
  assert.equal(await files(), before);
}));

test('AR-13 re-running archive-cycle for an OLD cycle never absorbs a later cycle\'s rows (ids restart per cycle)', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'pending_review']]); await setRun(d);
  await finalize(d, 1); // cycle 1 archived non-terminal (fail closed)
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); // cycle 2 reuses the id
  const again = await archiveCycleSnapshot(d, 1);
  assert.equal(again.stamped, 0);
  assert.match(await fs.readFile(path.join(AI(d), 'archive', 'cycle-01', 'INDEX.md'), 'utf8'), /TASK-001 .*pending_review/);
  assert.doesNotMatch(await fs.readFile(path.join(AI(d), 'archive', 'cycle-01', 'TASK-001.md'), 'utf8'), /Status: `done`/);
}));

test('AR-14 a snapshot that lacks a task row fails closed instead of trusting the header', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); await setRun(d);
  await finalize(d, 1);
  await fs.writeFile(path.join(AI(d), 'archive', 'cycle-01', 'TASK-002.md'), '# t\n\n- Status: `done`\n'); // lying header
  const r = await stop(d);
  assert.notEqual(r.kind, 'none');
  assert.match(JSON.stringify(r), /TASK-002/);
}));

test('AR-15 an INDEX row with an empty cell does not shift the status column', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready');
  await fs.writeFile(path.join(AI(d), 'INDEX.md'), HEAD + '| TASK-001 | t |  | S | done |  | - | f |\n');
  await setRun(d);
  await finalize(d, 1);
  assert.equal((await stop(d)).kind, 'none');
}));
