// Frozen RUN scope (TaskScope) × the REAL stop-coordinator predicates.
//
// The SAME membership selector governs BOTH live predicates:
//   - completion (`Phase: done` → default all(index:all-done) / archive snapshot)
//   - blocked (`Phase: blocked` releases only when nothing in scope is executable)
// A row explicitly mapped outside the frozen ScopeQueue/ScopePlans is excluded;
// unknown/ambiguous mappings are RETAINED and record reconciliation diagnostics,
// and unresolved reconciliation never allows completion (fail closed). Cycle
// identity follows `Cycle:` (parseRunCycle semantics): cycle-qualified keys
// (`cycle-NN/TASK-xxx`) resolve per cycle, so a task id reused across cycles never
// overwrites or inherits an older cycle's scope. Also covers the grounded-cancellation
// successor fix: a `cancelled_superseded` row is resolved ONLY by a strictly higher
// `-R<n>` successor (root accepts any R>=1), never by its own predecessor.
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
const row = (id, status) => `| ${id} | t | P1 | M | ${status} | - | - | tasks/${id}.md |`;

async function project({ runLines = [], indexRows = [], archive = null, queued = [] } = {}) {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-frozen-scope-'));
  await fs.mkdir(path.join(AI(d), 'tasks'), { recursive: true });
  await fs.writeFile(path.join(AI(d), 'INDEX.md'), `${HEADER}${indexRows.map((r) => (typeof r === 'string' ? r : row(r.id, r.status))).join('\n')}\n`);
  await fs.writeFile(path.join(AI(d), 'RUN.md'), [
    'Command: handoff-fullstack',
    'Goal: finish',
    'Base: main',
    ...runLines,
    'Cursor: x',
    'Next: none',
  ].join('\n') + '\n');
  for (const slug of queued) {
    const dir = path.join(AI(d), 'queued', slug);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'HANDOFF.md'), `# ${slug}\n`);
  }
  if (archive) {
    const dir = path.join(d, 'docs', 'AI_HANDOFF', 'archive', archive.cycle);
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'INDEX.md'),
      `${HEADER}${archive.rows.map((r) => (typeof r === 'string' ? r : row(r.id, r.status))).join('\n')}\n`);
    for (const file of archive.files ?? []) await fs.writeFile(path.join(dir, file), '# t\n');
  }
  return d;
}

const evalStop = (d) => coord.evaluateHandoffCursor({ ownership: { status: 'OWNED' }, projectRoot: d });
const blockText = async (d) => JSON.stringify(await evalStop(d));

// ── completion predicate (live INDEX) ──────────────────────────────────────

