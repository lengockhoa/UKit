import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Continuity fixes for /ukit:handoff-fullstack (command + SessionStart resume hook).
// Text assertions pin the procedure wording; the hook assertions run the real template
// hook in a disposable project. Neither proves host enforcement — they prove the text
// and the hook's emitted resume instruction say what the procedure requires.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COMMAND = path.join(ROOT, 'template_project', '.claude', 'commands', 'ukit', 'handoff-fullstack.md');
const COMMAND_MIRROR = path.join(ROOT, '.claude', 'commands', 'ukit', 'handoff-fullstack.md');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'handoff-resume.sh');

const command = fs.readFileSync(COMMAND, 'utf8');
const hookSource = fs.readFileSync(HOOK, 'utf8');

let sandbox;

async function writeRun(lines) {
  const { bindHandoffRun } = await import('../../template_project/.claude/ukit/runtime/handoff-provenance.mjs');
  const runId = `handoff-${'a'.repeat(64)}`;
  await bindHandoffRun({ projectRoot: sandbox, runId, sessionId: 'owned', taskInstanceId: 'task-owned', routeGeneration: 'task-owned' });
  const routeDir = path.join(sandbox, '.ukit/storage/cache/route-state');
  fs.mkdirSync(routeDir, { recursive: true });
  fs.writeFileSync(path.join(routeDir, 'owned.json'), JSON.stringify({ sessionId: 'owned', taskInstanceId: 'task-owned', routeGeneration: 'task-owned', handoffRunId: runId }));
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/runtime'), path.join(sandbox, '.claude/ukit/runtime'), { recursive: true });
  lines = [`RunId: ${runId}`, ...lines];
  const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'RUN.md'), `${lines.join('\n')}\n`, 'utf8');
}

