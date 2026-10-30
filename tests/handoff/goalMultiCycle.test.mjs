// Multi-cycle run-all goal: 10 + 10 + 5 tasks across three cycles, plus 2 review-discovered
// repair tasks (27 total). Drives the REAL stop evaluator (evaluateHandoffCursor), the REAL
// claim book and real INDEX/queued files — a helper returning "RUNNING" is not evidence; the
// test proves the run traversed every cycle, executed each task exactly once, and only then
// released. Includes a mid-cycle interruption + resume with a stale claim from a dead owner.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const coord = await import(pathToFileURL(path.join(RT, 'stop-coordinator.mjs')).href);
const runs = await import(pathToFileURL(path.join(RT, 'resumable-run.mjs')).href);

const HEADER = ['# Handoff Task Index', '', '|ID|Title|Priority|Size|Status|Owner|Reviewer|File|', '|---|---|---|---|---|---|---|---|'];
const AI = (d) => path.join(d, 'docs', 'AI_HANDOFF');
const row = (id, status) => `|${id}|${id} work|P1|S|${status}|-|-|tasks/${id}.md|`;
const ids = (prefix, from, n) => Array.from({ length: n }, (_, i) => `${prefix}-${String(from + i).padStart(3, '0')}`);

async function writeRun(dir, fields) {
  const body = Object.entries({ Command: 'handoff-fullstack', Goal: 'finish all pending tasks', GoalScope: 'run-all', ...fields })
    .map(([k, v]) => `${k}: ${v}`).join('\n');
  await fs.writeFile(path.join(AI(dir), 'RUN.md'), `${body}\n`);
}
const writeIndex = (dir, rows) => fs.writeFile(path.join(AI(dir), 'INDEX.md'), `${[...HEADER, ...rows].join('\n')}\n`);
async function readIndexRows(dir) {
  const text = await fs.readFile(path.join(AI(dir), 'INDEX.md'), 'utf8');
  return text.split('\n').filter((l) => /^\|TASK-/.test(l)).map((l) => { const c = l.split('|'); return { id: c[1], status: c[5] }; });
}
async function blueprint(dir, slug, taskIds) {
  const d = path.join(AI(dir), 'queued', slug);
  await fs.mkdir(path.join(d, 'tasks'), { recursive: true });
  await fs.writeFile(path.join(d, 'HANDOFF.md'), `# ${slug}\n`);
  await fs.writeFile(path.join(d, 'INDEX.md'), JSON.stringify(taskIds));
}

// ── the "agent": claim → execute → verify → mark done → release. Never mutates without a claim.
const executed = [];
let concurrent = 0;
let maxConcurrent = 0;
async function executeTask(dir, id, owner, { ttlMs, now } = {}) {
  const claim = await runs.acquireTaskClaim(dir, id, { owner, ttlMs, now });
  if (!claim.ok) return false;
  concurrent += 1; maxConcurrent = Math.max(maxConcurrent, concurrent);
  const rows = await readIndexRows(dir);
  const cur = rows.find((r) => r.id === id);
  assert.notEqual(cur.status, 'done', `${id} must never be re-executed`);
  executed.push(id);
  await writeIndex(dir, rows.map((r) => row(r.id, r.id === id ? 'done' : r.status)));
  concurrent -= 1;
  await runs.releaseTaskClaim(dir, id, { owner });
  return true;
}
async function drainCycle(dir, owner) {
  for (const r of await readIndexRows(dir)) if (r.status !== 'done') await executeTask(dir, r.id, owner);
}
async function foldNextBlueprint(dir) {
  const slugs = await coord.pendingQueuedBlueprints(dir);
  const slug = slugs[0];
  const taskIds = JSON.parse(await fs.readFile(path.join(AI(dir), 'queued', slug, 'INDEX.md'), 'utf8'));
  await writeIndex(dir, taskIds.map((id) => row(id, 'ready')));
  await fs.mkdir(path.join(AI(dir), 'archive', 'blueprints'), { recursive: true });
  await fs.rename(path.join(AI(dir), 'queued', slug), path.join(AI(dir), 'archive', 'blueprints', slug));
  return slug;
}
const evalStop = (dir) => coord.evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: dir });