test('completion: the current cycle mapping governs a reused id; stale cycle lines never block', async () => {
  const d = await project({
    runLines: [
      'Phase: done',
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: cycle-01/TASK-001 = queue:alpha',
      'TaskScope: TASK-001 = queue:alpha',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
    ],
    indexRows: [{ id: 'TASK-001', status: 'done' }],
  });
  try {
    assert.equal((await evalStop(d)).kind, 'none', 'cycle-02 TASK-001 is done and mapped into the frozen scope');
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('completion: an in-scope unfinished row still blocks, named by id', async () => {
  const d = await project({
    runLines: [
      'Phase: done',
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
    ],
    indexRows: [{ id: 'TASK-001', status: 'ready' }],
  });
  try {
    assert.match(await blockText(d), /TASK-001=ready/);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('completion: a known row mapped outside the frozen scope is excluded in both directions', async () => {
  const d = await project({
    runLines: [
      'Phase: done',
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
      'TaskScope: cycle-02/TASK-002 = queue:alpha',
    ],
    // TASK-002 is NOT done — but it is explicitly out of scope, so it cannot block.
    indexRows: [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-002', status: 'ready' }],
  });
  try {
    assert.equal((await evalStop(d)).kind, 'none');
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('completion is refused on an unresolved mapping even when the row itself is done', async () => {
  const d = await project({
    runLines: [
      'Phase: done',
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
    ],
    // TASK-003 is terminal but unmapped under the active scope: reconcile, never complete.
    indexRows: [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-003', status: 'done' }],
  });
  try {
    const text = await blockText(d);
    assert.match(text, /TASK-003/);
    assert.match(text, /reconcil/i);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('completion is refused on an ambiguous unqualified mapping (another cycle qualified the id)', async () => {
  const d = await project({
    runLines: [
      'Phase: done',
      'Cycle: 02',
      'ScopeQueue: alpha',
      'TaskScope: TASK-001 = queue:alpha',
      'TaskScope: cycle-01/TASK-001 = queue:alpha',
    ],
    indexRows: [{ id: 'TASK-001', status: 'done' }],
  });
  try {
    const text = await blockText(d);
    assert.match(text, /ambiguous/i);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

// ── blocked predicate ──────────────────────────────────────────────────────

test('blocked: an executable row mapped outside the frozen scope does not keep the run open', async () => {
  const d = await project({
    runLines: [
      'Phase: blocked',
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
      'TaskScope: cycle-02/TASK-002 = queue:alpha',
    ],
    indexRows: [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-002', status: 'ready' }],
  });
  try {
    assert.equal((await evalStop(d)).kind, 'none', 'out-of-scope READY work must not veto the blocked release');
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('blocked: an unknown-mapping row is retained and keeps the run open', async () => {
  const d = await project({
    runLines: [
      'Phase: blocked',
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
    ],
    // TASK-002 ready but unmapped under the active scope: retained (never dropped).
    indexRows: [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-002', status: 'ready' }],
  });
  try {
    const text = await blockText(d);
    assert.equal(JSON.parse(text).kind, 'block');
    assert.match(text, /TASK-002=ready/);
    assert.match(text, /reconcil/i);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('blocked: a legacy run without frozen scope keeps today behavior (every row counts)', async () => {
  const d = await project({
    runLines: ['Phase: blocked'],
    indexRows: [{ id: 'TASK-001', status: 'ready' }],
  });
  try {
    assert.equal(JSON.parse(await blockText(d)).kind, 'block');
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

// ── archive predicate (finalized cycle snapshot) ───────────────────────────

test('archive predicate: snapshot rows resolve against the ARCHIVE cycle keys', async () => {
  const d = await project({
    runLines: [
      'Phase: done',
      'GoalScope: run-all',
      'ExitPredicate: all(index:all-done)',
      // The run is pinned to the cycle it just finalized: its own archive is the evidence.
      'Cycle: 01',
      'ScopeQueue: beta',
      'TaskScope: cycle-01/TASK-001 = queue:beta',
    ],
    indexRows: [],
    archive: { cycle: 'cycle-01', rows: [{ id: 'TASK-001', status: 'done' }], files: ['TASK-001.md'] },
  });
  try {
    assert.equal((await evalStop(d)).kind, 'none', 'the archived cycle-01 row is terminal and in scope');
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('archive predicate: an archived row mapped to another queue is excluded; unresolved still fails', async () => {
  // Out-of-scope archived row: excluded, cannot block.
  const out = await project({
    runLines: [
      'Phase: done',
      'GoalScope: run-all',
      'ExitPredicate: all(index:all-done)',
      'Cycle: 01',
      'ScopeQueue: beta',
      'TaskScope: cycle-01/TASK-002 = queue:alpha',
      'TaskScope: cycle-01/TASK-001 = queue:beta',
    ],
    indexRows: [],
    archive: {
      cycle: 'cycle-01',
      rows: [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-002', status: 'ready' }],
      files: ['TASK-001.md', 'TASK-002.md'],
    },
  });
  try {
    assert.equal((await evalStop(out)).kind, 'none');
  } finally {
    await fs.rm(out, { recursive: true, force: true });
  }
  // Unmapped archived row under the active scope: retained + reconciliation → fail closed.
  const unresolved = await project({
    runLines: [
      'Phase: done',
      'GoalScope: run-all',
      'ExitPredicate: all(index:all-done)',
      'Cycle: 01',
      'ScopeQueue: beta',
      'TaskScope: cycle-01/TASK-001 = queue:beta',
    ],
    indexRows: [],
    archive: {
      cycle: 'cycle-01',
      rows: [{ id: 'TASK-001', status: 'done' }, { id: 'TASK-009', status: 'done' }],
      files: ['TASK-001.md', 'TASK-009.md'],
    },
  });
  try {
    const text = await blockText(unresolved);
    assert.match(text, /TASK-009/);
    assert.match(text, /reconcil/i);
  } finally {
    await fs.rm(unresolved, { recursive: true, force: true });
  }
});

// ── archive sentinel: an in-scope NOT-done row must never be filtered into a release ──
// The archive snapshot pairs an in-scope row that is NOT terminal with a done decoy.
// If scope filtering drops the in-scope row, only the done decoy remains and the
// all-done predicate mints a false completion — the filtering bug would be masked
// by an empty archive without this control.

test('archive sentinel: a repair chain resolved by the current-cycle mapping keeps its ready row blocking', async () => {
  const d = await project({
    runLines: [
      'Phase: done',
      'GoalScope: run-all',
      'ExitPredicate: all(index:all-done)',
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: TASK-001 = queue:alpha',
      'TaskScope: cycle-01/TASK-001 = queue:alpha',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
      'TaskScope: cycle-02/TASK-002 = repair:TASK-001',
      'TaskScope: cycle-02/TASK-099 = queue:beta',
    ],
    indexRows: [],
    archive: {
      cycle: 'cycle-02',
      rows: [{ id: 'TASK-002', status: 'ready' }, { id: 'TASK-099', status: 'done' }],
      files: ['TASK-002.md', 'TASK-099.md'],
    },
  });
  try {
    const text = await blockText(d);
    assert.equal(JSON.parse(text).kind, 'block');
    assert.match(text, /TASK-002/);
    assert.match(text, /ready/);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('archive sentinel: a cross-cycle inherited repair chain keeps its ready row blocking', async () => {
  // TASK-002 → repair:cycle-01/TASK-001 → bare parent TASK-003 resolves in the
  // inherited cycle-01 (queue:alpha ∈ ScopeQueue: alpha), so the row stays in scope.
  const d = await project({
    runLines: [
      'Phase: done',
      'GoalScope: run-all',
      'ExitPredicate: all(index:all-done)',
      'Cycle: 03',
      'ScopeQueue: alpha',
      'TaskScope: cycle-03/TASK-002 = repair:cycle-01/TASK-001',
      'TaskScope: cycle-01/TASK-001 = repair:TASK-003',
      'TaskScope: cycle-01/TASK-003 = queue:alpha',
      'TaskScope: cycle-03/TASK-003 = queue:beta',
      'TaskScope: cycle-03/TASK-099 = queue:alpha',
    ],
    indexRows: [],
    archive: {
      cycle: 'cycle-03',
      rows: [{ id: 'TASK-002', status: 'ready' }, { id: 'TASK-099', status: 'done' }],
      files: ['TASK-002.md', 'TASK-099.md'],
    },
  });
  try {
    const text = await blockText(d);
    assert.equal(JSON.parse(text).kind, 'block');
    assert.match(text, /TASK-002/);
    assert.match(text, /ready/);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('archive sentinel: a done row with case-conflicted plan mappings is held for reconciliation', async () => {
  const d = await project({
    runLines: [
      'Phase: done',
      'GoalScope: run-all',
      'ExitPredicate: all(index:all-done)',
      'Cycle: 02',
      'ScopePlans: docs/plans/alpha.md',
      'TaskScope: cycle-02/TASK-002 = plan:docs/plans/alpha.md',
      'TaskScope: cycle-02/TASK-002 = plan:docs/plans/Alpha.md',
    ],
    indexRows: [],
    archive: { cycle: 'cycle-02', rows: [{ id: 'TASK-002', status: 'done' }], files: ['TASK-002.md'] },
  });
  try {
    const text = await blockText(d);
    assert.equal(JSON.parse(text).kind, 'block', 'case-only duplicate plan mappings must not silently merge');
    assert.match(text, /reconcil/i);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

test('blocked sentinel: a READY repair whose parent mapping is conflicted keeps the run open', async () => {
  // The conflict diagnostic blocks completion, but the blocked predicate must not use
  // the same conflict to silently drop the READY repair from scope and release the run.
  const d = await project({
    runLines: [
      'Phase: blocked',
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: cycle-02/TASK-001 = queue:alpha',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
      'TaskScope: cycle-02/TASK-002 = repair:TASK-001',
    ],
    indexRows: [{ id: 'TASK-002', status: 'ready' }],
  });
  try {
    const text = await blockText(d);
    assert.equal(JSON.parse(text).kind, 'block', 'a conflicted parent must not exclude READY repair work');
    assert.match(text, /TASK-002/);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});

// ── grounded-cancellation successor fix (P2): strictly higher -R<n> only ───

test('grounded cancellation: a superseded row is NOT resolved by its own predecessor sibling', async () => {
  // TASK-001-R2 (cancelled_superseded) used to count as resolved because sibling R1
  // (a LOWER repair number) was done. R1 delivers the ROOT obligation, not R2's.
  const tasks = [
    { id: 'TASK-001', status: 'cancelled_superseded' },
    { id: 'TASK-001-R1', status: 'done' },
    { id: 'TASK-001-R2', status: 'cancelled_superseded' },
  ];
  const goal = coord.deriveGoalStatus({ runCursor: { phase: 'done' }, tasks, ledger: { verdict: 'pass' } });
  assert.notEqual(goal.status, 'COMPLETED');
});

test('grounded cancellation: direct and chained strictly-higher successors still resolve', async () => {
  const ok = coord.deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [{ id: 'TASK-001', status: 'cancelled_superseded' }, { id: 'TASK-001-R1', status: 'done' }],
    ledger: { verdict: 'pass' },
  });
  assert.equal(ok.status, 'COMPLETED');
  const chained = coord.deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [{ id: 'TASK-001', status: 'cancelled_superseded' }, { id: 'TASK-001-R1', status: 'cancelled_superseded' }, { id: 'TASK-001-R2', status: 'done' }],
    ledger: { verdict: 'pass' },
  });
  assert.equal(chained.status, 'COMPLETED');
});

test('grounded cancellation: repair suffixes compare numerically (R2 done does not resolve R10)', async () => {
  const goal = coord.deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [
      { id: 'TASK-001', status: 'cancelled_superseded' },
      { id: 'TASK-001-R2', status: 'done' },
      { id: 'TASK-001-R10', status: 'cancelled_superseded' },
    ],
    ledger: { verdict: 'pass' },
  });
  assert.notEqual(goal.status, 'COMPLETED');
  const resolved = coord.deriveGoalStatus({
    runCursor: { phase: 'done' },
    tasks: [
      { id: 'TASK-001', status: 'cancelled_superseded' },
      { id: 'TASK-001-R10', status: 'done' },
      { id: 'TASK-001-R2', status: 'cancelled_superseded' },
    ],
    ledger: { verdict: 'pass' },
  });
  assert.equal(resolved.status, 'COMPLETED');
});

test('grounded cancellation: the real evaluator blocks the predecessor-resolved snapshot', async () => {
  const d = await project({
    runLines: ['Phase: done', 'ExitPredicate: all(index:all-done)'],
    indexRows: [
      { id: 'TASK-001', status: 'cancelled_superseded' },
      { id: 'TASK-001-R1', status: 'done' },
      { id: 'TASK-001-R2', status: 'cancelled_superseded' },
    ],
  });
  try {
    const text = await blockText(d);
    assert.match(text, /TASK-001-R2/);
  } finally {
    await fs.rm(d, { recursive: true, force: true });
  }
});
