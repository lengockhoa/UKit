// Shared helpers for the w141 native profiling tests: a disposable git-tracked copy of the committed parity fixture.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const REPO = path.resolve(import.meta.dirname, '..', '..');

export function makeFixtureRepo(tmps) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w141-')));
  tmps.push(dir);
  fs.cpSync(path.join(REPO, 'tests', 'fixtures', 'native-parity', 'project'), dir, { recursive: true });
  const git = (...a) => spawnSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'fixture');
  return dir;
}

export function runBench(name, args, env) {
  const r = spawnSync(process.execPath, [path.join(REPO, 'scripts', 'native', `bench-${name}.mjs`), ...args], {
    cwd: REPO, encoding: 'utf8', timeout: 8000, env: { ...process.env, ...env },
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}
