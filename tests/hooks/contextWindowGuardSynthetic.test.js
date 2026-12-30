// Claude Code writes an assistant entry with model "<synthetic>" after an Esc interrupt or an
// API error. It is not a served model: no gateway-swap note, and capacity keeps the real model.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

const HOOK = path.resolve(process.cwd(), 'template_project', '.claude', 'hooks', 'context-window-guard.sh');
let sandbox;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ctx-synth-'));
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage'), { recursive: true });
});
afterEach(() => { fs.rmSync(sandbox, { recursive: true, force: true }); });

const assistant = (model, usage) => ({ type: 'assistant', message: { role: 'assistant', model, content: [{ type: 'text', text: 'ok' }], usage } });
const user = (content) => ({ type: 'user', message: { role: 'user', content } });

function run(entries) {
  const transcript = path.join(sandbox, 'transcript.jsonl');
  fs.writeFileSync(transcript, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`);
  return spawnSync('bash', [HOOK], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's1', transcript_path: transcript, prompt: 'continue' }),
    encoding: 'utf8',
    timeout: 20000,
  });
}

describe('context-window-guard.sh and <synthetic> entries', () => {
  it('an interrupt entry is no model swap and leaves no swap state', () => {
    const res = run([
      user('hi'),
      assistant('claude-opus-4-1-20250805', { input_tokens: 10, cache_read_input_tokens: 20_000, output_tokens: 10 }),
      user('[Request interrupted by user]'),
      assistant('<synthetic>', { input_tokens: 0, output_tokens: 0 }),
    ]);
    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/GATEWAY/);
    const state = path.join(sandbox, '.ukit', 'storage', 'cache', 'context-guard-state.json');
    const saved = fs.existsSync(state) ? JSON.parse(fs.readFileSync(state, 'utf8')) : {};
    expect(saved.lastSwapModel).toBeUndefined();
  });

  it('a real swap after an interrupt is still noted, naming the real models', () => {
    const res = run([
      assistant('gpt-5.6-terra', { input_tokens: 10, output_tokens: 10 }),
      assistant('<synthetic>', { input_tokens: 0, output_tokens: 0 }),
      assistant('glm-5.3', { input_tokens: 10, output_tokens: 10 }),
    ]);
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/"glm-5\.3" after "gpt-5\.6-terra"/);
  });
});
