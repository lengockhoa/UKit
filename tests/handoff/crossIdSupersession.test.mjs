import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Cross-ID supersession: a `cancelled_superseded` row may declare successors in the INDEX File cell
// with the explicit arrow form (`→ TASK-A, TASK-B` / `-> TASK-A`). It is RESOLVED iff EVERY declared
// successor exists in the same scoped task set and is itself terminal (done, or a resolved
// cancelled_superseded). Duplicate ids fail closed (every row for the id must be resolved). Free text
// without an arrow declares nothing. An unresolved superseded row is an OWNER/PLANNER obligation, never
// executor-executable: in `Phase: blocked` it releases UNFINISHED instead of ordering CONTINUE IMMEDIATELY.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const COORD = pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/stop-coordinator.mjs')).href;
const RT = pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/resumable-run.mjs')).href;
const coord = await import(COORD);
const rt = await import(RT);

const HEAD = ['|ID|Title|Priority|Size|Status|Owner|Reviewer|File|', '|---|---|---|---|---|---|---|---|'];
const row = (id, status, file) => `|${id}|t|P1|M|${status}|-|-|${file ?? `tasks/${id}.md`}|`;
const runText = (phase) => ['Command: handoff-fullstack', 'Goal: g', 'Base: main', `Phase: ${phase}`, 'ExitPredicate: all(index:all-done)', 'Cursor: x', 'Next: none'].join('\n');

async function sandbox(rows, { phase = 'done', taskFiles = [] } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cross-id-'));
  await fs.mkdir(path.join(root, 'docs/AI_HANDOFF/tasks'), { recursive: true });
  await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), `${runText(phase)}\n`);
  await fs.writeFile(path.join(root, 'docs/AI_HANDOFF/INDEX.md'), `# Index\n\n${[...HEAD, ...rows].join('\n')}\n`);
  for (const id of taskFiles) {
    await fs.writeFile(path.join(root, `docs/AI_HANDOFF/tasks/${id}.md`), `# ${id}\n\n## Dependencies\n\n- (none)\n\n## Goal\n\nx\n`);
  }
  return root;
}

const evalRows = async (rows, opts) => {
  const root = await sandbox(rows, opts);
  try { return { root, result: await coord.evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: root }), run: await fs.readFile(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8') }; } finally { await fs.rm(root, { recursive: true, force: true }); }
};
const blocks = async (rows) => (await evalRows(rows)).result.kind === 'block';

const sup = (id, to, status = 'cancelled_superseded') => row(id, status, `→ ${to}`);

test('declared successor: single done successor resolves; ASCII -> also accepted', async () => {
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), row('TASK-002', 'done')]), false);
  assert.equal(await blocks([row('TASK-001', 'cancelled_superseded', '-> TASK-002'), row('TASK-002', 'done')]), false);
});

test('declared successors: conjunction of several', async () => {
  assert.equal(await blocks([sup('TASK-001', 'TASK-002, TASK-003'), row('TASK-002', 'done'), row('TASK-003', 'done')]), false);
  assert.equal(await blocks([sup('TASK-001', 'TASK-002, TASK-003'), row('TASK-002', 'done')]), true, 'one missing');
  assert.equal(await blocks([sup('TASK-001', 'TASK-002, TASK-003'), row('TASK-002', 'done'), row('TASK-003', 'ready')]), true, 'one pending');
});

test('declared successor in a non-terminal state never resolves', async () => {
  for (const st of ['ready', 'in_progress', 'blocked', 'pending_review', 'approved', 'needs_breakdown', 'cancelled', 'archived']) {
    assert.equal(await blocks([sup('TASK-001', 'TASK-002'), row('TASK-002', st)]), true, st);
  }
  assert.equal(await blocks([sup('TASK-001', 'TASK-009')]), true, 'missing successor');
});

test('successor that is itself an orphan grounded cancellation is not terminal; resolved chain is', async () => {
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), row('TASK-002', 'cancelled_superseded')]), true);
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), sup('TASK-002', 'TASK-003'), row('TASK-003', 'done')]), false);
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), sup('TASK-002', 'TASK-003'), sup('TASK-003', 'TASK-004'), row('TASK-004', 'ready')]), true);
  // -R<n> mechanism may resolve the tail of a declared chain
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', 'done')]), false);
});

test('loops and self reference never resolve', async () => {
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), sup('TASK-002', 'TASK-001')]), true);
  assert.equal(await blocks([sup('TASK-001', 'TASK-001')]), true);
  assert.equal(await blocks([sup('TASK-001', 'TASK-001, TASK-002'), row('TASK-002', 'done')]), true, 'self among successors fails closed');
});

