import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runShellWatch, redact, parseEtimeMinutes } from '../../template_project/.claude/ukit/runtime/shell-watch.mjs';
import { runHook } from '../../template_project/.claude/hooks/shell-watch.mjs';

const UID = 501;
const row = (pid, ppid, etime, command, uid = UID) => `${pid} ${ppid} ${uid} ${etime} ${command}`;
let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-watch-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const run = (rows, extra = {}) => runShellWatch({
  projectRoot: root, config: {}, readPs: async () => rows.flatMap((r) => (r.includes('pgrep -f') ? [r, row(100000 + Number(r.split(' ')[0]), r.split(' ')[0], '00:03', 'sleep 5')] : [r])).join('\n'), uid: UID, selfPid: 999999,
  readCwds: async (pids) => new Map(pids.map((p) => [p, root])), taskDirs: [], useCache: false, killer: () => {}, platform: 'linux', ...extra,
});
const LOOP = 'zsh -c source /Users/x/.claude/shell-snapshots/snapshot-zsh-1.sh && eval \'until ! pgrep -f "vitest run"; do sleep 5; done\'';

describe('shell-watch', () => {
  it('flags a self-matching pgrep -f loop with an ACTION directive (<=5 lines)', async () => {
    const kills = [];
    const out = await run([row(1234, 1, '03:12:00', LOOP)], { killer: (p) => kills.push(p), config: { shellWatch: { autoKillSelfMatchingLoops: false } } });
    expect(out).toContain('[ukit-shell-watch] ACTION before the new prompt');
    expect(out).toContain('pid 1234 (3h12m)');
    expect(out).toContain('TaskStop');
    expect(out).toContain('kill -0');
    expect(out.split('\n').length).toBeLessThanOrEqual(5);
    expect(kills).toEqual([]);
  });

  it('auto-kills old self-matching loops with the injected killer, logs it and says so', async () => {
    const kills = [];
    const out = await run([row(1234, 1, '03:12:00', LOOP)], { killer: (p) => kills.push(p) });
    expect(kills).toEqual([1234]);
    expect(out).toContain('auto-killed 1');
    expect(out).toContain('1234');
    const log = fs.readFileSync(path.join(root, '.ukit/storage/logs/shell-watch.log'), 'utf8');
    expect(JSON.parse(log.trim()).pid).toBe(1234);
  });

  it('does not auto-kill young loops, other users loops or non-loop suspects', async () => {
    const kills = [];
    const out = await run([
      row(10, 1, '00:30', LOOP),
      row(11, 1, '05:00:00', LOOP, 0),
      row(12, 1, '05:00:00', 'zsh -c while true; do sleep 60; done'),
    ], { killer: (p) => kills.push(p) });
    expect(kills).toEqual([]);
    expect(out).toContain('pid 10 ');
    expect(out).not.toContain('pid 11 ');
  });

  it('ignores interactive login shells and young agent shells', async () => {
    const out = await run([
      row(20, 1, '9-00:00:00', '-zsh -l'),
      row(21, 1, '9-00:00:00', 'login -f user'),
      row(22, 5, '02:00', 'zsh -c source /h/.claude/shell-snapshots/snapshot-zsh-2.sh && eval \'sleep 100\''),
    ]);
    expect(out).toBe('');
  });

  it('flags an old agent shell loop and an old orphan vitest, directive-only', async () => {
    const kills = [];
    const out = await run([
      row(30, 7, '01:00:00', 'zsh -c source /h/.claude/shell-snapshots/snapshot-zsh-3.sh && eval \'tail -f /tmp/x.log\''),
      row(31, 1, '02:00:00', 'node /p/node_modules/.bin/vitest run'),
    ], { killer: (p) => kills.push(p) });
    expect(out).toContain('2 hung shell(s)/stalled task(s)');
    expect(kills).toEqual([]);
  });

  it('redacts secrets and truncates command text', async () => {
    expect(redact('curl -H "Authorization: Bearer abc123def" --token=hunter2 sk-abcdefghijklmnop')).not.toMatch(/abc123def|hunter2|sk-abcdef/);
    const out = await run([row(40, 1, '04:00:00', `zsh -c until ! pgrep -f x; do sleep 1; done # API_KEY=supersecretvalue ${'a b '.repeat(60)}`)], { config: { shellWatch: { autoKillSelfMatchingLoops: false } } });
    expect(out).not.toContain('supersecretvalue');
    expect(out.length).toBeLessThan(700);
  });

  it('detects stalled Claude Code background tasks (stale mtime, unfinished transcript)', async () => {
    const dir = path.join(root, 'tasks');
    fs.mkdirSync(dir);
    const mk = (name, lastLine) => {
      const t = path.join(root, `${name}.jsonl`);
      fs.writeFileSync(t, `${JSON.stringify(lastLine)}\n`);
      const old = new Date(Date.now() - 3 * 3600_000);
      fs.utimesSync(t, old, old);
      fs.symlinkSync(t, path.join(dir, `${name}.output`));
    };
    mk('hung', { type: 'assistant', message: { stop_reason: 'tool_use' } });
    mk('done', { type: 'assistant', message: { stop_reason: 'end_turn' } });
    mk('interrupted', { type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] } });
    mk('waiting', { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'x' }] } });
    const out = await run([], { taskDirs: [dir] });
    expect(out).toContain('task hung');
    expect(out).toContain('task waiting');
    expect(out).not.toContain('task done');
    expect(out).not.toContain('task interrupted');
    expect(out).toContain('TaskStop');
  });

  it('caches for ~60s', async () => {
    let calls = 0;
    const readPs = async () => { calls += 1; return row(50, 1, '03:00:00', LOOP); };
    const base = { projectRoot: root, config: { shellWatch: { autoKillSelfMatchingLoops: false } }, readPs, readCwds: async () => new Map([[50, root]]), uid: UID, selfPid: 999999, taskDirs: [] };
    const a = await runShellWatch({ ...base, now: 1_000_000 });
    const b = await runShellWatch({ ...base, now: 1_030_000 });
    expect(calls).toBe(1);
    expect(b).toBe(a);
    await runShellWatch({ ...base, now: 1_070_000 });
    expect(calls).toBe(2);
  });

  it('is silent when disabled and fails open on ps failure / throw', async () => {
    expect(await run([row(60, 1, '03:00:00', LOOP)], { config: { shellWatch: { enabled: false } } })).toBe('');
    expect(await run([], { readPs: async () => null })).toBe('');
    expect(await run([], { readPs: async () => { throw new Error('boom'); } })).toBe('');
  });

  it('chain step wraps output for Claude (JSON) and omp (plain)', async () => {
    const r = await runHook({ projectRoot: root, env: {}, payload: {} });
    expect(r.code).toBe(0);
    expect(parseEtimeMinutes('1-02:03:04')).toBeCloseTo(26 * 60 + 3 + 4 / 60);
  });

