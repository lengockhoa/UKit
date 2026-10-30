import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Bounded owner addition — /ukit:handoff-fullstack terminates proactively:
// the run owner reconciles the whole assignment BEFORE any stop and picks the
// correct ending (turn wait vs run done) itself, instead of relying on
// repeated Stop-gate rejection to push it back to work.
//
// Two layers, matching the repo's established test posture:
//  - TEXT contracts pin what the playbook tells the orchestrator to do (the
//    new pre-stop reconciliation section). These are the TDD RED layer.
//  - BEHAVIOUR tests run the REAL stop-coordinator.mjs (--evaluate-stop) in a
//    disposable project to pin the supported host mechanics the playbook text
//    must align with. They do NOT prove model compliance — that is the
//    parent's live-host probe list.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMMAND = path.join(ROOT, 'template_project', '.claude', 'commands', 'ukit', 'handoff-fullstack.md');
const COMMAND_MIRROR = path.join(ROOT, '.claude', 'commands', 'ukit', 'handoff-fullstack.md');
const TEMPLATE_RUNTIME = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');

const RUN_ID = `handoff-${'f'.repeat(64)}`;
const command = fs.readFileSync(COMMAND, 'utf8');

// --- Text contracts (RED before the playbook addition lands) ---------------

function reconciliationSection(text) {
  const start = text.indexOf('Pre-stop reconciliation');
  if (start === -1) return '';
  const end = text.indexOf('\n## ', start);
  return text.slice(start, end === -1 ? text.length : end);
}

describe('playbook: pre-stop reconciliation section exists (text)', () => {
  it('has a dedicated pre-stop reconciliation section', () => {
    expect(command).toContain('Pre-stop reconciliation');
  });

  it('frames the Stop gate as the backstop, never the plan', () => {
    expect(command).toMatch(/backstop, never the plan/i);
  });

  it('reconciles all ten stop dimensions by name', () => {
    const section = reconciliationSection(command);
    for (const dimension of [
      'Tasks', 'Acceptance', 'Findings', 'Jobs', 'Independent',
      'Integration', 'Release', 'Consumer', 'Pause', 'Blocker',
    ]) {
      expect(section).toContain(dimension);
    }
  });

  it('distinguishes a turn wait from run done', () => {
    expect(command).toMatch(/Turn wait ≠ run done/i);
    const section = reconciliationSection(command);
    expect(section).toMatch(/turn wait/i);
    expect(section).toMatch(/run done/i);
  });

  it('running jobs are awaited and consumed via supported host mechanics, never duplicated', () => {
    const section = reconciliationSection(command);
    expect(section).toMatch(/await/i);
    expect(section).toMatch(/consum/i);
    expect(section).toMatch(/never spawn a second job|never a duplicate job|no duplicated job/i);
  });

  it('a completed run is never restarted by its own echo (no new work on reinvoke)', () => {
    const section = reconciliationSection(command);
    expect(section).toMatch(/re-invoked|reinvoked|reinwoke/i);
    expect(section).toMatch(/no-op/i);
    expect(section).toMatch(/new explicit user request|explicit new user request/i);
  });

  it('a pause releases the session, retains the backlog, and never mints completion', () => {
    const section = reconciliationSection(command);
    expect(section).toMatch(/Paused: yes/);
    expect(section).toMatch(/backlog is retained|retains the backlog|backlog retained/i);
    expect(section).toMatch(/never mint|completion is never/i);
  });

  it('a turn wait survives compaction through the cursor, not an instruction loop', () => {
    const section = reconciliationSection(command);
    expect(section).toMatch(/compact/i);
    expect(section).not.toMatch(/run \/compact to wait|keep running \/compact/i);
  });

  it('blocked stays reserved for one shared external blocker with evidence and recovery', () => {
    const section = reconciliationSection(command);
    expect(section).toMatch(/external blocker/i);
    expect(section).toMatch(/evidence/i);
  });
});

describe('playbook: initial cursor precedes mutating dispatch (text)', () => {
  it('checkpoints P0/P1 before a folding worker can change the canonical plan', () => {
    const start = command.indexOf('### Run cursor — write after every step');
    const end = command.indexOf('\n```', start);
    const preamble = command.slice(start, end).replace(/\s+/g, ' ');
    expect(preamble).toContain('Before dispatching any mutating worker');
    expect(preamble).toContain('P0/P1');
    expect(preamble).toContain('read back');
    expect(preamble).toContain('Do not defer cursor creation until P2');
    expect(preamble).toContain('omit ExitPredicate until P2');
  });

  it('resumes an authorized interrupted fold without admitting unrelated blueprints', () => {
    const start = command.indexOf('**Never overwrite a live run to consume a queued blueprint.**');
    const end = command.indexOf('**Recovery rule', start);
    const rule = command.slice(start, end).replace(/\s+>\s*/g, ' ').replace(/\s+/g, ' ');
    expect(rule).toContain('already-authorized fold');
    expect(rule).toContain('frozen scope');
    expect(rule).toContain('Next:');
    expect(rule).toContain('unrelated queued blueprints');
    expect(rule).not.toContain('only when no run is mid-flight');
  });
});

