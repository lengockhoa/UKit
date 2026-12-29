// How the compaction report reaches the owner: Claude Code (start hook after a compaction), omp (screen), and
// `ukit status --compact` on every host.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runStatus } from '../../src/cli/commands/status.js';
import { runSessionCompact } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';
import { session, writeSession } from '../helpers/compactSession.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUNNER = path.join(REPO, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const TITLE = 'UKit: phiên này bị nén ngữ cảnh liên tục.';
let root;
let heavy;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-compact-deliver-'));
  heavy = writeSession(path.join(root, 'heavy.jsonl'), session({ end: Date.now() - 1_000 }));
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

describe('Claude Code', () => {
  const start = (payload) => {
    const step = path.join(root, '.claude', 'hooks', 'project-important.mjs');
    fs.mkdirSync(path.dirname(step), { recursive: true });
    fs.writeFileSync(step, "export const runHook = () => ({ code: 0, stdout: 'OWNER RULES\\n', stderr: '' });\n");
    return spawnSync(process.execPath, [RUNNER, '--emit-verdict', '-', `${step}:8`], {
      cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_PROJECT_ROOT: root },
      input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', session_id: 's1', transcript_path: heavy, cwd: root, ...payload }),
    });
  };
  it('after a compaction the owner sees the report and the model keeps its context, once', () => {
    const first = start({});
    expect(first.status).toBe(0);
    const doc = JSON.parse(first.stdout);
    expect(doc.systemMessage).toContain(TITLE);
    expect(doc.hookSpecificOutput).toEqual({ hookEventName: 'SessionStart', additionalContext: 'OWNER RULES' });
    const second = start({});
    expect([second.status, second.stdout]).toEqual([0, 'OWNER RULES\n']);
  });
  it.each([
    ['a new session', { source: 'startup' }],
    ['a helper agent', { agent_id: 'a1' }],
    ['a session file that is gone', { transcript_path: '/nowhere/x.jsonl' }],
  ])('%s: the output is what it was before', (_name, payload) => {
    const r = start(payload);
    expect([r.status, r.stdout]).toEqual([0, 'OWNER RULES\n']);
  });
});

describe('omp', () => {
  const compact = async (context) => {
    const sent = [];
    const pi = { exec: async () => ({ code: 0, stdout: JSON.stringify({ results: [] }), stderr: '' }), sendMessage: (m) => sent.push(m), logger: {} };
    await runSessionCompact(pi, { type: 'session_compact' }, {
      projectRoot: root, context: { cwd: root, sessionManager: { getSessionId: () => 'o1', getSessionFile: () => heavy }, ...context },
    });
    return JSON.stringify(sent);
  };
  it('the report goes to the screen and not into the model\'s context', async () => {
    const notify = vi.fn();
    expect(await compact({ ui: { notify } })).not.toContain(TITLE);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0]).toContain(TITLE);
    expect(notify.mock.calls[0][1]).toBe('warning');
  });
  it('without a screen nothing is said and the turn is not used up', async () => {
    await compact({});
    expect(fs.existsSync(path.join(root, '.ukit', 'storage', 'cache', 'compact-report.json'))).toBe(false);
  });
});

describe('ukit status --compact', () => {
  const run = async (...argv) => {
    const lines = [];
    vi.spyOn(console, 'log').mockImplementation((l) => lines.push(String(l)));
    await runStatus({ projectRoot: root, argv: ['--compact', ...argv] });
    return lines.join('\n');
  };
  it('prints the full report of a given session in the chosen language', async () => {
    expect(await run('--session', heavy)).toContain(TITLE);
    const en = await run('--session', heavy, '--en');
    expect(en).toContain('UKit: this session keeps compacting its context.');
    expect(en).toContain('- Tools that returned the most: Bash');
    expect(en).toContain('(heavy.jsonl)');
  });
  it('names a missing value and an unknown option', async () => {
    await expect(run('--session')).rejects.toThrow(/--session needs/);
    await expect(run('--session', '--en')).rejects.toThrow(/--session needs/);
    await expect(run('--bogus')).rejects.toThrow(/Unknown option/);
  });
  it('says so when there is no session to measure', async () => {
    expect(await run('--session', path.join(root, 'none.jsonl'), '--en')).toContain('No session of this project was found');
  });
});
