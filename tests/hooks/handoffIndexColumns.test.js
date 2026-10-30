import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateHandoffCursor as evaluateCursor } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { bindHandoffRun, resolveCursorApplicability } from '../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';

async function evaluateHandoffCursor(options) {
  const ownership = await resolveCursorApplicability({ projectRoot: root, sessionId: 'fixture-session' });
  return evaluateCursor({ ...options, ownership });
}

const HEAD = '| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n';
let root;
const write = (rel, text) => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rel === 'docs/AI_HANDOFF/RUN.md' ? `RunId: fixture-run\n${text}` : text);
};

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-index-cols-'));
  const identity = { sessionId: 'fixture-session', taskInstanceId: 'fixture-task', routeGeneration: 'fixture-generation', runId: 'fixture-run' };
  await bindHandoffRun({ projectRoot: root, ...identity });
  write('.ukit/storage/cache/route-state/fixture-session.json', JSON.stringify({ ...identity, handoffRunId: identity.runId }));
  write('docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nPhase: done\nExitPredicate: all(index:all-done)\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('handoff INDEX positional parsing', () => {
  it('paused clear cursor does not force unfinished work even if the prior phase was done', async () => {
    write('docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nPhase: done\nPaused: yes\nExitPredicate: all(index:all-done)\n');
    write('docs/AI_HANDOFF/INDEX.md', HEAD + '| TASK-001 | title | - | S | pending_review | - | - | x |\n');
    const result = await evaluateHandoffCursor({ projectRoot: root });
    expect(result.kind).toBe('advisory');
    expect(result.waitForApproval).toBe(true);
  });
  it.each([
    '| TASK-C101-001 | | - | M | done | - | - | tasks/TASK-C101-001.md |',
    '| TASK-C101-002 | title | | | done | - | - | tasks/TASK-C101-002.md |',
  ])('keeps a terminal Status in its column despite blank metadata: %s', async (row) => {
    write('docs/AI_HANDOFF/INDEX.md', HEAD + row + '\n');
    expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('none');
  });

  it('names only the unfinished row when a preceding done row has blank metadata', async () => {
    write('docs/AI_HANDOFF/INDEX.md', HEAD
      + '| TASK-C101-003 | | - | M | done | - | - | x |\n'
      + '| TASK-C101-004 | title | - | M | pending_review | - | - | x |\n');
    const result = await evaluateHandoffCursor({ projectRoot: root });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('TASK-C101-004');
    expect(result.reason).not.toContain('TASK-C101-003');
  });

  it.each([
    ['7 cells (a dropped column shifts done into Status)', '| TASK-C101-006 | title | - | M | done | - | x |'],
    ['9 cells (an extra column)', '| TASK-C101-007 | title | - | M | done | - | - | x | extra |'],
  ])('fails closed on a malformed task row, never reads its shifted status: %s', async (_label, row) => {
    write('docs/AI_HANDOFF/INDEX.md', HEAD + row + '\n');
    const result = await evaluateHandoffCursor({ projectRoot: root });
    expect(result.kind).toBe('block');
    expect(result.reason ?? '').toMatch(/malformed/i);
  });

  it('never shifts an owner named done into an empty Status cell', async () => {
    write('docs/AI_HANDOFF/INDEX.md', HEAD + '| TASK-C101-005 | title | - | M | | done | reviewer | x |\n');
    expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('block');
  });
});

