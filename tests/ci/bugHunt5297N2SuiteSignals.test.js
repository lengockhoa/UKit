// The whole-suite tool pushes a throwaway branch. Stopping the tool must delete it too, once, and quickly.
// git and gh are stand-ins on PATH: nothing here reaches a network or a real repository.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { staleBranches } from '../../.github/ci/full-suite/suite.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SUITE = path.join(ROOT, '.github/ci/full-suite/suite.mjs');
const SHA = 'a'.repeat(40);
const DAY = 24 * 3_600_000;
const name = (time) => `ci/full-suite-aaaaaaaaa-${time.toString(36)}`;

let dir; let child;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-suite-signal-'));
  fs.mkdirSync(path.join(dir, 'bin'));
  const stub = (file, body) => fs.writeFileSync(path.join(dir, 'bin', file), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  stub('git', `case "$*" in
  *--delete*) echo "delete $*" >> "$STUB/log"; [ "$SLOW" = delete ] && exec sleep 60; exit 0;;
  push*) echo "push-start" >> "$STUB/log"; [ "$SLOW" = push ] && sleep 2; echo "push-end" >> "$STUB/log"; exit 0;;
  ls-remote*) [ -f "$STUB/refs" ] && cat "$STUB/refs"; exit 0;;
  status*|read-tree*|update-index*) exit 0;;
esac
cat > /dev/null < /dev/null; echo ${SHA}`);
  stub('gh', `echo "gh $1 $2" >> "$STUB/log"
[ "$SLOW" = gh ] && exec sleep 60
[ "$FAIL" = gh ] && { echo refused >&2; exit 1; }
echo '[]'`);
});
afterEach(() => { child?.kill('SIGKILL'); child = null; fs.rmSync(dir, { recursive: true, force: true }); });

const log = () => { try { return fs.readFileSync(path.join(dir, 'log'), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const deletions = () => log().filter((l) => l.startsWith('delete '));
const start = (env = {}) => {
  child = spawn(process.execPath, [SUITE, 'run', '--out', path.join(dir, 'out')], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: `${path.join(dir, 'bin')}${path.delimiter}${process.env.PATH}`, STUB: dir, ...env } });
  let text = ''; for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { text += d; });
  const mine = child;
  return new Promise((resolve) => mine.on('close', (code, signal) => resolve({ code, signal, text })));
};
const until = async (test) => { for (let i = 0; i < 400; i += 1) { if (test()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error(`waited in vain; log: ${log().join(' | ')}`); };

describe.skipIf(process.platform === 'win32')('the throwaway branch of the whole-suite tool', () => {
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    it(`is deleted once on ${signal}, also while gh hangs`, async () => {
      const ended = start({ SLOW: 'gh' });
      await until(() => log().some((l) => l.startsWith('gh ')));
      child.kill(signal);
      expect(await ended).toMatchObject({ code, signal: null });
      expect(deletions()).toHaveLength(1);
      expect(deletions()[0]).toMatch(/--delete ci\/full-suite-a{9}-[0-9a-z]{8}$/);
    }, 30_000);
  }
  it('is deleted once when the signal comes twice between two calls of gh', async () => {
    const ended = start();
    await until(() => log().some((l) => l.startsWith('gh ')));
    child.kill('SIGINT'); child.kill('SIGTERM');
    expect([130, 143]).toContain((await ended).code);
    expect(deletions()).toHaveLength(1);
  }, 30_000);
  it('is deleted only after a push on its way has landed', async () => {
    const ended = start({ SLOW: 'push' });
    await until(() => log().includes('push-start'));
    child.kill('SIGTERM');
    expect((await ended).code).toBe(143);
    expect(log().map((l) => l.split(' ')[0])).toEqual(['push-start', 'push-end', 'delete']);
  }, 30_000);
  it('does not hold up the stop when GitHub never answers', async () => {
    const ended = start({ SLOW: 'delete' });
    await until(() => log().some((l) => l.startsWith('gh ')));
    const from = Date.now();
    child.kill('SIGTERM');
    expect((await ended).code).toBe(143);
    expect(Date.now() - from).toBeLessThan(28_000);
    expect(deletions()).toHaveLength(1);
  }, 45_000);
  it('is deleted once when the run fails by itself', async () => {
    const { code, text } = await start({ FAIL: 'gh' });
    expect([code, deletions().length]).toEqual([1, 1]);
    expect(text).toContain('refused');
  }, 30_000);
  it('of a killed run more than a day ago is swept by the next one, others stay', async () => {
    const [old, recent] = [name(Date.now() - 2 * DAY), name(Date.now() - 3_600_000)];
    fs.writeFileSync(path.join(dir, 'refs'), [old, recent, 'ci/full-suite-notes'].map((n) => `${SHA}\trefs/heads/${n}`).join('\n'));
    await start({ FAIL: 'gh' });
    expect(deletions()[0]).toBe(`delete push -q origin --delete ${old}`);
    expect(deletions().join()).not.toMatch(new RegExp(`${recent}|notes`));
  }, 30_000);
});

describe('which branches count as leftovers', () => {
  it('only the exact name of this tool with a start time more than a day ago', () => {
    const now = Date.UTC(2027, 0, 10);
    const old = name(now - 2 * DAY);
    expect(staleBranches([old, name(now - DAY + 1000), name(now + DAY), `${old}x`, 'main', `x${old}`, 'ci/full-suite-aaaaaaaaa-00000001', 'ci/full-suite-aaaaaaaaa-', ''], now)).toEqual([old]);
  });
});