test('run-all goal traverses 3 cycles + 2 review repairs (27 tasks), survives an interruption, completes once', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-multicycle-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(AI(dir), { recursive: true });
  await fs.mkdir(path.join(dir, '.ukit/storage'), { recursive: true });

  const c1 = ids('TASK', 1, 10);
  const c2 = ids('TASK', 11, 10);
  const c3 = ids('TASK', 21, 5);
  await blueprint(dir, 'cycle-2', c2);
  await blueprint(dir, 'cycle-3', c3);
  await writeIndex(dir, c1.map((id) => row(id, 'ready')));
  await writeRun(dir, { Phase: 'implement', Cursor: 'cycle-1', Next: 'execute ready tasks' });

  const cyclesSeen = [];
  const goalAt = async (phase) => {
    const rows = await readIndexRows(dir);
    return coord.deriveGoalStatus({
      runCursor: { phase },
      tasks: rows,
      ledger: { verdict: 'pass' },
      agentsRunning: (await runs.countActiveTaskClaims(dir)) > 0,
    });
  };

  // A premature `done` claim over an unfinished cycle is bounced (default all-done predicate).
  await writeRun(dir, { Phase: 'done', Next: '-' });
  assert.equal((await evalStop(dir)).kind, 'block');
  assert.notEqual((await goalAt('done')).status, 'COMPLETED');

  // ── Cycle 1 ──
  await writeRun(dir, { Phase: 'implement', Cursor: 'cycle-1' });
  await drainCycle(dir, 'agent:c1');
  cyclesSeen.push(1);
  // Cycle closes: INDEX finalized to header-only. The GOAL must NOT be treated as complete.
  await writeIndex(dir, []);
  await writeRun(dir, { Phase: 'done', Cursor: 'cycle-1' });
  let stop = await evalStop(dir);
  assert.equal(stop.kind, 'block', 'empty INDEX after cycle 1 must not release a run-all goal');
  assert.match(stop.reason, /2 queued blueprint/);

  // ── Cycle 2 — interrupted mid-way ──
  assert.equal(await foldNextBlueprint(dir), 'cycle-2');
  await writeRun(dir, { Phase: 'implement', Cursor: 'cycle-2' });
  cyclesSeen.push(2);
  for (const id of c2.slice(0, 4)) await executeTask(dir, id, 'agent:c2');
  // Session dies while TASK-015 is running: its claim is left behind by a dead owner.
  const T0 = Date.now() - 10_000;
  assert.equal((await runs.acquireTaskClaim(dir, c2[4], { owner: 'agent:dead', sessionId: 'old', ttlMs: 1, now: T0 })).ok, true);
  assert.equal((await evalStop(dir)).kind, 'block', 'live cycle with open tasks keeps the run alive');
  // Resume: pending work is recovered from the INDEX, the dead owner's lapsed claim is taken over.
  const before = executed.length;
  await drainCycle(dir, 'agent:c2-resumed');
  assert.equal(executed.length - before, 6, 'resume executes only the remaining 6 tasks');
  assert.equal(executed.filter((x) => x === c2[0]).length, 1, 'completed task not re-executed after resume');
  await writeIndex(dir, []);
  await writeRun(dir, { Phase: 'done', Cursor: 'cycle-2' });
  stop = await evalStop(dir);
  assert.equal(stop.kind, 'block');
  assert.match(stop.reason, /1 queued blueprint/);

  // ── Cycle 3 + review-discovered repairs ──
  assert.equal(await foldNextBlueprint(dir), 'cycle-3');
  await writeRun(dir, { Phase: 'implement', Cursor: 'cycle-3' });
  cyclesSeen.push(3);
  await drainCycle(dir, 'agent:c3');
  // Review finds 2 in-scope repairs BEFORE the cycle is closed: the goal cannot be COMPLETED.
  const repairs = ['TASK-R01', 'TASK-R02'];
  const rows3 = await readIndexRows(dir);
  await writeIndex(dir, [...rows3.map((r) => row(r.id, r.status)), ...repairs.map((id) => row(id, 'ready'))]);
  await writeRun(dir, { Phase: 'done', Cursor: 'cycle-3' });
  assert.equal((await evalStop(dir)).kind, 'block', 'unprocessed review repairs block release');
  assert.notEqual((await goalAt('done')).status, 'COMPLETED');
  assert.equal((await goalAt('done')).status, 'RUNNING');
  await writeRun(dir, { Phase: 'implement', Cursor: 'cycle-3-repairs' });
  // A delegated task still running (active claim) also withholds COMPLETED.
  assert.equal((await runs.acquireTaskClaim(dir, repairs[0], { owner: 'agent:r' })).ok, true);
  assert.equal((await runs.acquireTaskClaim(dir, repairs[0], { owner: 'agent:dup' })).ok, false, 'no duplicate claim');
  await runs.releaseTaskClaim(dir, repairs[0], { owner: 'agent:r' });
  await drainCycle(dir, 'agent:r');
  await writeRun(dir, { Phase: 'done', Cursor: 'cycle-3-final' });

  // ── Goal complete: every task done once, no queued work, no claims → the stop releases ──
  const finalRows = await readIndexRows(dir);
  assert.equal(finalRows.length, 7, 'final cycle INDEX = 5 cycle-3 tasks + 2 repairs, all done');
  assert.ok(finalRows.every((r) => r.status === 'done'));
  assert.equal((await evalStop(dir)).kind, 'none');
  const goal = await goalAt('done');
  assert.equal(goal.status, 'COMPLETED');

  assert.deepEqual(cyclesSeen, [1, 2, 3]);
  assert.equal(executed.length, 27);
  assert.equal(new Set(executed).size, 27, 'each of the 27 tasks executed exactly once');
  assert.equal(maxConcurrent, 1);
  assert.equal(await runs.countActiveTaskClaims(dir), 0);
  assert.deepEqual(await coord.pendingQueuedBlueprints(dir), []);

  // Completed goals do not restart: re-evaluating after completion keeps releasing.
  assert.equal((await evalStop(dir)).kind, 'none');
});

