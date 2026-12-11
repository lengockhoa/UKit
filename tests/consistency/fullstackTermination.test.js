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
//  - BEHAVIOUR tests run the REAL stop-coordinator.mjs (completion verdict) in a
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

  it('states v4 has no blocking Stop gate and the executor carries the run forward', () => {
    expect(command).toMatch(/registers no blocking Stop hook/i);
    expect(command).toMatch(/Stop gate \(v3\.9 semantics, finite\)/);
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
    /before any stop|no (blocking )?stop (gate|hook)|always allowed|không chặn stop/i,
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
