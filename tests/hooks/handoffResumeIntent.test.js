import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// SessionStart resume hook × durable handoff intent.
//
// `/ukit:handoff-create` is planning-only: after compaction (or a resume), a
// session whose latest request is planning must NOT be ordered to implement a
// stale `docs/AI_HANDOFF/RUN.md`, even if it ran `/ukit:handoff-fullstack`
// earlier. A session actively driving (or explicitly resuming) a fullstack run
// must still be resumed — and an undetermined intent (no transcript path,
// unreadable transcript) keeps the existing conservative resume, so a real run
// is never stranded by a lost read.

const PROJECT_ROOT = path.resolve(process.cwd());
const TEMPLATE_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'handoff-resume.sh');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');

let sandbox;
let hookPath;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-resume-intent-'));
  fs.mkdirSync(path.join(sandbox, '.claude', 'hooks'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.claude', 'ukit', 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, 'docs', 'AI_HANDOFF'), { recursive: true });
  hookPath = path.join(sandbox, '.claude', 'hooks', 'handoff-resume.sh');
  fs.copyFileSync(TEMPLATE_HOOK, hookPath);
  // The hook imports the shared classifier and (for the ordinary lane) the ledger.
  for (const name of ['handoff-intent.mjs', 'execution-ledger.mjs', 'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs', 'async-lock.mjs']) {
    fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), path.join(sandbox, '.claude', 'ukit', 'runtime', name));
  }
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

function writeLiveRun(phase = 'I3') {
  fs.writeFileSync(
    path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'),
    `Command: handoff-fullstack\nGoal: ship it\nBase: main\nPhase: ${phase}\nCursor: wave 1 done\nNext: wave 2 batch 1\n`,
    'utf8',
  );
}

function writeTranscript(lines) {
  const file = path.join(sandbox, 'transcript.jsonl');
  fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`, 'utf8');
  return file;
}

function runHook(payload, { timeoutMs = 20_000 } = {}) {
  const result = spawnSync('bash', [hookPath], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: timeoutMs,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

const createTurn = { type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-create</command-name>' } };
const fullstackTurn = { type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-fullstack</command-name>' } };
const resumeInjection = {
  type: 'attachment',
  attachment: { type: 'hook_success', hookEvent: 'SessionStart', content: 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk.' },
};
// Native omp shapes — no `<command-name>` tag: the command body is the user turn,
// and the resume injection is a host-injected `custom_message`.
const ompUser = (text) => ({ type: 'message', message: { role: 'user', content: [{ type: 'text', text }] } });
const ompFullstackTurn = ompUser('# /ukit:handoff-fullstack — Full Pipeline: Plan → Implement → Review\n\n**Role: ORCHESTRATOR**');
const ompCreateTurn = ompUser('# /ukit:handoff-create — Phase 1 + 2: Plan\n\n**Role: PLANNER**');
const ompResumeInjection = {
  type: 'custom_message',
  customType: 'ukit-hook-context',
  content: 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk.',
};

describe('handoff-resume × handoff intent (create only plans)', () => {
  it('regression: create AFTER fullstack — compaction must NOT force the run', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([fullstackTurn, createTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toMatch(/planning/i);
  });

  it('create-only session after compaction emits the planning note, not a resume order', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([createTurn]);

    const res = runHook({ source: 'resume', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
  });

  it('an actively driving fullstack session is still resumed', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([fullstackTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toContain('wave 2 batch 1');
  });

  it('a session that received the resume injection is still resumed', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([resumeInjection]);

    const res = runHook({ source: 'resume', session_id: 's1', transcript_path: transcriptPath });

    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
  });

  it('create then fullstack again reacquires ownership and resumes', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([createTurn, fullstackTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
  });

  it('undetermined intent (no transcript path) keeps the conservative resume', () => {
    writeLiveRun();

    const res = runHook({ source: 'compact', session_id: 's1' });

    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
  });

  it('startup still only notes the run and never orders a resume', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([fullstackTurn]);

    const res = runHook({ source: 'startup', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toMatch(/unfinished handoff-fullstack run/);
  });

  it('keeps the template and installed hook mirrors identical', () => {
    const live = path.join(PROJECT_ROOT, '.claude', 'hooks', 'handoff-resume.sh');
    if (!fs.existsSync(live)) return; // absent on fresh clones/worktrees
    expect(fs.readFileSync(live, 'utf8')).toBe(fs.readFileSync(TEMPLATE_HOOK, 'utf8'));
  });

  // Native omp: the hook must classify the SAME shapes the Stop gate does, or an
  // omp session mid-run is resumed/not-resumed inconsistently with its own gate.
  it('native omp: an active fullstack session is resumed after compaction', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([ompFullstackTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toContain('wave 2 batch 1');
  });

  it('native omp: create after fullstack does NOT force the run', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([ompFullstackTurn, ompCreateTurn]);

    const res = runHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toMatch(/planning/i);
  });

  it('native omp: the host hook-context injection still resumes', () => {
    writeLiveRun();
    const transcriptPath = writeTranscript([ompResumeInjection]);

    const res = runHook({ source: 'resume', session_id: 's1', transcript_path: transcriptPath });

    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
  });
});