test('run-all scope is never inferred: a plain cycle (no GoalScope) still releases on a finalized cycle', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-singlecycle-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(AI(dir), { recursive: true });
  await blueprint(dir, 'later', ['TASK-900']);
  await writeIndex(dir, []);
  await fs.writeFile(path.join(AI(dir), 'RUN.md'), 'Command: handoff-fullstack\nGoal: one cycle\nPhase: done\n');
  assert.equal((await evalStop(dir)).kind, 'none');
});

test('deliberate-future blueprints and an unreadable backlog: backlog never blocks, unknown never reads as empty', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-future-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  await fs.mkdir(AI(dir), { recursive: true });
  await blueprint(dir, 'roadmap', ['TASK-800']);
  await fs.writeFile(path.join(AI(dir), 'queued', 'roadmap', 'HANDOFF.md'), 'QueueIntent: deliberate-future\nQueueOrder: 1\n');
  await writeIndex(dir, []);
  await writeRun(dir, { Phase: 'done' });
  assert.equal((await evalStop(dir)).kind, 'none', 'separate backlog does not hold a run-all goal open');
  // queued path exists but is a FILE → unreadable, not empty → fail closed (block)
  const dir2 = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-unreadable-'));
  t.after(() => fs.rm(dir2, { recursive: true, force: true }));
  await fs.mkdir(AI(dir2), { recursive: true });
  await fs.writeFile(path.join(AI(dir2), 'queued'), 'not a directory');
  await writeIndex(dir2, []);
  await writeRun(dir2, { Phase: 'done' });
  assert.equal(await coord.pendingQueuedBlueprints(dir2), null);
  assert.equal((await evalStop(dir2)).kind, 'block');
});
