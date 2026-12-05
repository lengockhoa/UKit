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
const queue = async (d, slug, extra = '') => {
  await fs.mkdir(path.join(AI(d), 'queued', slug), { recursive: true });
  await fs.writeFile(path.join(AI(d), 'queued', slug, 'HANDOFF.md'), `# ${slug}\n${extra}`);
};
const withProject = (fn) => async () => { const d = await project(); try { await fn(d); } finally { await fs.rm(d, { recursive: true, force: true }); } };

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

test('AR-13 re-running archive-cycle for an OLD cycle never absorbs a later cycle\'s rows (ids restart per cycle)', withProject(async (d) => {
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'pending_review']]); await setRun(d);
  await finalize(d, 1); // cycle 1 archived non-terminal (fail closed)
  await task(d, 'TASK-001', 'ready'); await setIndex(d, [['TASK-001', 'done']]); // cycle 2 reuses the id
  const again = await archiveCycleSnapshot(d, 1);
  assert.equal(again.stamped, 0);
  assert.match(await fs.readFile(path.join(AI(d), 'archive', 'cycle-01', 'INDEX.md'), 'utf8'), /TASK-001 .*pending_review/);
  assert.doesNotMatch(await fs.readFile(path.join(AI(d), 'archive', 'cycle-01', 'TASK-001.md'), 'utf8'), /Status: `done`/);
}));