describe('playbook: mirror parity (text)', () => {
  it('active command mirror matches the template command', () => {
    expect(fs.readFileSync(COMMAND_MIRROR, 'utf8')).toBe(command);
  });
});

// --- Behaviour: real stop-coordinator.mjs in a disposable project ----------

describe('three-host parity: Claude command vs OMP rule vs Codex instruction (text)', () => {
  const HOSTS = {
    claude: 'template_project/.claude/commands/ukit/handoff-fullstack.md',
    omp: 'template_project/.omp/RULES.md',
    codex: 'template_project/instructions/core.md',
  };
  // Shared contract tokens each host must carry. Each is a substring of the
  // rendered/canonical text on that host (case-insensitive where wording differs).
  const SHARED = [
    /turn wait/i,
    /run done/i,
    /reconcil/i,
    /stop gate/i,
    /ready independent work|READY independent|independent READY/i,
  ];

  for (const [host, rel] of Object.entries(HOSTS)) {
    it(`${host} host carries the reconciliation contract tokens`, () => {
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      for (const re of SHARED) {
        expect(text, `${host} (${rel}) missing ${re}`).toMatch(re);
      }
    });
  }

  it('the blocked release never reads as completion on any host (no bare blocked-is-done wording)', () => {
    for (const rel of Object.values(HOSTS)) {
      const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      expect(text, `${rel} must not say blocked means done`).not.toMatch(/blocked\s*(=|means|is)\s*done/i);
    }
  });
});