test('free text without an arrow declares nothing', async () => {
  const f = 'TASK-102 policy-consent matrix + TASK-112 cancel matrix';
  assert.equal(await blocks([row('TASK-001', 'cancelled_superseded', f), row('TASK-102', 'done'), row('TASK-112', 'done')]), true);
  assert.equal(await blocks([row('TASK-001', 'cancelled_superseded', 'see TASK-002'), row('TASK-002', 'done')]), true);
  // arrow followed by a joiner is a partial declaration: fail closed
  assert.equal(await blocks([row('TASK-001', 'cancelled_superseded', '→ TASK-002 + TASK-003'), row('TASK-002', 'done'), row('TASK-003', 'ready')]), true);
});

test('duplicate ids: every row for the id must be resolved', async () => {
  const orphan = row('TASK-001', 'cancelled_superseded', 'tasks/TASK-001.md');
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), orphan, row('TASK-002', 'done')]), true, 'resolved + orphan');
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), sup('TASK-001', 'TASK-003'), row('TASK-002', 'done'), row('TASK-003', 'done')]), false, 'both resolved');
  // a duplicate successor id with a non-terminal row is not terminal
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), row('TASK-002', 'done'), row('TASK-002', 'ready')]), true);
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), row('TASK-002', 'done'), row('TASK-002', 'done')]), false);
});

test('pure deriveGoalStatus honours declared successors', () => {
  const d = (tasks) => coord.deriveGoalStatus({ runCursor: { phase: 'done' }, tasks, ledger: { verdict: 'pass' } }).status;
  assert.equal(d([{ id: 'TASK-001', status: 'cancelled_superseded', successors: ['TASK-002'] }, { id: 'TASK-002', status: 'done' }]), 'COMPLETED');
  assert.notEqual(d([{ id: 'TASK-001', status: 'cancelled_superseded', successors: ['TASK-002'] }, { id: 'TASK-002', status: 'ready' }]), 'COMPLETED');
  assert.notEqual(d([{ id: 'TASK-001', status: 'cancelled_superseded', successors: ['TASK-009'] }]), 'COMPLETED');
  assert.notEqual(d([{ id: 'TASK-001', status: 'cancelled_superseded', successors: ['TASK-002'] }, { id: 'TASK-002', status: 'cancelled_superseded', successors: ['TASK-001'] }]), 'COMPLETED');
  assert.notEqual(d([{ id: 'TASK-001', status: 'cancelled_superseded' }, { id: 'TASK-002', status: 'done' }]), 'COMPLETED');
  assert.notEqual(d([{ id: 'TASK-001', status: 'done' }, { id: 'TASK-001', status: 'ready' }]), 'COMPLETED', 'duplicate id with a pending row');
});

// ── Phase: blocked ─────────────────────────────────────────────────────────

test('blocked: unresolved superseded row releases UNFINISHED (advisory, Paused: yes, no CONTINUE IMMEDIATELY)', async () => {
  const { result, run } = await evalRows([
    row('TASK-001', 'done'),
    sup('TASK-091', 'TASK-099, TASK-100'),
    row('TASK-099', 'done'),
    row('TASK-005', 'cancelled_superseded'),
  ], { phase: 'blocked', taskFiles: ['TASK-005', 'TASK-091'] });
  assert.equal(result.kind, 'advisory');
  assert.equal(result.waitForApproval, true);
  assert.ok(!/CONTINUE IMMEDIATELY/.test(result.systemMessage), result.systemMessage);
  assert.match(result.systemMessage, /TASK-091/);
  assert.match(result.systemMessage, /TASK-100/);
  assert.match(result.systemMessage, /TASK-005/);
  assert.match(result.systemMessage, /UNFINISHED/);
  assert.match(run, /^Paused: yes$/m);
  assert.match(run, /^Phase: blocked$/m);
});

test('blocked: superseded row with a blocked successor releases unfinished and names the successor', async () => {
  const { result, run } = await evalRows([sup('TASK-001', 'TASK-002'), row('TASK-002', 'blocked')], { phase: 'blocked' });
  assert.equal(result.kind, 'advisory');
  assert.match(result.systemMessage, /TASK-002/);
  assert.match(run, /^Paused: yes$/m);
});

test('blocked: resolved cross-ID supersession does not keep the run open', async () => {
  const { result } = await evalRows([sup('TASK-001', 'TASK-002'), row('TASK-002', 'done'), row('TASK-003', 'blocked')], { phase: 'blocked' });
  assert.equal(result.kind, 'none');
});

test('blocked: a READY independent row still blocks and is named; the superseded row is not ordered', async () => {
  const { result, run } = await evalRows([
    sup('TASK-001', 'TASK-009'),
    row('TASK-002', 'ready'),
  ], { phase: 'blocked', taskFiles: ['TASK-002'] });
  assert.equal(result.kind, 'block');
  assert.match(result.reason, /TASK-002=ready/);
  assert.match(result.reason, /still executable \(TASK-002=ready\)/, 'only the READY row is ordered');
  assert.match(result.reason, /NOT executable/);
  assert.ok(!/^Paused: yes$/m.test(run));
});