describe('shell-watch leaves the work of other projects alone', () => {
  const rows = [row(70, 1, '02:00:00', 'node /p/node_modules/.bin/vitest run'), row(71, 1, '02:00:00', LOOP)];
  it('neither reports nor kills an orphaned runner or wait loop that works in another project, or whose directory cannot be read', async () => {
    const kills = []; const other = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-watch-other-')); const sibling = `${root}-copy`; fs.mkdirSync(sibling);
    try {
      for (const cwd of [other, sibling, path.dirname(root), null]) {
        expect(await run(rows, { killer: (p) => kills.push(p), readCwds: async (pids) => new Map(cwd ? pids.map((p) => [p, cwd]) : []) }), String(cwd)).toBe('');
      }
    } finally { for (const d of [other, sibling]) fs.rmSync(d, { recursive: true, force: true }); }
    expect(kills).toEqual([]);
  });
  it('still reports and cleans up what works in a folder of this project', async () => {
    const kills = []; const sub = path.join(root, 'packages', 'a'); fs.mkdirSync(sub, { recursive: true });
    const out = await run(rows, { killer: (p) => kills.push(p), readCwds: async (pids) => new Map(pids.map((p) => [p, sub])) });
    expect(kills).toEqual([71]); expect(out).toContain('runner pid 70 (2h00m)');
  });
  it.runIf(process.platform !== 'win32')('reads the working directory of a real process', async () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { cwd: root, stdio: 'ignore' }); await once(child, 'spawn');
    const seen = (projectRoot) => runShellWatch({ projectRoot, config: {}, readPs: async () => row(child.pid, 1, '02:00:00', 'node /p/node_modules/.bin/vitest run'), uid: UID, selfPid: 999999, taskDirs: [], useCache: false });
    const other = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-watch-other-'));
    try { expect(await seen(root)).toContain(`runner pid ${child.pid} `); expect(await seen(other)).toBe(''); } finally { child.kill('SIGKILL'); fs.rmSync(other, { recursive: true, force: true }); }
  });
});

describe('shell-watch cross-session safety (R5-8)', () => {
  it('skips (no kill, no report) a loop whose ancestor is another live claude host', async () => {
    const kills = [];
    const out = await run([
      row(500, 1, '05:00:00', '/usr/local/bin/claude --resume'),
      row(501, 500, '05:00:00', 'zsh -c source x/.claude/shell-snapshots/snapshot-zsh-1.sh && eval \'until ! pgrep -f "vitest run"; do sleep 5; done\''),
    ], { killer: (p) => kills.push(p) });
    expect(kills).toEqual([]);
    expect(out).toBe('');
  });
  it('skips node .../claude, codex and omp hosts', async () => {
    for (const host of ['node /opt/lib/node_modules/@anthropic-ai/claude-code/cli/claude', '/opt/bin/codex exec', 'omp']) {
      const out = await run([row(500, 1, '05:00:00', host), row(501, 500, '05:00:00', 'bash -c while true; do sleep 5; done')]);
      expect(out).toBe('');
    }
  });
  it('still auto-kills orphaned (ppid 1) self-matching loops', async () => {
    const kills = [];
    await run([row(500, 1, '05:00:00', 'claude'), row(600, 1, '05:00:00', LOOP)], { killer: (p) => kills.push(p) });
    expect(kills).toEqual([600]);
  });
  it('our own session tree is never reported', async () => {
    const out = await run([
      row(500, 1, '05:00:00', 'claude'),
      row(501, 500, '05:00:00', 'bash -c while true; do sleep 5; done'),
      row(502, 500, '00:10', 'node hook.mjs'),
    ], { selfPid: 502, killer: () => {} });
    expect(out).toBe('');
  });
});
});
