import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../../template_project');
const RUNNER = path.join(ROOT, '.claude/ukit/runtime/hook-chain-runner.mjs');
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-big-'));

// A payload over the 2 MiB staging bound is refused by the runner; the refusal must be in the shape the event reads.
const run = (event, hooks) => {
  const input = JSON.stringify({ hook_event_name: event, session_id: 's1', cwd: ROOT, prompt: 'x'.repeat(3 * 1024 * 1024) });
  const r = spawnSync('node', [RUNNER, '--emit-verdict', '-', ...hooks.map((h) => path.join(ROOT, '.claude/hooks', h))], {
    input, encoding: 'utf8', maxBuffer: 1 << 26,
    env: { ...process.env, HOME: home, UKIT_CODEX_PLUGIN: 'off', CLAUDE_PROJECT_DIR: ROOT },
  });
  return JSON.parse(r.stdout);
};

describe('hook-chain-runner: oversized payload refusal shape', () => {
  it('refuses a UserPromptSubmit prompt with a top-level block decision', () => {
    const out = run('UserPromptSubmit', ['sensitive-data-guard.mjs:8', 'skill-router.sh:20']);
    expect(out.decision).toBe('block');
    expect(out.reason).toMatch(/could not fully read/);
    expect(out.hookSpecificOutput).toBeUndefined();
  });
  it('keeps the PreToolUse deny shape for a tool call', () => {
    const out = run('PreToolUse', ['block-dangerous.mjs:8', 'sensitive-data-guard.mjs:8']);
    expect(out.hookSpecificOutput.permissionDecision).toBe('deny');
    expect(out.decision).toBeUndefined();
  });
});
