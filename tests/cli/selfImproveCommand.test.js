// `ukit self-improve` through the real CLI. Until now only its hook trigger was tested, never the command.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const BIN = path.resolve('bin/ukit');
let root; let home;
beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-si-cmd-')));
  home = path.join(root, 'home'); fs.mkdirSync(path.join(root, 'p/.ukit/storage'), { recursive: true }); fs.mkdirSync(home);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const run = (...args) => spawnSync(process.execPath, [BIN, 'self-improve', ...args], { cwd: path.join(root, 'p'), encoding: 'utf8', timeout: 60_000, env: { ...process.env, HOME: home, USERPROFILE: home } });

describe('ukit self-improve command', () => {
  it('runs one pass, and a second --if-due pass right after it is skipped', () => {
    const first = run('--json'); expect(first.status, first.stderr).toBe(0);
    const pass = JSON.parse(first.stdout);
    expect(pass.status).toBe('ran'); expect(pass.steps.map((s) => s.name)).toContain('codeProposals');
    const again = run('--if-due'); expect(again.status).toBe(0);
    expect(again.stdout).toMatch(/self-improve: skipped \(/);
  });
  it('refuses an unknown option with exit 1 and does not run', () => {
    const r = run('--bogus'); expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/Unknown self-improve argument\(s\): --bogus/);
    expect(r.stdout).not.toMatch(/: ran/);
  });
});
