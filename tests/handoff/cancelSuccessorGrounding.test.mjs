import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Grounded cancellation (`cancelled_superseded`) is terminal ONLY when a valid `<ID>-R<n>` successor
// exists in the same task set and is itself terminal-success. An orphan grounded cancellation is an
// unresolved obligation in every predicate: live index:all-done, archive snapshot, and pure
// deriveGoalStatus. Review/integration states (approved*, pending_review) are never delivered.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const COORD = pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/stop-coordinator.mjs')).href;
const coord = await import(COORD);

const HEAD = ['|ID|Title|Priority|Size|Status|Owner|Reviewer|File|', '|---|---|---|---|---|---|---|---|'];
const row = (id, status) => `|${id}|t|P1|M|${status}|-|-|tasks/${id}.md|`;
const RUN = ['Command: handoff-fullstack', 'Goal: g', 'Base: main', 'Phase: done', 'ExitPredicate: all(index:all-done)', 'Cursor: x', 'Next: none'];

async function sandbox(rows) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cancel-ground-'));
  await fs.mkdir(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
  await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), `${RUN.join('\n')}\n`);
  await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/INDEX.md'), `# Index\n\n${[...HEAD, ...rows].join('\n')}\n`);
  return root;
}

const blocks = async (rows) => (await coord.evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: await sandbox(rows) })).kind === 'block';

test('live index:all-done: orphan grounded cancellation (no -R successor) is NOT delivered', async () => {
  assert.equal(await blocks([row('TASK-001', 'done'), row('TASK-002', 'cancelled_superseded')]), true);
});

test('live index:all-done: successor pending keeps the obligation open', async () => {
  assert.equal(await blocks([row('TASK-001', 'done'), row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', 'ready')]), true);
});

test('live index:all-done: successor review-owed (pending_review/approved) keeps the obligation open', async () => {
  for (const st of ['pending_review', 'approved']) {
    assert.equal(await blocks([row('TASK-001', 'done'), row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', st)]), true, st);
  }
});

test('live index:all-done: successor done releases; chained successor must be terminal too', async () => {
  assert.equal(await blocks([row('TASK-001', 'done'), row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', 'done')]), false);
  // R1 itself grounded-cancelled: R2 must deliver, R1 alone is not success
  assert.equal(await blocks([row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', 'cancelled_superseded')]), true);
  assert.equal(await blocks([row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', 'cancelled_superseded'), row('TASK-002-R2', 'done')]), false);
});

test('circular successor chain never counts as success', async () => {
  // R1 grounded-cancels pointing to itself is not representable; two-cycle via ids: A->A-R1->A-R1-R1 unbounded,
  // so an orphan tail (no terminal successor) must stay open.
  assert.equal(await blocks([row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', 'cancelled_superseded')]), true);
});

test('pure deriveGoalStatus: orphan grounded cancellation is not COMPLETED', () => {
  const orphan = coord.deriveGoalStatus({ runCursor: { phase: 'done' }, tasks: [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-002', status: 'cancelled_superseded' }], ledger: { verdict: 'pass' } });
  assert.notEqual(orphan.status, 'COMPLETED');
});

test('pure deriveGoalStatus: successor pending or review-owed is not COMPLETED; successor done is', () => {
  const base = [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-002', status: 'cancelled_superseded' }];
  const pendingSucc = coord.deriveGoalStatus({ runCursor: { phase: 'done' }, tasks: [...base, { id: 'TASK-002-R1', status: 'ready' }], ledger: { verdict: 'pass' } });
  assert.notEqual(pendingSucc.status, 'COMPLETED');
  const review = coord.deriveGoalStatus({ runCursor: { phase: 'done' }, tasks: [...base, { id: 'TASK-002-R1', status: 'approved' }], ledger: { verdict: 'pass' } });
  assert.notEqual(review.status, 'COMPLETED');
  const ok = coord.deriveGoalStatus({ runCursor: { phase: 'done' }, tasks: [...base, { id: 'TASK-002-R1', status: 'done' }], ledger: { verdict: 'pass' } });
  assert.equal(ok.status, 'COMPLETED');
});