describe('stop-coordinator host mechanics the reconciliation relies on (real runtime)', () => {
  let sandbox;
  let coordinatorPath;

  function copyRuntime(name) {
    const dest = path.join(sandbox, '.claude', 'ukit', 'runtime', name);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), dest);
  }

  function writeConfig() {
    const dir = path.join(sandbox, '.ukit', 'storage');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'config.json'),
      JSON.stringify({ handoff: { fullstack: { stopGateEnabled: true, stopGateScope: 'project' } } }),
      'utf8',
    );
  }

  function writeRun(lines) {
    const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
    fs.mkdirSync(dir, { recursive: true });
    const withId = lines.some((line) => /^RunId:/i.test(line)) ? lines : [lines[0], `RunId: ${RUN_ID}`, ...lines.slice(1)];
    fs.writeFileSync(path.join(dir, 'RUN.md'), `${withId.join('\n')}\n`, 'utf8');
  }

  // Ownership is decided by the authority record only: the session that reaches Stop must hold the run.
  // The first session binds; later sessions take over through the explicit resume claim, as a real resume would.
  function ownRun(sessionId) {
    const rt = JSON.stringify(path.join(sandbox, '.claude', 'ukit', 'runtime', 'handoff-provenance.mjs'));
    const identity = `{ sessionId: ${JSON.stringify(sessionId)}, taskInstanceId: ${JSON.stringify(`task-${sessionId}`)}, routeGeneration: ${JSON.stringify(`gen-${sessionId}`)} }`;
    const script = `import(${rt}).then(async (m) => {
      const base = { projectRoot: ${JSON.stringify(sandbox)}, runId: ${JSON.stringify(RUN_ID)} };
      try { await m.bindHandoffRun({ ...base, ...${identity} }); } catch {}
      try { await m.claimHandoffResume({ ...base, ...${identity} }); } catch {}
    })`;
    spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
    const dir = path.join(sandbox, '.ukit', 'storage', 'cache', 'route-state');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${sessionId}.json`), JSON.stringify({ sessionId, taskInstanceId: `task-${sessionId}`, routeGeneration: `gen-${sessionId}`, handoffRunId: RUN_ID }));
  }

  // A row is a status (auto-id TASK-00<n> by position) or an explicit [id, status] pair, so a
  // recovery successor can carry its real `TASK-<n>-R<k>` id.
  function writeIndex(statuses) {
    const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
    fs.mkdirSync(dir, { recursive: true });
    const rows = statuses
      .map((s, i) => {
        const [id, status] = Array.isArray(s) ? s : [`TASK-00${i + 1}`, s];
        return `| ${id} | t | 1 | none | ${status} | M | - | 2026-10-23 |`;
      })
      .join('\n');
    fs.writeFileSync(
      path.join(dir, 'INDEX.md'),
      `# Index\n\n| ID | Title | Wave | Deps | Status | Size | Notes | Updated |\n|---|---|---|---|---|---|---|---|\n${rows}\n`,
      'utf8',
    );
  }

  function runCoordinator(payload) {
    ownRun(payload.session_id || 'sess-term');
    const result = spawnSync(process.execPath, [coordinatorPath, '--evaluate-stop'], {
      cwd: sandbox,
      env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
      input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'sess-term', ...payload }),
      encoding: 'utf8',
      timeout: 20_000,
    });
    const line = String(result.stdout || '').split('\n').map((s) => s.trim()).find(Boolean);
    return {
      status: result.status,
      decision: line ? JSON.parse(line) : null,
      stdout: result.stdout || '',
    };
  }

  const RUN_IN_FLIGHT = [
    'Command: handoff-fullstack',
    'Goal: ship the termination contract',
    'Base: main',
    'Phase: I3',
    'Cursor: wave 1 done — TASK-001',
    'Next: wave 2',
  ];

  beforeEach(() => {
    sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-fullstack-term-'));
    // handoff-task-scope.mjs is a static import of stop-coordinator.mjs (frozen TaskScope
    // selector) — stage it too or the sandboxed coordinator fails to load.
    ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs', 'handoff-intent.mjs', 'handoff-provenance.mjs'].forEach(copyRuntime);
    // Silent completion lane: only the handoff-cursor lane decides in these tests.
    fs.writeFileSync(path.join(sandbox, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs'), '', 'utf8');
    writeConfig();
    coordinatorPath = path.join(sandbox, '.claude/ukit/runtime/stop-coordinator.mjs');
  });

  afterEach(() => {
    fs.rmSync(sandbox, { recursive: true, force: true });
  });

  it('an in-flight run is bounced with its own Next: step (recap is not completion)', () => {
    writeRun(RUN_IN_FLIGHT);
    writeIndex(['done']);

    const { status, decision } = runCoordinator({});

    expect(status).toBe(0);
    expect(decision.decision).toBe('block');
    expect(decision.reason).toContain('wave 2');
    expect(decision.reason).toContain('CONTINUE IMMEDIATELY');
  });

  it('CONTROL ONLY (distinct session, not live re-fire): a stop_hook_active Stop releases instead of re-blocking', () => {
    // CONTROL, not live-host evidence. A distinct session_id is NOT a same-session
    // re-fire: it sidesteps the per-session alreadyCoordinatedThisStop dedupe, so
    // this only proves the stop_hook_active valve branch of the real coordinator.
    // Live Claude Code re-fire behaviour is unverified; no gate weakening is claimed.
    writeRun(RUN_IN_FLIGHT);
    writeIndex(['done']);

    const first = runCoordinator({});
    expect(first.decision.decision).toBe('block');

    const second = runCoordinator({ stop_hook_active: true, session_id: 'sess-term-control' });
    expect(second.status).toBe(0);
    expect(second.decision?.decision).not.toBe('block');
    expect(second.decision.systemMessage).toContain('stop_hook_active');
  });

  it('terminal idempotency on a fresh session: a finished run stays released and RUN/INDEX are untouched', () => {
    writeRun([
      ...RUN_IN_FLIGHT.slice(0, 3),
      'Phase: done',
      'Cursor: run complete — all tasks approved',
      'Next: none',
      'ExitPredicate: all(index:all-done)',
    ]);
    writeIndex([['TASK-001', 'done'], ['TASK-002', 'cancelled_superseded'], ['TASK-002-R1', 'done']]);
    const runBefore = fs.readFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
    const indexBefore = fs.readFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'INDEX.md'), 'utf8');

    // Fresh session id: outside the per-session dedupe window, so this is a real evaluation.
    const reinvoke = runCoordinator({ session_id: 'sess-term-idem-2' });
    expect(reinvoke.status).toBe(0);
    expect(reinvoke.stdout.trim()).toBe('');
    expect(fs.readFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8')).toBe(runBefore);
    expect(fs.readFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'INDEX.md'), 'utf8')).toBe(indexBefore);
  });

  it('exhausted blocker with no READY work releases the stop; READY independent work does not', () => {
    // Exhausted: every remaining row is blocked/cancelled, so the blocker is the whole remainder.
    writeRun([...RUN_IN_FLIGHT.slice(0, 3), 'Phase: blocked', 'Cursor: credential missing', 'Next: none']);
    writeIndex([['TASK-001', 'blocked'], ['TASK-002', 'cancelled_superseded'], ['TASK-002-R1', 'done']]);
    const exhausted = runCoordinator({});
    expect(exhausted.status).toBe(0);
    expect(exhausted.decision).toBeNull();
  });

  it('blocked with an independent READY row is NOT released as complete', () => {
    // Counterexample to the bare "Phase: blocked is terminal" reading: TASK-002 is still
    // READY and independent of the blocker, so the whole run must not be released as done.
    writeRun([...RUN_IN_FLIGHT.slice(0, 3), 'Phase: blocked', 'Cursor: TASK-001 credential missing', 'Next: none']);
    writeIndex(['blocked', 'ready']);

    const { status, decision } = runCoordinator({});

    expect(status).toBe(0);
    expect(decision).not.toBeNull();
    expect(decision.decision).toBe('block');
    expect(decision.reason).toContain('TASK-002=ready');
  });

  it('a clean complete releases with no rejection: done + satisfied predicate is silent', () => {
    writeRun([
      ...RUN_IN_FLIGHT.slice(0, 3),
      'Phase: done',
      'Cursor: run complete — all tasks approved',
      'Next: none',
      'ExitPredicate: all(index:all-done)',
    ]);
    writeIndex([['TASK-001', 'done'], ['TASK-002', 'cancelled_superseded'], ['TASK-002-R1', 'done']]);

    const first = runCoordinator({});
    expect(first.status).toBe(0);
    expect(first.stdout.trim()).toBe('');

    // A completed run re-invoked (stale watchdog, repeated prompt) stays
    // released — the gate never re-blocks a finished run into new work.
    const second = runCoordinator({});
    expect(second.status).toBe(0);
    expect(second.stdout.trim()).toBe('');
  });

  it('done means the predicate is true: an unfinished index bounces a done claim', () => {
    writeRun([
      ...RUN_IN_FLIGHT.slice(0, 3),
      'Phase: done',
      'Cursor: run complete — claimed early',
      'Next: none',
      'ExitPredicate: all(index:all-done)',
    ]);
    writeIndex(['done', 'ready']);

    const { status, decision } = runCoordinator({});

    expect(status).toBe(0);
    expect(decision.decision).toBe('block');
    expect(decision.reason).toContain('ExitPredicate is not satisfied');
    expect(decision.reason).toContain('TASK-002=ready');
  });

  it('Phase: blocked is terminal — the stop releases (true external blocker)', () => {
    writeRun([
      ...RUN_IN_FLIGHT.slice(0, 3),
      'Phase: blocked',
      'Cursor: external credential missing — all remaining tasks share it',
      'Next: none',
    ]);

    const { status, decision } = runCoordinator({});

    expect(status).toBe(0);
    expect(decision).toBeNull();
  });

  // Deps-aware fixtures. Rows are [ID, Deps, Status] so the Deps column is explicit.
  function writeIndexRows(rows) {
    const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
    fs.mkdirSync(path.join(dir, 'tasks'), { recursive: true });
    // Real 8-column INDEX schema (no Deps column); dependencies live in the task file.
    const body = rows
      .map(([id, , status]) => `| ${id} | t | P1 | M | ${status} | - | - | tasks/${id}.md |`)
      .join('\n');
    for (const [id, deps] of rows) {
      const list = deps === 'none' ? '- (none)' : `- ${deps}`;
      fs.writeFileSync(path.join(dir, 'tasks', `${id}.md`), `# ${id}\n\n## Dependencies\n\n${list} <!-- note -->\n\n## Interfaces\n`, 'utf8');
    }
    fs.writeFileSync(
      path.join(dir, 'INDEX.md'),
      `# Index\n\n| ID | Title | Priority | Size | Status | Owner | Reviewer | File |\n|----|-------|----------|------|--------|-------|----------|------|\n${body}\n`,
      'utf8',
    );
  }

  it('deps-aware: a READY row with no deps is independent work, so a blocked run is not released', () => {
    writeRun([...RUN_IN_FLIGHT.slice(0, 3), 'Phase: blocked', 'Cursor: TASK-001 blocked', 'Next: none']);
    writeIndexRows([
      ['TASK-001', 'none', 'blocked'],
      ['TASK-002', 'none', 'ready'],
    ]);

    const { status, decision } = runCoordinator({});

    expect(status).toBe(0);
    expect(decision?.decision).toBe('block');
    expect(decision.reason).toContain('TASK-002');
  });

  it('deps-aware: a READY row that depends on the blocked task is not independent (blocked run releases as blocked)', () => {
    writeRun([...RUN_IN_FLIGHT.slice(0, 3), 'Phase: blocked', 'Cursor: TASK-001 blocked', 'Next: none']);
    writeIndexRows([
      ['TASK-001', 'none', 'blocked'],
      ['TASK-002', 'TASK-001', 'ready'],
    ]);

    const { status, decision } = runCoordinator({});

    expect(status).toBe(0);
    expect(decision).toBeNull();
  });

  it('archived history rows do not keep a blocked run open', () => {
    writeRun([...RUN_IN_FLIGHT.slice(0, 3), 'Phase: blocked', 'Cursor: TASK-002 blocked', 'Next: none']);
    writeIndexRows([
      ['TASK-001', 'none', 'archived'],
      ['TASK-002', 'none', 'blocked'],
    ]);

    const { decision } = runCoordinator({});

    expect(decision?.decision).not.toBe('block');
  });

  it('deps-aware: prose in Dependencies is not a dependency declaration', () => {
    writeRun([...RUN_IN_FLIGHT.slice(0, 3), 'Phase: blocked', 'Cursor: TASK-001 blocked', 'Next: none']);
    writeIndexRows([
      ['TASK-001', 'none', 'blocked'],
      ['TASK-002', 'none', 'ready'],
    ]);
    fs.writeFileSync(
      path.join(sandbox, 'docs', 'AI_HANDOFF', 'tasks', 'TASK-002.md'),
      '# TASK-002\n\n## Dependencies\n\nNone. (Unlike TASK-001 this is independent)\n',
      'utf8',
    );

    const { decision } = runCoordinator({});

    expect(decision?.decision).toBe('block');
  });

  it('deps-aware: a READY row whose dependency id is unknown fails closed (run stays open)', () => {
    writeRun([...RUN_IN_FLIGHT.slice(0, 3), 'Phase: blocked', 'Cursor: TASK-001 blocked', 'Next: none']);
    writeIndexRows([
      ['TASK-001', 'none', 'blocked'],
      ['TASK-002', 'TASK-099', 'ready'],
    ]);

    const { decision } = runCoordinator({});

    expect(decision?.decision).toBe('block');
  });

  it('deps-aware: a READY row with an unreadable task file fails closed', () => {
    writeRun([...RUN_IN_FLIGHT.slice(0, 3), 'Phase: blocked', 'Cursor: TASK-001 blocked', 'Next: none']);
    writeIndexRows([
      ['TASK-001', 'none', 'blocked'],
      ['TASK-002', 'none', 'ready'],
    ]);
    fs.rmSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'tasks', 'TASK-002.md'));

    const { decision } = runCoordinator({});

    expect(decision?.decision).toBe('block');
  });

  it('fail-closed: a done claim with no INDEX.md is not released as complete', () => {
    writeRun([
      ...RUN_IN_FLIGHT.slice(0, 3),
      'Phase: done',
      'Cursor: run complete',
      'Next: none',
      'ExitPredicate: all(index:all-done)',
    ]);
    // no writeIndex call: the predicate cannot be evaluated, so completion must not be minted

    const { status, decision } = runCoordinator({});

    expect(status).toBe(0);
    expect(decision, 'fail-closed must emit a decision, not silence').not.toBeNull();
    expect(decision.decision).toBe('block');
    expect(decision.reason).toContain('ExitPredicate');
  });

  it('fail-closed: a done claim with a corrupt INDEX (no table) is not released as complete', () => {
    writeRun([
      ...RUN_IN_FLIGHT.slice(0, 3),
      'Phase: done',
      'Cursor: run complete',
      'Next: none',
      'ExitPredicate: all(index:all-done)',
    ]);
    fs.writeFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'INDEX.md'), '<<<corrupt>>>\n', 'utf8');

    const { status, decision } = runCoordinator({});

    expect(status).toBe(0);
    expect(decision, 'corrupt INDEX must emit a decision, not silence').not.toBeNull();
    expect(decision.decision).toBe('block');
    expect(decision.reason).toContain('ExitPredicate');
  });

  it('a paused run releases the stop with no completion minted and no forced resume', () => {
    writeRun([...RUN_IN_FLIGHT, 'Paused: yes']);
    writeIndex(['ready']);

    const { status, decision } = runCoordinator({});

    expect(status).toBe(0);
    expect(decision.decision).not.toBe('block');
    expect(decision.systemMessage).toContain('PAUSED');
    expect(decision.systemMessage).toContain('nothing is resumed or forced');
  });
});
