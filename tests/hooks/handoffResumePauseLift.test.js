import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Explicit /ukit:handoff-fullstack lifts a liveness pause (Paused: yes -> Paused: no).
// Startup/clear and non-explicit prompts never lift it; a Phase: done run is never revived.

const PROJECT_ROOT = path.resolve(process.cwd());
const TEMPLATE_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'handoff-resume.sh');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');

let sandbox;
let hookPath;
let runPath;
let transcriptPath;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pause-lift-'));
  fs.mkdirSync(path.join(sandbox, '.claude', 'hooks'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.claude', 'ukit', 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, 'docs', 'AI_HANDOFF'), { recursive: true });
  hookPath = path.join(sandbox, '.claude', 'hooks', 'handoff-resume.sh');
  fs.copyFileSync(TEMPLATE_HOOK, hookPath);
  for (const name of ['handoff-intent.mjs', 'execution-ledger.mjs', 'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs', 'async-lock.mjs']) {
    fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), path.join(sandbox, '.claude', 'ukit', 'runtime', name));
  }
  runPath = path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md');
  transcriptPath = path.join(sandbox, 'transcript.jsonl');
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

// A stall-cap-released run: the release wrote `Paused: yes` and left Phase untouched.
function pausedRunText({ phase = 'cycle-01 implement', paused = 'yes' } = {}) {
  return [
    'Command: handoff-fullstack',
    'Goal: ship the pause-lift fix',
    'Base: main',
    `Phase: ${phase}`,
    'Cycle: 01',
    'Cursor: task-002 implement',
    'Next: finish task-002 then verify',
    'CurrentTask: task-002',
    'ScopeQueue: task-002, task-003',
    'TaskScope: task-002 = queue:task-002',
    'TaskScope: task-003 = queue:task-003',
    `Paused: ${paused}`,
    '',
  ].join('\n');
}

function writeRun(text) {
  fs.writeFileSync(runPath, text, 'utf8');
}

function writeTranscript(userText) {
  const entry = { type: 'user', message: { role: 'user', content: [{ type: 'text', text: userText }] } };
  fs.writeFileSync(transcriptPath, `${JSON.stringify(entry)}\n`, 'utf8');
}

function runHook(source) {
  const result = spawnSync('bash', [hookPath], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    input: JSON.stringify({ source, session_id: 'session-pause', cwd: sandbox, transcript_path: transcriptPath }),
    encoding: 'utf8',
    timeout: 20_000,
  });
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

describe('handoff-resume.sh pause lift on explicit /ukit:handoff-fullstack', () => {
  it('lifts Paused: yes on an explicit invoke, keeps Phase and scope, and resumes', () => {
    writeRun(pausedRunText());
    writeTranscript('<command-name>/ukit:handoff-fullstack</command-name> continue the goal');

    const out = runHook('compact');

    expect(out.status).toBe(0);
    const after = fs.readFileSync(runPath, 'utf8');
    expect(after).toMatch(/^Paused: no$/m);
    expect(after).not.toMatch(/^Paused: yes$/m);
    expect(after).toMatch(/^Phase: cycle-01 implement$/m);
    expect(after).toMatch(/^ScopeQueue: task-002, task-003$/m);
    expect(after).toMatch(/^TaskScope: task-002 = queue:task-002$/m);
    expect(after).toMatch(/^Cycle: 01$/m);
    expect(out.stdout).toMatch(/UKIT HANDOFF RESUME/);
    expect(out.stdout).toMatch(/ScopeQueue: task-002, task-003/);
  });

  it('keeps a paused run paused for a non-explicit prompt', () => {
    writeRun(pausedRunText());
    writeTranscript('please keep going with the work');

    const out = runHook('compact');

    expect(out.stdout).toMatch(/PAUSED/);
    expect(out.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(fs.readFileSync(runPath, 'utf8')).toBe(pausedRunText());
  });

  it('never auto-lifts on a startup or clear session, even with an explicit invoke in the transcript', () => {
    writeRun(pausedRunText());
    writeTranscript('<command-name>/ukit:handoff-fullstack</command-name> continue the goal');

    expect(runHook('startup').stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(fs.readFileSync(runPath, 'utf8')).toBe(pausedRunText());
    expect(runHook('clear').stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(fs.readFileSync(runPath, 'utf8')).toBe(pausedRunText());
  });

  it('does not lift a pause from an earlier resume banner with no explicit command after it', () => {
    writeRun(pausedRunText());
    fs.writeFileSync(
      transcriptPath,
      [
        JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '<command-name>/ukit:handoff-fullstack</command-name> go' }] } }),
        JSON.stringify({ type: 'attachment', attachment: { hookEvent: 'SessionStart', content: 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run' } }),
        '',
      ].join('\n'),
      'utf8',
    );

    const out = runHook('compact');

    expect(out.stdout).toMatch(/PAUSED/);
    expect(out.stdout).not.toMatch(/UKIT HANDOFF RESUME —/);
    expect(fs.readFileSync(runPath, 'utf8')).toBe(pausedRunText());
  });

  it('does not revive a completed run, even if explicitly invoked', () => {
    writeRun(pausedRunText({ phase: 'done' }));
    writeTranscript('<command-name>/ukit:handoff-fullstack</command-name> continue the goal');

    const out = runHook('compact');

    expect(out.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(fs.readFileSync(runPath, 'utf8')).toBe(pausedRunText({ phase: 'done' }));
  });
});
