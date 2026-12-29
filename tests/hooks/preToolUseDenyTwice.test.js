// A PreToolUse refusal is exit 2 and also a JSON deny, so it holds when the shipped command loses the exit status.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const RUNNER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'template_project', '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');

let root;
let gate;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-deny-twice-'));
  gate = path.join(root, '.claude', 'hooks', 'gate.sh');
  fs.mkdirSync(path.dirname(gate), { recursive: true });
  fs.writeFileSync(gate, "#!/bin/bash\necho 'BLOCKED: .env is protected' >&2\nexit 2\n", { mode: 0o755 });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const input = (event) => JSON.stringify({ hook_event_name: event, session_id: 's', tool_name: 'Edit', cwd: root });
const direct = (event) => spawnSync(process.execPath, [RUNNER, '--emit-verdict', '-', `${gate}:8`], {
  input: input(event), encoding: 'utf8', timeout: 30_000, env: { ...process.env, CLAUDE_PROJECT_DIR: root },
});

describe('PreToolUse refusal', () => {
  it('is exit 2 with the reason, and a JSON deny with the same reason', () => {
    const run = direct('PreToolUse');
    expect(run.status).toBe(2);
    expect(run.stderr).toContain('BLOCKED: .env is protected');
    expect(JSON.parse(run.stdout).hookSpecificOutput).toEqual({
      hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: run.stderr.trim(),
    });
  });

  it('keeps the reason and message a step gave only in its JSON, after an earlier step printed text', () => {
    const note = path.join(path.dirname(gate), 'note.sh');
    fs.writeFileSync(note, "#!/bin/bash\necho 'checked the path'\n", { mode: 0o755 });
    fs.writeFileSync(gate, `#!/bin/bash\necho '{"systemMessage":"for the user","hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"the key file is protected"}}'\nexit 2\n`);
    const run = spawnSync(process.execPath, [RUNNER, '--emit-verdict', '-', `${note}:8`, `${gate}:8`], {
      input: input('PreToolUse'), encoding: 'utf8', timeout: 30_000, env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    expect(run.status, run.stderr).toBe(2);
    expect(JSON.parse(run.stdout)).toEqual({
      systemMessage: 'for the user',
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: 'the key file is protected' },
    });
  });

  it('leaves other events as they were', () => {
    const run = direct('UserPromptSubmit');
    expect(run.status).toBe(2);
    expect(run.stdout).toBe('');
  });

  it.skipIf(process.platform === 'win32')('still denies when an inherited LastExitCode turns the status into 0', () => {
    const run = spawnSync('sh', ['-c', `"$UKIT_NODE" "$UKIT_RUNNER" --emit-verdict - "$UKIT_GATE:8"; exit $LastExitCode`], {
      input: input('PreToolUse'), encoding: 'utf8', timeout: 30_000,
      env: { ...process.env, LastExitCode: '0', UKIT_NODE: process.execPath, UKIT_RUNNER: RUNNER, UKIT_GATE: gate, CLAUDE_PROJECT_DIR: root },
    });
    expect(run.status).toBe(0);
    expect(JSON.parse(run.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
  });
});
