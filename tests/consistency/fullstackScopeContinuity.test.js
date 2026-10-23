import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Scope/continuity hardening for /ukit:handoff-fullstack (instruction text).
// These are TEXT contracts: they pin what the command tells the orchestrator to do.
// They do not prove host enforcement; the resume hook is covered by
// fullstackContinuity.test.js (real hook, disposable project).

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMMAND = path.join(ROOT, 'template_project', '.claude', 'commands', 'ukit', 'handoff-fullstack.md');
const COMMAND_MIRROR = path.join(ROOT, '.claude', 'commands', 'ukit', 'handoff-fullstack.md');

const command = fs.readFileSync(COMMAND, 'utf8');
const lines = command.split('\n');

// F3 (finalize + archive) is owned by the archive worker and is excluded from these checks.
const nonF3Lines = lines.filter((l) => !/finalize \+ archive/.test(l));

describe('unsafe git add -A checkpoints are scoped (text)', () => {
  it('no run-owned commit step uses an unscoped git add -A', () => {
    // Flag only executable stage-all commands. A line that states the prohibition
    // ("never ... git add -A") is documentation, not a command.
    const offenders = nonF3Lines.filter((l) => /git add -A/.test(l) && !/\b(never|not|Never|Not)\b/.test(l));
    expect(offenders).toEqual([]);
  });

  it('the I1 checkpoint names foreign dirty paths and never stages them', () => {
    expect(command).toMatch(/Foreign dirty/);
    expect(command).toMatch(/never [`]?git add -A[`]?/i);
  });
});

describe('scoped commits preserve an already-dirty index (text)', () => {
  it('every executable commit lists paths with --only, including the plan checkpoint', () => {
    const commits = lines.filter((line) => /^\s*git (?:commit\b|[^#\n]*&&\s*git commit\b)/.test(line));
    expect(commits.length).toBeGreaterThan(0);
    expect(commits.filter((line) => !/git commit --only .* -- /.test(line))).toEqual([]);
    expect(command).not.toContain('git add docs/AI_HANDOFF/');
  });
});

describe('Phase 0 intake does not auto-import unrelated work (text)', () => {
  it('does not fold all previous-cycle leftovers into this cycle', () => {
    expect(command).not.toMatch(/their leftovers join THIS cycle/);
  });

  it('gates history/archive leftovers on the invocation or ScopePlans', () => {
    expect(command).toMatch(/ScopePlans/);
    expect(command).toMatch(/named (by|in) the invocation/i);
  });

  it('gates Ready-for-AI and queued blueprints on named scope, the rest become Backlog', () => {
    expect(command).not.toMatch(/fold them into the plan\./);
    expect(command).toMatch(/ScopeQueue/);
    expect(command).toMatch(/Backlog:/);
  });

  it('dirty working-tree paths are classified, not blindly checkpointed', () => {
    expect(command).not.toMatch(/must be finished or checkpointed, never silently dropped/);
  });
});

describe('durable scope fields are additive and optional (text)', () => {
  it('RUN cursor documents ScopePlans, ScopeQueue and Authorization as optional', () => {
    for (const field of ['ScopePlans:', 'ScopeQueue:', 'Authorization:']) {
      expect(command).toContain(field);
    }
    expect(command).toMatch(/optional[^\n]*(additive|legacy)|(additive|legacy)[^\n]*optional/i);
  });

  it('states the fields never replace INDEX/RUN authority', () => {
    expect(command).toMatch(/never replace[^\n]*authority|no replacement authority/i);
  });

  it('compact resume carries the scope fields without re-deriving them', () => {
    expect(command).toMatch(/compact[^\n]*ScopePlans|ScopePlans[^\n]*compact/i);
  });
});

describe('late independent creates do not silently expand scope (text)', () => {
  it('records a LateCreate instead of folding an unauthorized create in', () => {
    expect(command).toMatch(/LateCreate:/);
    expect(command).toMatch(/does not expand scope|never silently expand/i);
  });

  it('repairs of assigned work still continue', () => {
    expect(command).toMatch(/repair of assigned work/i);
  });

  it('quiet-period reset no longer auto-starts a new cycle for out-of-scope creates', () => {
    expect(command).not.toMatch(/resets the\s+counter and starts a new cycle automatically/);
  });
});

describe('local review failures route to repair or replan, never false BLOCKED (text)', () => {
  it('BLOCKED is reserved for external blockers, not local failures', () => {
    expect(command).toMatch(/Local failures[^\n]*NEVER/);
  });

  it('a cap-exhausted task is not marked blocked as an external wall', () => {
    expect(command).not.toMatch(/leave it `blocked`, record why/);
    expect(command).toMatch(/NOT an external block/);
  });

  it('a stuck task is never marked approved by cap', () => {
    expect(command).toMatch(/never approved by cap|not marked approved/i);
  });
});

describe('valid blockers and bounded internal-failure escalation (text)', () => {
  it('a genuine requirement conflict needing owner decision is a valid blocker', () => {
    expect(command).toMatch(/genuine requirement conflict that only the owner can decide/);
    expect(command).toMatch(/genuine\s+requirement\s+conflict\s+that\s+needs\s+the\s+owner's\s+decision/);
  });

  it('internal failures get bounded fix, investigate, then progress escalation', () => {
    expect(command).toMatch(/Internal failures are never blockers/);
    expect(command).toMatch(/maxAttemptsPerFailure` \(2\) times/);
    expect(command).toMatch(/maxRecoveryStrategies`, 2/);
    expect(command).toMatch(/record progress/);
  });

  it('internal failures never produce infinite retries, endless replans or DONE', () => {
    expect(command).toMatch(/never an infinite retry, an endless\s+replan loop, or a DONE claim/);
  });

  it('independent tasks continue while a blocked branch waits', () => {
    expect(command).toMatch(/continue every independent task/);
  });

  it('quiet scans count only the frozen assigned scope', () => {
    expect(command).toMatch(/frozen assigned scope is empty/);
    expect(command).toMatch(/within that\s+frozen scope only/);
  });
});

describe('no contradictory terminal shortcuts remain (text)', () => {
  it('autonomy summary never bypasses unresolved plan review', () => {
    expect(command).not.toContain('apply them and proceed — log');
  });
  it('local FAIL never maps straight to blocked in later phases', () => {
    expect(command).not.toMatch(/status → blocked, reason "FAIL"|FAIL tasks → `blocked`|fix rounds → `blocked`/);
  });
  it('F4 requires the whole assigned scope and delivery gates before done', () => {
    const close = command.slice(command.indexOf('### F4 —'), command.indexOf('## Cleanup Verification'));
    expect(close).toContain('Only after');
    expect(close).toContain('frozen ScopeQueue');
    expect(close).toContain('release/consumer');
  });
});

describe('mirror parity (text)', () => {
  it('active command mirror matches the template command', () => {
    expect(fs.readFileSync(COMMAND_MIRROR, 'utf8')).toBe(command);
  });
});
