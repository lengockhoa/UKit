import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// handoff-create must be able to revise an existing, unimplemented task whose Phase-2
// skeleton `## Executor Report` / `## Reviewer Verdict` has no model yet. The model gate
// still has to stop a skeleton being promoted into a report without a validated model.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'handoff-model-guard.sh');

const TASK = [
  '# TASK-001',
  '',
  'Status: needs_breakdown',
  '',
  '## Acceptance',
  '',
  '- old criterion',
  '',
  '## Executor Report',
  '',
  'Not started.',
  '',
  '## Reviewer Verdict',
  '',
  'REVIEWER_MODEL: -',
  '',
].join('\n');

let tmpDir;
let taskPath;

function run(toolInput, toolName = 'Edit') {
  const r = spawnSync('bash', [HOOK], {
    cwd: tmpDir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    input: JSON.stringify({ tool_name: toolName, tool_input: toolInput }),
    encoding: 'utf8',
    timeout: 15_000,
    killSignal: 'SIGKILL',
  });
  return { status: r.status, stderr: r.stderr ?? '' };
}

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-skel-'));
  fs.mkdirSync(path.join(tmpDir, 'docs/AI_HANDOFF/tasks'), { recursive: true });
  taskPath = path.join(tmpDir, 'docs/AI_HANDOFF/tasks/TASK-001.md');
  fs.writeFileSync(taskPath, TASK);
});
afterEach(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

describe('planning amendment of a skeleton task', () => {
  it('allows Edit outside the phase sections', () => {
    const r = run({ file_path: taskPath, old_string: '- old criterion', new_string: '- new criterion' });
    expect(r.status).toBe(0);
  });

  it('allows Edit that re-submits the unchanged skeleton heading', () => {
    const r = run({ file_path: taskPath, old_string: 'Not started.', new_string: 'Not started.' });
    expect(r.status).toBe(0);
  });

  it('allows a full Write that keeps the skeleton inert', () => {
    const r = run({ file_path: taskPath, content: TASK.replace('old criterion', 'newer criterion') }, 'Write');
    expect(r.status).toBe(0);
  });

  it('still notes writing real executor content without EXECUTOR_MODEL', () => {
    const r = run({ file_path: taskPath, old_string: 'Not started.', new_string: 'STATUS: DONE\nFILES: src/x.js' });
    expect(r.status).toBe(0); // v4: tier advisory, note still emitted
    expect(r.stderr).toMatch(/TASK-001: EXECUTOR_MODEL missing\/placeholder/);
  });

  it('still notes writing a reviewer verdict without REVIEWER_MODEL', () => {
    const r = run({ file_path: taskPath, old_string: 'REVIEWER_MODEL: -', new_string: 'VERDICT: APPROVED\nREVIEWER_MODEL: -' });
    expect(r.status).toBe(0); // v4: tier advisory, note still emitted
    expect(r.stderr).toMatch(/REVIEWER_MODEL missing\/placeholder/);
  });

  it('still notes a lite-tier executor model on a skeleton task', () => {
    const r = run({ file_path: taskPath, old_string: 'Not started.', new_string: 'EXECUTOR_MODEL: claude-haiku\nSTATUS: DONE' });
    expect(r.status).toBe(0); // v4: tier advisory, note still emitted
    expect(r.stderr).toMatch(/lite tier/);
  });
});
