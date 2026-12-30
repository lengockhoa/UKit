import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

// omp session files hold `{type:'message', message:{role, usage:{input,cacheRead,cacheWrite,output}}}` and a
// `{type:'compaction'}` entry, not Claude Code's top-level user/assistant/system entries. The guard used to
// measure 0 tokens on omp and never warned. Category: integration (spawns the hook); 4 cases; one sandbox each.
const HOOK = path.join(path.resolve(process.cwd()), 'template_project', '.claude', 'hooks', 'context-window-guard.sh');

let sandbox;
beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ctx-guard-omp-'));
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage'), { recursive: true });
});
afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

const ts = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
const ompUser = (text, timestamp = ts()) => ({ type: 'message', timestamp, message: { role: 'user', content: [{ type: 'text', text }] } });
const ompAssistant = (total, timestamp = ts()) => ({
  type: 'message',
  timestamp,
  message: { role: 'assistant', model: 'claude-sonnet-4-5', usage: { input: 5, cacheRead: total - 105, cacheWrite: 0, output: 100 }, content: [{ type: 'text', text: 'ok' }] },
});

function run(entries) {
  const file = path.join(sandbox, 'omp-session.jsonl');
  fs.writeFileSync(file, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`);
  const res = spawnSync('bash', [HOOK], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox, HOME: sandbox, TMPDIR: sandbox, UKIT_CODEX_PLUGIN: 'off' },
    input: JSON.stringify({ transcript_path: file, session_id: 's1', ukit_harness: 'omp' }),
    encoding: 'utf8',
    timeout: 20000,
  });
  return { status: res.status, stdout: res.stdout ?? '' };
}

describe('context-window-guard.sh on an omp session file', () => {
  it('stays silent for a small omp session', () => {
    const res = run([ompUser('hi'), ompAssistant(20_000)]);
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
  });

  it('warns in the mandatory zone from the omp usage record (195k)', () => {
    const res = run([ompUser('hi'), ompAssistant(195_000)]);
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('UKIT CONTEXT WARNING');
    expect(res.stdout).toContain('~195,000 tokens');
  });

  it('reports the stop tier at 245k', () => {
    const res = run([ompUser('hi'), ompAssistant(245_000)]);
    expect(res.stdout).toContain('UKIT CONTEXT STOP');
  });

  it('counts only what follows the last omp compaction entry', () => {
    const res = run([ompUser('hi'), ompAssistant(245_000, ts(-60_000)), { type: 'compaction', timestamp: ts(-30_000), tokensBefore: 245_000 }, ompUser('next')]);
    expect(res.stdout).not.toContain('UKIT CONTEXT');
  });
});
