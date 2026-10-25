// Frozen RUN scope selection (TaskScope / ScopeQueue / ScopePlans), including
// cycle-qualified keys (`cycle-01/TASK-001`). Pure selector: rows in, selected
// original rows + reconciliation diagnostics out.
import test from 'node:test';
import assert from 'node:assert/strict';
import { selectTaskScope } from '../../template_project/.claude/ukit/runtime/handoff-task-scope.mjs';

const row = (id, extra = {}) => ({ id, status: 'queued', ...extra });
const run = (...lines) => lines.join('\n') + '\n';
const ids = (r) => r.rows.map((x) => x.id);

test('legacy: no scope fields includes every row without mappings or diagnostics', () => {
  const rows = [row('TASK-001'), row('TASK-002-R1'), row('TASK-003', { status: 'done' })];
  const r = selectTaskScope(run('Command: handoff-fullstack', 'Phase: implement'), rows);
  assert.deepEqual(ids(r), ['TASK-001', 'TASK-002-R1', 'TASK-003']);
  assert.deepEqual(r.reconciliation, []);
});

test('ScopeQueue excludes a known queue mapping outside the frozen list', () => {
  const rows = [row('TASK-001'), row('TASK-002')];
  const r = selectTaskScope(
    run('ScopeQueue: alpha', 'TaskScope: TASK-001 = queue:alpha', 'TaskScope: TASK-002 = queue:beta'),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-001']);
  assert.deepEqual(r.reconciliation, []);
});

test('ScopeQueue none excludes every queue-mapped row', () => {
  const r = selectTaskScope(run('ScopeQueue: none', 'TaskScope: TASK-001 = queue:alpha'), [row('TASK-001')]);
  assert.deepEqual(ids(r), []);
});

test('ids and queue slugs match case-insensitively; returned rows keep original identity', () => {
  const rows = [row('TASK-001', { title: 'kept' })];
  const r = selectTaskScope(run('ScopeQueue: ALPHA', 'TaskScope: task-001 = queue:alpha'), rows);
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0], rows[0], 'the selector must return the original row object');
});

test('ScopePlans: listed plan kept, unlisted plan excluded; missing ScopePlans means legacy all', () => {
  const rows = [row('TASK-001'), row('TASK-002')];
  const listed = selectTaskScope(
    run('ScopePlans: docs/plans/a.md', 'TaskScope: TASK-001 = plan:docs/plans/a.md', 'TaskScope: TASK-002 = plan:docs/plans/b.md'),
    rows,
  );
  assert.deepEqual(ids(listed), ['TASK-001']);
  const legacyPlans = selectTaskScope(
    run('TaskScope: TASK-001 = plan:docs/plans/a.md', 'TaskScope: TASK-002 = plan:docs/plans/b.md'),
    rows,
  );
  assert.deepEqual(ids(legacyPlans), ['TASK-001', 'TASK-002']);
  assert.deepEqual(legacyPlans.reconciliation, []);
});