// ─── Archive snapshot error contract (RED) ──────────────────────────────
// Legacy archive without any snapshot may fall back to the task header; a snapshot
// that exists but is unreadable/malformed must fail closed and never release on a
// stale `- Status: done` header. An unlistable cycle dir must not be silently skipped.
describe('archive snapshot error handling', () => {
  // Terminal RUN with no live INDEX rows: the archive is the only evidence.
  const ARCHIVE_RUN = 'Command: handoff-fullstack\nPhase: done\nExitPredicate: all(index:all-done)\n';

  it('missing legacy snapshot falls back to the task header (not an error)', async () => {
    write('docs/AI_HANDOFF/RUN.md', ARCHIVE_RUN);
    write('docs/AI_HANDOFF/INDEX.md', HEAD);
    write('docs/AI_HANDOFF/archive/cycle-03/TASK-001.md', '# TASK-001\n- Status: done\n');
    expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('none');
  });

  it('unreadable snapshot blocks and never falls back to the stale done header', async () => {
    write('docs/AI_HANDOFF/RUN.md', ARCHIVE_RUN);
    write('docs/AI_HANDOFF/INDEX.md', HEAD);
    write('docs/AI_HANDOFF/archive/cycle-04/TASK-001.md', '# TASK-001\n- Status: done\n');
    fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF/archive/cycle-04/INDEX.md'));
    expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('block');
  });

  it('malformed snapshot blocks and never falls back to the stale done header', async () => {
    write('docs/AI_HANDOFF/RUN.md', ARCHIVE_RUN);
    write('docs/AI_HANDOFF/INDEX.md', HEAD);
    write('docs/AI_HANDOFF/archive/cycle-05/TASK-001.md', '# TASK-001\n- Status: done\n');
    write('docs/AI_HANDOFF/archive/cycle-05/INDEX.md', 'garbage without any task rows\n');
    expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('block');
  });

  it('unlistable cycle directory is a failed term, not a silent skip', async () => {
    write('docs/AI_HANDOFF/RUN.md', ARCHIVE_RUN);
    write('docs/AI_HANDOFF/INDEX.md', HEAD);
    write('docs/AI_HANDOFF/archive/cycle-06/TASK-001.md', '# TASK-001\n- Status: done\n');
    const dir = path.join(root, 'docs/AI_HANDOFF/archive/cycle-06');
    fs.chmodSync(dir, 0o000);
    try {
      expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('block');
    } finally {
      fs.chmodSync(dir, 0o755);
    }
  });

  it('paused done cursor with NO explicit predicate and a header-only INDEX is advisory, never none', async () => {
    write('docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nPhase: done\nPaused: yes\nGoalScope: run-all\n');
    write('docs/AI_HANDOFF/INDEX.md', HEAD);
    const result = await evaluateHandoffCursor({ projectRoot: root });
    expect(result.kind).toBe('advisory');
    expect(result.waitForApproval).toBe(true);
  });

  it('paused done cursor with NO explicit predicate and an empty INDEX is advisory, never none', async () => {
    write('docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nPhase: done\nPaused: yes\n');
    write('docs/AI_HANDOFF/INDEX.md', '');
    const result = await evaluateHandoffCursor({ projectRoot: root });
    expect(result.kind).toBe('advisory');
    expect(result.waitForApproval).toBe(true);
  });

  it('paused done cursor with an EXPLICIT predicate is advisory, never none', async () => {
    write('docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nPhase: done\nPaused: yes\nExitPredicate: all(index:all-done)\n');
    write('docs/AI_HANDOFF/INDEX.md', HEAD + '| TASK-001 | title | - | S | ready | - | - | x |\n');
    const result = await evaluateHandoffCursor({ projectRoot: root });
    expect(result.kind).toBe('advisory');
    expect(result.waitForApproval).toBe(true);
  });

  it('an enumerated cycle whose directory vanishes after listing blocks (never silently skipped)', async () => {
    write('docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nPhase: done\nExitPredicate: all(index:all-done)\n');
    write('docs/AI_HANDOFF/INDEX.md', HEAD);
    write('docs/AI_HANDOFF/archive/cycle-09/TASK-001.md', '# TASK-001\n- Status: done\n');
    write('docs/AI_HANDOFF/archive/cycle-10/TASK-002.md', '# TASK-002\n- Status: done\n');
    // cycle-09 is listed, then its readdir fails. A done cycle-10 must not release it.
    const dir = path.join(root, 'docs/AI_HANDOFF/archive/cycle-09');
    fs.chmodSync(dir, 0o000);
    try {
      expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('block');
    } finally {
      fs.chmodSync(dir, 0o755);
    }
  });

  it('a malformed snapshot row blocks instead of shifting Status onto another column', async () => {
    write('docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nPhase: done\nExitPredicate: all(index:all-done)\n');
    write('docs/AI_HANDOFF/INDEX.md', HEAD);
    write('docs/AI_HANDOFF/archive/cycle-11/TASK-003.md', '# TASK-003\n- Status: ready\n');
    write('docs/AI_HANDOFF/archive/cycle-11/INDEX.md', HEAD + '| TASK-003 | t | done | - | - |\n');
    expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('block');
  });

  // ─── Cycle-scoped archive selection (RED) ───────────────────────────────
  // An additive `Cycle:` RUN field pins which archived cycle the run owns. Only that cycle is
  // evaluated; unrelated histories are ignored; a missing assigned cycle fails closed.
  // A RUN without the field keeps the legacy behaviour (every archived cycle counts).
  const CYCLE_RUN = (cycle) => `Command: handoff-fullstack\nPhase: done\nExitPredicate: all(index:all-done)\n${cycle ? `Cycle: ${cycle}\n` : ''}`;

  it('explicit Cycle with no matching archive fails closed, even when an unrelated cycle is done', async () => {
    write('docs/AI_HANDOFF/RUN.md', CYCLE_RUN('cycle-02'));
    write('docs/AI_HANDOFF/INDEX.md', HEAD);
    write('docs/AI_HANDOFF/archive/cycle-01/TASK-001.md', '# TASK-001\n- Status: done\n');
    expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('block');
  });

  it('explicit Cycle ignores an unrelated failing history and releases on the assigned done cycle', async () => {
    write('docs/AI_HANDOFF/RUN.md', CYCLE_RUN('cycle-02'));
    write('docs/AI_HANDOFF/INDEX.md', HEAD);
    write('docs/AI_HANDOFF/archive/cycle-01/TASK-001.md', '# TASK-001\n- Status: ready\n');
    write('docs/AI_HANDOFF/archive/cycle-02/TASK-002.md', '# TASK-002\n- Status: done\n');
    expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('none');
  });

  it('legacy RUN without a Cycle field keeps counting every archived cycle', async () => {
    write('docs/AI_HANDOFF/RUN.md', CYCLE_RUN(null));
    write('docs/AI_HANDOFF/INDEX.md', HEAD);
    write('docs/AI_HANDOFF/archive/cycle-01/TASK-001.md', '# TASK-001\n- Status: ready\n');
    expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('block');
  });

  // ─── Outer-delimiter-less task row (RED) ────────────────────────────────
  it('a task row missing its outer leading pipe is an unsupported row, not silently ignored', async () => {
    write('docs/AI_HANDOFF/RUN.md', 'Command: handoff-fullstack\nPhase: done\nExitPredicate: all(index:all-done)\n');
    write('docs/AI_HANDOFF/INDEX.md', HEAD
      + '| TASK-C101-009 | title | - | M | done | - | - | x |\n'
      + 'TASK-C101-010 | title | - | M | done | - | - | x |\n');
    const result = await evaluateHandoffCursor({ projectRoot: root });
    expect(result.kind).toBe('block');
    expect(result.reason).toMatch(/unsupported task row/i);
  });

  it('a completed unrelated archive cannot prove a live unfinished task in scope', async () => {
    write('docs/AI_HANDOFF/RUN.md', ARCHIVE_RUN);
    write('docs/AI_HANDOFF/INDEX.md', HEAD + '| TASK-900 | live | - | S | ready | - | - | x |\n');
    write('docs/AI_HANDOFF/archive/cycle-08/TASK-001.md', '# TASK-001\n- Status: done\n');
    write('docs/AI_HANDOFF/archive/cycle-08/INDEX.md', HEAD + '| TASK-001 | old | - | S | done | - | - | x |\n');
    expect((await evaluateHandoffCursor({ projectRoot: root })).kind).toBe('block');
  });
});
