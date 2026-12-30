// The context-window guard debounces its tier directive in one state file per project. The
// debounce must be per session: session B's first red-tier prompt gets the full directive even
// when session A was alerted a moment ago; repeat prompts in the SAME session still collapse to
// the short reminder.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const HOOK = path.resolve(process.cwd(), 'template_project', '.claude', 'hooks', 'context-window-guard.sh');
let sandbox;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ctx-sess-'));
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage'), { recursive: true });
});
afterEach(() => { fs.rmSync(sandbox, { recursive: true, force: true }); });

// ~215k estimated tokens: red tier (>= 210k mandatory, < 240k stop) on default config.
function transcriptFor(name) {
  const file = path.join(sandbox, `${name}.jsonl`);
  fs.writeFileSync(file, `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'x'.repeat(860_000) } })}\n`);
  return file;
}

function prompt(sessionId, transcript) {
  const input = { hook_event_name: 'UserPromptSubmit', transcript_path: transcript, prompt: 'continue' };
  if (sessionId) input.session_id = sessionId;
  return spawnSync('bash', [HOOK], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: 20000,
  });
}

const REMINDER = /Directive already issued this phase/;

describe('context-window-guard.sh tier debounce is per session', () => {
  it('a second session gets the full red-tier directive after the first was alerted', () => {
    const a = prompt('sess-a', transcriptFor('a'));
    expect(a.stdout).toMatch(/UKIT CONTEXT ALERT/);
    expect(a.stdout).toMatch(/ACTION THIS TURN/);
    const b = prompt('sess-b', transcriptFor('b'));
    expect(b.stdout).toMatch(/UKIT CONTEXT ALERT/);
    expect(b.stdout).toMatch(/ACTION THIS TURN/);
    expect(b.stdout).not.toMatch(REMINDER);
  });

  it('the same session still collapses to the reminder on the next prompt', () => {
    const t = transcriptFor('a');
    expect(prompt('sess-a', t).stdout).not.toMatch(REMINDER);
    expect(prompt('sess-a', t).stdout).toMatch(REMINDER);
  });

  it('payloads without a session id keep the project-level debounce', () => {
    const t = transcriptFor('a');
    expect(prompt('', t).stdout).not.toMatch(REMINDER);
    expect(prompt('', t).stdout).toMatch(REMINDER);
  });

  it('keeps at most 20 sessions in the state file', () => {
    const t = transcriptFor('a');
    for (let i = 0; i < 22; i += 1) prompt(`s${i}`, t);
    const state = JSON.parse(fs.readFileSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'context-guard-state.json'), 'utf8'));
    expect(Object.keys(state.sessions)).toHaveLength(20);
    expect(state.sessions.s0).toBeUndefined();
    expect(state.sessions.s21).toBeDefined();
  });
});