test('direct and chained repair mappings inherit the original membership', () => {
  const rows = [
    row('TASK-001'), row('TASK-001-R1'), row('TASK-001-R1-R2'),
    row('TASK-002'), row('TASK-002-R1'),
  ];
  const r = selectTaskScope(
    run(
      'ScopeQueue: alpha',
      'TaskScope: TASK-001 = queue:alpha',
      'TaskScope: TASK-002 = queue:beta',
      'TaskScope: TASK-001-R1 = repair:TASK-001',
      'TaskScope: TASK-001-R1-R2 = repair:TASK-001-R1',
      'TaskScope: TASK-002-R1 = repair:TASK-002',
    ),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-001', 'TASK-001-R1', 'TASK-001-R1-R2']);
  assert.deepEqual(r.reconciliation, []);
});

test('unmapped -R<n> inherits a mapped base; out base excludes silently', () => {
  const rows = [row('TASK-001'), row('TASK-001-R1'), row('TASK-002'), row('TASK-002-R1')];
  const r = selectTaskScope(
    run('ScopeQueue: alpha', 'TaskScope: TASK-001 = queue:alpha', 'TaskScope: TASK-002 = queue:beta'),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-001', 'TASK-001-R1']);
  assert.deepEqual(r.reconciliation, []);
});

test('unmapped -R<n> with an unmapped base is included with a diagnostic, not dropped', () => {
  const rows = [row('TASK-003'), row('TASK-003-R1')];
  const r = selectTaskScope(run('ScopeQueue: alpha', 'TaskScope: TASK-001 = queue:alpha'), rows);
  assert.deepEqual(ids(r), ['TASK-003', 'TASK-003-R1']);
  assert.ok(r.reconciliation.some((m) => /TASK-003/.test(m)));
});

test('unmapped row under an active scope is included with a diagnostic', () => {
  const r = selectTaskScope(run('ScopeQueue: alpha'), [row('TASK-004', { status: 'archived' })]);
  assert.deepEqual(ids(r), ['TASK-004']);
  assert.ok(r.reconciliation.some((m) => /TASK-004/.test(m)));
});

test('malformed TaskScope line is ignored with a diagnostic and the row is included', () => {
  const r = selectTaskScope(run('ScopeQueue: alpha', 'TaskScope: TASK-001 queue:beta'), [row('TASK-001')]);
  assert.deepEqual(ids(r), ['TASK-001']);
  assert.ok(r.reconciliation.some((m) => /malformed/i.test(m)));
});

test('conflicting duplicate TaskScope mappings include the row with a conflict diagnostic', () => {
  const r = selectTaskScope(
    run('ScopeQueue: alpha', 'TaskScope: TASK-001 = queue:alpha', 'TaskScope: TASK-001 = queue:beta'),
    [row('TASK-001')],
  );
  assert.deepEqual(ids(r), ['TASK-001']);
  assert.ok(r.reconciliation.some((m) => /conflict/i.test(m)));
});

test('repair cycle includes both rows with a cycle diagnostic', () => {
  const r = selectTaskScope(
    run('ScopeQueue: alpha', 'TaskScope: TASK-A = repair:TASK-B', 'TaskScope: TASK-B = repair:TASK-A'),
    [row('TASK-A'), row('TASK-B')],
  );
  assert.deepEqual(ids(r), ['TASK-A', 'TASK-B']);
  assert.ok(r.reconciliation.some((m) => /cycle/i.test(m)));
});

test('repair with an absent parent includes the row with a diagnostic', () => {
  const r = selectTaskScope(run('ScopeQueue: alpha', 'TaskScope: TASK-009-R1 = repair:TASK-404'), [row('TASK-009-R1')]);
  assert.deepEqual(ids(r), ['TASK-009-R1']);
  assert.ok(r.reconciliation.some((m) => /absent parent/i.test(m)));
});

test('malformed row id is included and reconciled, never silently dropped', () => {
  const blank = row('');
  const r = selectTaskScope(run('ScopeQueue: alpha', 'TaskScope: TASK-001 = queue:beta'), [blank, row('TASK-001')]);
  assert.equal(r.rows[0], blank);
  assert.deepEqual(ids(r), ['']);
  assert.ok(r.reconciliation.some((m) => /malformed/i.test(m)));
});

test('conflicting ScopeQueue lines include all rows with a diagnostic', () => {
  const r = selectTaskScope(
    run('ScopeQueue: alpha', 'ScopeQueue: beta', 'TaskScope: TASK-001 = queue:beta'),
    [row('TASK-001')],
  );
  assert.deepEqual(ids(r), ['TASK-001']);
  assert.ok(r.reconciliation.some((m) => /ScopeQueue/.test(m)));
});

test('status is not consulted: mapped-out archived row excluded, mapped-in done row kept', () => {
  const rows = [row('TASK-001', { status: 'done' }), row('TASK-002', { status: 'archived' })];
  const r = selectTaskScope(
    run('ScopeQueue: alpha', 'TaskScope: TASK-001 = queue:alpha', 'TaskScope: TASK-002 = queue:beta'),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-001']);
});

// ─── Cycle-qualified keys (`cycle-NN/TASK-xxx`) ────────────────────────────
// TASK ids restart per cycle, so a bare id names BOTH the archived cycle's task and
// the live cycle's task. The current Cycle's mapping must decide — an older cycle's
// mapping is never inherited, and a reused id never overwrites the older line.

test('the current cycle mapping decides: a reused id does not inherit the old cycle scope', () => {
  const rows = [row('TASK-001')];
  // cycle-01 mapped alpha (preserved line); cycle-02 remaps the SAME id to beta.
  const runText = run(
    'Cycle: 02',
    'ScopeQueue: beta',
    'TaskScope: cycle-01/TASK-001 = queue:alpha',
    'TaskScope: cycle-02/TASK-001 = queue:beta',
  );
  assert.deepEqual(ids(selectTaskScope(runText, rows)), ['TASK-001']);
  assert.deepEqual(selectTaskScope(runText, rows).reconciliation, []);
  // Same mapping history, but the run froze alpha: the CURRENT cycle's beta mapping
  // governs, so the row is out — the old alpha line must not keep it in scope.
  const frozenAlpha = run(
    'Cycle: 02',
    'ScopeQueue: alpha',
    'TaskScope: cycle-01/TASK-001 = queue:alpha',
    'TaskScope: cycle-02/TASK-001 = queue:beta',
  );
  assert.deepEqual(ids(selectTaskScope(frozenAlpha, rows)), []);
  assert.deepEqual(selectTaskScope(frozenAlpha, rows).reconciliation, []);
});

test('two cycles may map the same id differently without a conflict diagnostic', () => {
  const r = selectTaskScope(
    run('Cycle: 02', 'ScopeQueue: alpha,beta', 'TaskScope: cycle-01/TASK-001 = queue:alpha', 'TaskScope: cycle-02/TASK-001 = queue:beta'),
    [row('TASK-001')],
  );
  assert.deepEqual(ids(r), ['TASK-001']);
  assert.deepEqual(r.reconciliation, []);
});

test('cycle spellings normalize: `Cycle: 2` and `cycle-2/...` match `cycle-02/...`', () => {
  const rows = [row('TASK-001')];
  const r = selectTaskScope(
    run('Cycle: 2', 'ScopeQueue: beta', 'TaskScope: cycle-2/TASK-001 = queue:beta'),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-001']);
  assert.deepEqual(r.reconciliation, []);
});

test('cycle-qualified repair resolves within its own cycle, not the old one', () => {
  const rows = [row('TASK-001'), row('TASK-001-R1')];
  const r = selectTaskScope(
    run(
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: cycle-01/TASK-001 = queue:alpha',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
      'TaskScope: cycle-02/TASK-001-R1 = repair:TASK-001',
    ),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-001', 'TASK-001-R1']);
  assert.deepEqual(r.reconciliation, []);
});

test('an explicit cycle-qualified repair parent pins that older cycle safely', () => {
  const rows = [row('TASK-009-R1')];
  const r = selectTaskScope(
    run(
      'Cycle: 02',
      'ScopeQueue: alpha',
      'TaskScope: cycle-01/TASK-009 = queue:alpha',
      'TaskScope: cycle-02/TASK-009-R1 = repair:cycle-01/TASK-009',
    ),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-009-R1']);
  assert.deepEqual(r.reconciliation, []);
  // The pinned parent key is exact: no such qualified mapping means absent parent,
  // even though an unqualified line for the same id exists.
  const absent = selectTaskScope(
    run('Cycle: 02', 'ScopeQueue: alpha', 'TaskScope: TASK-009 = queue:alpha', 'TaskScope: TASK-009-R1 = repair:cycle-01/TASK-009'),
    rows,
  );
  assert.deepEqual(ids(absent), ['TASK-009-R1']);
  assert.ok(absent.reconciliation.some((m) => /absent parent/i.test(m)));
});

test('an unqualified mapping is ambiguous once another cycle qualified the same id: included + diagnostic', () => {
  const rows = [row('TASK-001', { status: 'done' })];
  const r = selectTaskScope(
    run(
      'Cycle: 02',
      'ScopeQueue: alpha',
      'TaskScope: TASK-001 = queue:alpha',
      'TaskScope: cycle-01/TASK-001 = queue:alpha',
    ),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-001'], 'ambiguous mapping must be retained, never guessed');
  assert.ok(r.reconciliation.some((m) => /ambiguous/i.test(m) && /TASK-001/.test(m)));
});

test('a row mapped only under another cycle is included with a diagnostic', () => {
  const rows = [row('TASK-005')];
  const r = selectTaskScope(
    run('Cycle: 02', 'ScopeQueue: beta', 'TaskScope: cycle-01/TASK-005 = queue:beta'),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-005']);
  assert.ok(r.reconciliation.some((m) => /TASK-005/.test(m) && /cycle-01/.test(m)));
});

test('unqualified mappings stay legacy-compatible when no cycle ever qualified the id', () => {
  const rows = [row('TASK-001'), row('TASK-002')];
  const withCycle = selectTaskScope(
    run('Cycle: 07', 'ScopeQueue: alpha', 'TaskScope: TASK-001 = queue:alpha', 'TaskScope: TASK-002 = queue:beta'),
    rows,
  );
  assert.deepEqual(ids(withCycle), ['TASK-001']);
  assert.deepEqual(withCycle.reconciliation, []);
  const withoutCycle = selectTaskScope(
    run('ScopeQueue: alpha', 'TaskScope: TASK-001 = queue:alpha', 'TaskScope: TASK-002 = queue:beta'),
    rows,
  );
  assert.deepEqual(ids(withoutCycle), ['TASK-001']);
  assert.deepEqual(withoutCycle.reconciliation, []);
});

test('opts.cycle overrides the RUN Cycle field (archive snapshots resolve against their own cycle)', () => {
  const rows = [row('TASK-001', { status: 'done' })];
  const runText = run(
    'Cycle: 02',
    'ScopeQueue: alpha',
    'TaskScope: cycle-01/TASK-001 = queue:alpha',
    'TaskScope: cycle-02/TASK-001 = queue:beta',
  );
  // Live INDEX context: the current cycle's beta governs → excluded from an alpha scope.
  assert.deepEqual(ids(selectTaskScope(runText, rows)), []);
  // Archive snapshot context: the same rows resolve against cycle-01 → kept.
  const archived = selectTaskScope(runText, rows, { cycle: 'cycle-01' });
  assert.deepEqual(ids(archived), ['TASK-001']);
  assert.deepEqual(archived.reconciliation, []);
});

test('without an active frozen set, cycle ambiguity never produces diagnostics (legacy)', () => {
  const r = selectTaskScope(
    run('Cycle: 02', 'TaskScope: TASK-001 = queue:alpha', 'TaskScope: cycle-01/TASK-001 = queue:alpha'),
    [row('TASK-001')],
  );
  assert.deepEqual(ids(r), ['TASK-001']);
  assert.deepEqual(r.reconciliation, []);
});

// ─── Review round: repair-parent resolution and plan-path case ─────────────

test('a bare repair parent resolves through the current-cycle qualified mapping, not a stale bare line', () => {
  // bare + cycle-01 + cycle-02 all map TASK-001; the run is cycle-02 → the exact
  // cycle-02 mapping wins (queue:beta ∈ ScopeQueue: beta) and the repair stays in scope.
  const rows = [row('TASK-002')];
  const r = selectTaskScope(
    run(
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: TASK-001 = queue:alpha',
      'TaskScope: cycle-01/TASK-001 = queue:alpha',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
      'TaskScope: cycle-02/TASK-002 = repair:TASK-001',
    ),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-002'], 'a READY repair dropped via a stale bare parent line mints false completion');
  assert.deepEqual(r.reconciliation, []);
});

test('a bare repair parent is ambiguous when another cycle qualified the parent id: retained + diagnostic', () => {
  const rows = [row('TASK-002')];
  const r = selectTaskScope(
    run(
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: TASK-001 = queue:alpha',
      'TaskScope: cycle-01/TASK-001 = queue:alpha',
      'TaskScope: cycle-02/TASK-002 = repair:TASK-001',
    ),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-002'], 'an ambiguous parent must be retained, never guessed away');
  assert.ok(r.reconciliation.some((m) => /ambiguous/i.test(m) && /TASK-001/.test(m)));
});

test('an unqualified ancestor after an explicit qualified hop resolves in the inherited cycle', () => {
  // cycle-03 row → repair:cycle-01/TASK-001 → ITS bare parent TASK-003 must resolve in
  // cycle-01 (queue:alpha ∈ ScopeQueue: alpha), NOT in the run cycle-03 (queue:beta).
  const rows = [row('TASK-002')];
  const r = selectTaskScope(
    run(
      'Cycle: 03',
      'ScopeQueue: alpha',
      'TaskScope: cycle-03/TASK-002 = repair:cycle-01/TASK-001',
      'TaskScope: cycle-01/TASK-001 = repair:TASK-003',
      'TaskScope: cycle-01/TASK-003 = queue:alpha',
      'TaskScope: cycle-03/TASK-003 = queue:beta',
    ),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-002'], 'the chain must re-anchor to cycle-01 after the qualified hop');
  assert.deepEqual(r.reconciliation, []);
});

test('plan paths compare case-sensitively: a case-variant path is a different plan (excluded)', () => {
  const rows = [row('TASK-002')];
  const r = selectTaskScope(
    run('Cycle: 02', 'ScopePlans: docs/plans/alpha.md', 'TaskScope: cycle-02/TASK-002 = plan:docs/plans/Alpha.md'),
    rows,
  );
  assert.deepEqual(ids(r), [], 'a case-distinct path is not the frozen plan; the mapping excludes the row');
  assert.deepEqual(r.reconciliation, []);
});

test('plan paths differing only by case are a mapping conflict: retained + diagnostic', () => {
  const rows = [row('TASK-002', { status: 'done' })];
  const r = selectTaskScope(
    run(
      'Cycle: 02',
      'ScopePlans: docs/plans/alpha.md',
      'TaskScope: cycle-02/TASK-002 = plan:docs/plans/alpha.md',
      'TaskScope: cycle-02/TASK-002 = plan:docs/plans/Alpha.md',
    ),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-002']);
  assert.ok(r.reconciliation.some((m) => /conflict/i.test(m)), 'a case-only duplicate must not merge silently');
});

test('a bare repair parent resolving into a conflicted qualified mapping retains the row (before membership)', () => {
  // The first cycle-02/TASK-001 mapping survives in the map while the conflict is only
  // recorded in `conflicted`; the bare repair parent must not silently resolve through
  // that survivor and membership-test one side of the conflict (READY row dropped).
  const rows = [row('TASK-002')];
  const r = selectTaskScope(
    run(
      'Cycle: 02',
      'ScopeQueue: beta',
      'TaskScope: cycle-02/TASK-001 = queue:alpha',
      'TaskScope: cycle-02/TASK-001 = queue:beta',
      'TaskScope: cycle-02/TASK-002 = repair:TASK-001',
    ),
    rows,
  );
  assert.deepEqual(ids(r), ['TASK-002'], 'a conflicted resolved parent must retain the repair row');
  assert.ok(r.reconciliation.some((m) => /conflict/i.test(m)));
});
