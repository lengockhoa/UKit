// F3 invariant: finalizing a cycle (archive tasks, reset INDEX to header-only) must not by itself
// imply goal completion, and must not make `index:all-done` unprovable once the goal IS complete.
// Drives the REAL stop evaluator over: cycle 1 finalize -> backlog reconcile (queued blueprint)
// -> cycle 2 finalize -> final INDEX -> Stop, with no repair commits in between.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const coord = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/stop-coordinator.mjs')).href);

const HEADER = '# Handoff Task Index\n\n| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n';
const AI = (d) => path.join(d, 'docs', 'AI_HANDOFF');
const run = (d, predicate, phase = 'done') => fs.writeFile(path.join(AI(d), 'RUN.md'),
  `Command: handoff-fullstack\nGoal: finish\nPhase: ${phase}\nGoalScope: run-all\n${predicate ? `ExitPredicate: ${predicate}\n` : ''}`);
const archive = async (d, n, id, status = 'done') => {
  const dir = path.join(AI(d), 'archive', `cycle-${String(n).padStart(2, '0')}`);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${id}.md`), `# ${id}\n\n- Status: \`${status}\`\n`);
};
const evalStop = (d) => coord.evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: d });

test('cycle finalize -> archive -> reconcile -> final INDEX -> Stop', async () => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-f3-'));
  try {
    await fs.mkdir(path.join(AI(d), 'queued', 'next'), { recursive: true });
    await fs.writeFile(path.join(AI(d), 'queued', 'next', 'HANDOFF.md'), '# next\n');

    // Cycle 1 finalized: INDEX reset to header-only, task archived, blueprint still queued.
    await fs.writeFile(path.join(AI(d), 'INDEX.md'), HEADER);
    await archive(d, 1, 'TASK-001');
    await run(d, 'all(index:all-done)');
    const mid = await evalStop(d);
    assert.notEqual(mid.kind, 'none', 'finalized cycle with a queued blueprint is NOT goal completion');
    assert.match(JSON.stringify(mid), /queued blueprint/);

    // Reconcile: blueprint consumed (moved under archive/blueprints), cycle 2 finalized.
    await fs.mkdir(path.join(AI(d), 'archive', 'blueprints'), { recursive: true });
    await fs.rename(path.join(AI(d), 'queued', 'next'), path.join(AI(d), 'archive', 'blueprints', 'next'));
    await archive(d, 2, 'TASK-002');
    await fs.writeFile(path.join(AI(d), 'INDEX.md'), HEADER);
    assert.equal((await evalStop(d)).kind, 'none', 'goal complete -> Stop released');
    assert.equal((await evalStop(d)).kind, 'none', 'repeated Stop stays released (no loop, no rewrite)');
    // Nothing was rewritten by evaluation.
    assert.equal(await fs.readFile(path.join(AI(d), 'INDEX.md'), 'utf8'), HEADER);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('genuinely incomplete archived work is never released', async () => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-f3b-'));
  try {
    await fs.mkdir(AI(d), { recursive: true });
    await fs.writeFile(path.join(AI(d), 'INDEX.md'), HEADER);
    await archive(d, 1, 'TASK-001', 'in_progress');
    await run(d, 'all(index:all-done)');
    assert.notEqual((await evalStop(d)).kind, 'none');
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('header-only INDEX with no archive evidence stays unprovable under an explicit predicate', async () => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-f3c-'));
  try {
    await fs.mkdir(AI(d), { recursive: true });
    await fs.writeFile(path.join(AI(d), 'INDEX.md'), HEADER);
    await run(d, 'all(index:all-done)');
    assert.notEqual((await evalStop(d)).kind, 'none');
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('unrelated deliberate-future queued work does not block the goal', async () => {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-f3d-'));
  try {
    await fs.mkdir(path.join(AI(d), 'queued', 'later'), { recursive: true });
    await fs.writeFile(path.join(AI(d), 'queued', 'later', 'HANDOFF.md'), '# later\nQueueIntent: deliberate-future\n');
    await fs.writeFile(path.join(AI(d), 'INDEX.md'), HEADER);
    await archive(d, 1, 'TASK-001');
    await run(d, 'all(index:all-done)');
    assert.equal((await evalStop(d)).kind, 'none');
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});