function runHook(source) {
  const hookDir = path.join(sandbox, '.claude', 'hooks');
  fs.mkdirSync(hookDir, { recursive: true });
  const hookPath = path.join(hookDir, 'handoff-resume.sh');
  fs.copyFileSync(HOOK, hookPath);
  const result = spawnSync('bash', [hookPath], {
    input: JSON.stringify({ source, cwd: sandbox, session_id: 'owned' }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    encoding: 'utf8',
    timeout: 20_000,
  });
  return { status: result.status, stdout: result.stdout || '' };
}

const RUN_LINES = [
  'Command: handoff-fullstack',
  'Goal: ship the continuity fixes',
  'Base: main',
  'Phase: I3',
  'Cursor: wave 1 done — TASK-001',
  'Next: wave 2',
  'ExitPredicate: all(index:all-done)',
];

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-fullstack-continuity-'));
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('resume hook routes pending_review to review, not implementation (text)', () => {
  it('template hook no longer says pending_review is skipped as if finished', () => {
    expect(hookSource).not.toMatch(/Skip tasks already[^\n]*pending_review/);
    expect(hookSource).not.toMatch(/`done` or `pending_review`; pick up/);
  });

  it('template hook names pending_review as a review-routed state', () => {
    expect(hookSource).toMatch(/pending_review[^\n]*review/i);
  });
});

describe('resume hook output (behaviour, real template hook)', () => {
  it('compact resume does not tell the agent to skip pending_review', async () => {
    await writeRun(RUN_LINES);
    const { status, stdout } = runHook('compact');
    expect(status).toBe(0);
    expect(stdout).toContain('UKIT HANDOFF RESUME');
    expect(stdout).not.toMatch(/Skip tasks already[^\n]*pending_review/);
    expect(stdout).toMatch(/pending_review[^\n]*review/i);
  });

  it('compact resume carries the current task and retry fingerprint without a full reread', async () => {
    await writeRun([
      ...RUN_LINES,
      'Acceptance: resume lines route pending_review to review',
      'CurrentTask: TASK-007',
      'RetryFingerprint: fp-abc123',
      'RetryCount: 1',
    ]);
    const { stdout } = runHook('compact');
    expect(stdout).toContain('Acceptance:');
    expect(stdout).toContain('TASK-007');
    expect(stdout).toContain('fp-abc123');
    expect(stdout).toMatch(/RetryCount:\s*1/);
    expect(stdout).toMatch(/only the (active phase|section for the active phase)/i);
  });

  it('startup stays notice-only and still does not order a resume', async () => {
    await writeRun(RUN_LINES);
    const { stdout } = runHook('startup');
    expect(stdout).toContain('belongs to an earlier session');
    expect(stdout).not.toContain('UKIT HANDOFF RESUME');
  });
});

describe('command: resume section routes pending_review to review (text)', () => {
  it('no longer lists pending_review among skipped tasks', () => {
    expect(command).not.toMatch(/Tasks already `done` or `pending_review` are skipped/);
  });

  it('states pending_review goes to the R-phase review', () => {
    expect(command).toMatch(/pending_review[^\n]*\bR2\b/);
  });
});

describe('command: I1 no-ready-tasks branches instead of stranding the run (text)', () => {
  it('no longer reports and stops on empty ready set', () => {
    expect(command).not.toContain('If no ready tasks → report and stop.');
  });

  it('branches every nonterminal state and continues independent authorized work', () => {
    for (const state of ['pending_review', 'changes_requested', 'in_progress', 'blocked']) {
      expect(command).toContain(state);
    }
    expect(command).toMatch(/independent[^\n]*(work|task)/i);
  });
});

describe('command: R1 empty diff distinguishes review kinds (text)', () => {
  it('no longer forces source edits on any empty diff', () => {
    expect(command).not.toContain('If that diff is empty → implement was not completed. Do not stop: re-enter Phase 3 from the run cursor with the remaining `ready` tasks.');
  });

  it('distinguishes product, integration-evidence, and status-only review', () => {
    expect(command).toMatch(/product review/i);
    expect(command).toMatch(/integration-evidence review/i);
    expect(command).toMatch(/status-only recording/i);
  });

  it('forbids fake edits/tests and lowering acceptance for evidence-only review', () => {
    expect(command).toMatch(/fake (edits|tests)/i);
    expect(command).toMatch(/lower[^\n]*acceptance/i);
  });
});

describe('command: run cursor shape (text)', () => {
  it('does not hardcode a fixed line count for RUN.md', () => {
    expect(command).not.toMatch(/whole file, 7 lines/);
    expect(command).not.toMatch(/\b7 lines\b/);
  });

  it('cursor template carries compact-resume fields', () => {
    for (const field of ['Acceptance:', 'CurrentTask:', 'RetryFingerprint:', 'RetryCount:']) {
      expect(command).toContain(field);
    }
  });

  it('documents bounded reads of the active phase on compact resume', () => {
    expect(command).toMatch(/bounded/i);
    expect(command).toMatch(/active phase/i);
    expect(command).not.toMatch(/879/);
  });
});

describe('command: retry bookkeeping is bounded (text)', () => {
  it('binds retries to fingerprint+count and a changed strategy', () => {
    expect(command).toMatch(/RetryFingerprint/);
    expect(command).toMatch(/maxAttemptsPerFailure|two identical/i);
    expect(command).toMatch(/strategy/i);
  });
});

const REVIEW = path.join(ROOT, 'template_project', '.claude', 'commands', 'ukit', 'handoff-review.md');
const review = fs.readFileSync(REVIEW, 'utf8');

describe('standalone handoff-review empty-diff guard (text)', () => {
  it('empty diff no longer means implement was incomplete', () => {
    expect(review).not.toContain('If that diff is empty → handoff-implement was not completed.');
  });

  it('empty-diff guidance distinguishes a review kind and forbids fabricated edits', () => {
    expect(review).toMatch(/empty diff/i);
    expect(review).toMatch(/evidence|read-only/i);
    expect(review).toMatch(/fake (edits|tests)|never fabricate|never write fake/i);
  });
});

describe('mirror parity', () => {
  it('active command mirror matches the template command', () => {
    expect(fs.readFileSync(COMMAND_MIRROR, 'utf8')).toBe(command);
  });
});
