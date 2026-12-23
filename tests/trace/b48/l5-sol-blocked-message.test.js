// V5-01:411 — when the reviewer cannot be reached, the owner is told what really happened. A blocked slash command
// runs nothing that turn; the message must not claim that the task goes on, and the way it names must work.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as gate from '../../../template_project/.claude/hooks/sol-review-gate.mjs';
import * as sol from '../../../template_project/.claude/ukit/runtime/sol-review.mjs';

const SID = 'l5-blocked-1';
const saved = { ...process.env };
let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'l5-blocked-'));
  fs.mkdirSync(path.join(root, 'bin'));
  fs.mkdirSync(path.join(root, 'codexhome'));
  fs.writeFileSync(path.join(root, 'codexhome', 'config.toml'), '[models.unic-sol]\nx = 1\n');
  fs.writeFileSync(path.join(root, 'bin', 'codex'), `#!${process.execPath}
const a = process.argv.slice(2);
if (a.includes('--version')) { console.log('codex-cli 0.172.0'); process.exit(0); }
if (a.includes('--help')) { console.log('--output-schema --sandbox --model'); process.exit(0); }
if (a[0] === 'login') { console.log('Logged in'); process.exit(0); }
if (process.env.FAKE_DOWN) { console.error('error: request timed out'); process.exit(1); }
console.log('OK');
`, { mode: 0o755 });
  Object.assign(process.env, { PATH: `${path.join(root, 'bin')}${path.delimiter}${saved.PATH}`, CODEX_HOME: path.join(root, 'codexhome'), HOME: root });
});
afterEach(() => { process.env = { ...saved }; fs.rmSync(root, { recursive: true, force: true }); });

const run = (payload, env = {}) => gate.runHook({ projectRoot: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_CHAIN_RUNNER: '1', ...env }, payload: { session_id: SID, ...payload } });
const slash = (env) => run({ hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: 'add a cache' }, env);

describe('a blocked Sol review command', () => {
  it('V5-01:411 the owner is told that this turn stopped, and the named next message activates the review', async () => {
    process.env.FAKE_DOWN = '1';
    const r = await slash();
    const { decision, reason } = JSON.parse(r.stdout);
    expect([r.code, decision]).toEqual([2, 'block']);
    expect(reason).toContain('timed out');
    expect(reason).toContain('Lượt này đã dừng, chưa có việc nào chạy');
    expect(reason).not.toMatch(/task (vẫn )?chạy tiếp|chạy theo default/i);
    expect(r.stderr.trim()).toBe(reason);
    expect(sol.readSolState(root, SID)).toBeNull();
    delete process.env.FAKE_DOWN;
    const next = await run({ hook_event_name: 'UserPromptSubmit', prompt: reason.match(/ví dụ "([^"]+)"/)[1] });
    expect(next.stdout).toContain('sol-review ACTIVE');
    expect(sol.readSolState(root, SID).tasks.pending.goal).toBe('add a cache');
  });

  it('V5-01:411 a missing Codex CLI and another host get the same truthful ending', async () => {
    fs.rmSync(path.join(root, 'bin', 'codex'));
    process.env.PATH = path.dirname(process.execPath);
    const missing = JSON.parse((await slash()).stdout).reason;
    expect(missing).toContain('Codex CLI');
    expect(missing).not.toMatch(/trong lúc đó/i);
    expect(missing).toContain('chưa có việc nào chạy');
    const other = JSON.parse((await slash({ UKIT_HARNESS: 'omp' })).stdout).reason;
    expect(other).not.toMatch(/trong lúc đó|tự thử lại/i);
    expect(other).toContain('chưa có việc nào chạy');
  });
});