test('blocked: pending declared successor that is itself READY is the executable row', async () => {
  const { result } = await evalRows([sup('TASK-001', 'TASK-002'), row('TASK-002', 'ready')], { phase: 'blocked', taskFiles: ['TASK-002'] });
  assert.equal(result.kind, 'block');
  assert.match(result.reason, /TASK-002=ready/);
});

// ── parity with the archive-snapshot predicate (resumable-run) ─────────────

const snap = (rows) => `${HEAD.join('\n')}\n${rows.join('\n')}\n`;
const PARITY = [
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'done')], true],
  [[sup('TASK-001', 'TASK-002, TASK-003'), row('TASK-002', 'done'), row('TASK-003', 'done')], true],
  [[sup('TASK-001', 'TASK-002, TASK-003'), row('TASK-002', 'done')], false],
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'ready')], false],
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'blocked')], false],
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'pending_review')], false],
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'cancelled_superseded')], false],
  [[sup('TASK-001', 'TASK-002'), sup('TASK-002', 'TASK-003'), row('TASK-003', 'done')], true],
  [[sup('TASK-001', 'TASK-002'), sup('TASK-002', 'TASK-001')], false],
  [[sup('TASK-001', 'TASK-001')], false],
  [[row('TASK-001', 'cancelled_superseded', 'TASK-002 + TASK-003'), row('TASK-002', 'done'), row('TASK-003', 'done')], false],
  [[row('TASK-001', 'cancelled_superseded'), row('TASK-001-R1', 'done')], true],
  [[row('TASK-001', 'cancelled_superseded'), row('TASK-001-R1', 'ready')], false],
  [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'cancelled_superseded'), row('TASK-002-R1', 'done')], true],
];

test('parity: live coordinator and archive-snapshot predicate agree on every case', async () => {
  for (const [rows, resolved] of PARITY) {
    const live = !(await blocks(rows));
    const ids = [...new Set(rows.map((r) => r.split('|')[1]))];
    const archived = ids.every((id) => rt.archiveSnapshotTaskTerminal(snap(rows), id));
    assert.equal(live, resolved, `live ${rows.join(' / ')}`);
    assert.equal(archived, resolved, `archive ${rows.join(' / ')}`);
  }
});

test('archive snapshot: duplicate ids still fail closed (null snapshot => not terminal)', () => {
  const rows = [sup('TASK-001', 'TASK-002'), row('TASK-002', 'done'), row('TASK-002', 'done')];
  assert.equal(rt.archiveSnapshotTaskTerminal(snap(rows), 'TASK-001'), false);
});

test('ghost-claim takeover accepts a cross-ID resolved superseded claim row; denies an unresolved one', async () => {
  for (const [rows, expected] of [[[sup('TASK-001', 'TASK-002'), row('TASK-002', 'done')], true], [[sup('TASK-001', 'TASK-002'), row('TASK-002', 'ready')], false]]) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-cross-id-claim-'));
    try {
      assert.equal((await rt.acquireTaskClaim(root, 'TASK-001', { owner: 'worker-a', cycle: 'cycle-01' })).ok, true);
      const dir = path.join(root, 'docs/AI_HANDOFF/ARCHIVE/cycle-01');
      await fs.mkdir(dir, { recursive: true });
      await fs.writeFile(path.join(dir, 'INDEX.md'), snap(rows));
      assert.equal((await rt.acquireTaskClaim(root, 'TASK-001', { owner: 'worker-b', cycle: 'cycle-02' })).ok, expected);
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  }
});

test('diamond A->B,C ; B->D ; C->D resolves', async () => {
  assert.equal(await blocks([sup('TASK-001', 'TASK-002, TASK-003'), sup('TASK-002', 'TASK-004'), sup('TASK-003', 'TASK-004'), row('TASK-004', 'done')]), false);
});

test('3-cycle never resolves', async () => {
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), sup('TASK-002', 'TASK-003'), sup('TASK-003', 'TASK-001')]), true);
});

test('case/whitespace in arrow and status normalise; prose after the list fails closed', async () => {
  for (const f of ['→ task-002', '→TASK-002', '→   TASK-002  ']) assert.equal(await blocks([row('TASK-001', 'cancelled_superseded', f), row('TASK-002', 'done')]), false, f);
  assert.equal(await blocks([row('TASK-001', 'Cancelled_Superseded', '→ TASK-002'), row('TASK-002', 'DONE')]), false);
  for (const f of ['→ TASK-002 (merged)', '→ TASK-002 and TASK-003']) {
    assert.equal(await blocks([row('TASK-001', 'cancelled_superseded', f), row('TASK-002', 'done'), row('TASK-003', 'done')]), true, f);
  }
});

test('cancelled (not superseded) successor is unresolved; an arrow on a non-superseded row declares nothing', async () => {
  assert.equal(await blocks([sup('TASK-001', 'TASK-002'), row('TASK-002', 'cancelled')]), true);
  assert.equal(await blocks([row('TASK-001', 'done', '→ TASK-009')]), false);
});
