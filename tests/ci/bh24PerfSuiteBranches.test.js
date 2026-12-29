// No throwaway branch of the second run stays on the remote. The real tool in a scratch repository with a local bare remote;
// gh and a failing or slow push are stand-ins. POSIX only: the stand-ins are shell programs and Ctrl-C goes to a process group.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

// The first run has no machine for mac1 until the 15th look; the second run never starts, because its push goes wrong.
const GH = `#!/usr/bin/env node
const fs = require('fs'); const file = process.env.FAKE_STATE; const [a, b] = process.argv.slice(2);
let looks = 0; try { looks = Number(fs.readFileSync(file + '.looks', 'utf8')); } catch {}
if (a === 'run' && b === 'list') console.log('[{"databaseId":1}]');
if (a === 'run' && b === 'view') {
  fs.writeFileSync(file + '.looks', String(looks += 1));
  const job = (name, done = true) => ({ name, status: done ? 'completed' : 'queued', conclusion: done ? 'success' : null, steps: done ? [{}] : [] });
  console.log(JSON.stringify({ status: looks < 15 ? 'in_progress' : 'completed', jobs: [job('linux1'), job('tools'), job('handoff'), job('mac1', looks >= 15)] }));
}
`;
// The second push reaches the remote, then fails or hangs.
const git = (real) => `#!/bin/sh
if [ "$1" = push ] && [ "$4" != --delete ]; then
  "${real}" "$@"; code=$?
  echo p >> "$FAKE_STATE.push"
  if [ "$(wc -l < "$FAKE_STATE.push")" -ge 2 ]; then
    [ "$FAKE_PUSH" = drop ] && { echo "fatal: the remote end hung up unexpectedly" >&2; exit 128; }
    exec sleep 30
  fi
  exit $code
fi
exec "${real}" "$@"
`;

function setup(push) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24perf-branches-'));
  roots.push(root);
  const repo = path.join(root, 'repo'); const bin = path.join(root, 'bin');
  const copy = (name) => { fs.mkdirSync(path.dirname(path.join(repo, name)), { recursive: true }); fs.cpSync(path.join(REPO, name), path.join(repo, name), { recursive: true }); };
  for (const name of ['.github/ci/full-suite', '.github/workflows/cross-platform-ci.yml', 'scripts/release']) copy(name);
  const tool = path.join(repo, '.github/ci/full-suite/suite.mjs');
  let text = fs.readFileSync(tool, 'utf8');
  for (const [from, to] of [['QUEUE_LIMIT_MS = 4 * 60_000', 'QUEUE_LIMIT_MS = 500'], ['pause: () => wait(20_000)', 'pause: () => wait(100)'], ['await wait(4000)', 'await wait(100)']]) {
    expect(text).toContain(from);
    text = text.replace(from, to);
  }
  fs.writeFileSync(tool, text);
  const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'gh'), GH, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'git'), git(real), { mode: 0o755 });
  const env = { ...process.env, HOME: root, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'x@example.invalid', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@example.invalid' };
  const run = (args, cwd = repo) => spawnSync(real, args, { cwd, env, encoding: 'utf8' }).stdout;
  run(['init', '-q', '--bare', path.join(root, 'origin.git')], root);
  run(['init', '-q', '-b', 'main']); run(['add', '-A']); run(['commit', '-qm', 'x']);
  run(['remote', 'add', 'origin', path.join(root, 'origin.git')]);
  const state = path.join(root, 'state');
  const child = () => spawn(process.execPath, [tool, 'run', '--linux', '1', '--mac', '1', '--out', path.join(root, 'out')], { cwd: repo, detached: true, stdio: 'ignore', env: { ...env, PATH: `${bin}${path.delimiter}${env.PATH}`, FAKE_STATE: state, FAKE_PUSH: push } });
  const pushes = () => { try { return fs.readFileSync(`${state}.push`, 'utf8').split('\n').length - 1; } catch { return 0; } };
  const branches = () => run(['for-each-ref', '--format=%(refname)', 'refs/heads'], path.join(root, 'origin.git')).split('\n').filter(Boolean);
  return { child, pushes, branches };
}
const ended = (child) => new Promise((resolve) => child.on('close', resolve));

describe.skipIf(process.platform === 'win32')('the branch of the second run', () => {
  it('is deleted when the connection drops after the push arrived', async () => {
    const t = setup('drop');
    await ended(t.child());
    expect(t.pushes()).toBe(2);
    expect(t.branches()).toEqual([]);
  }, 60_000);

  it('is deleted on Ctrl-C while its push is on the way', async () => {
    const t = setup('slow');
    const child = t.child(); const done = ended(child);
    for (let i = 0; i < 400 && t.pushes() < 2; i += 1) await new Promise((r) => setTimeout(r, 100));
    expect(t.pushes()).toBe(2);
    process.kill(-child.pid, 'SIGINT');
    expect(await done).toBe(130);
    expect(t.branches()).toEqual([]);
  }, 60_000);
});
