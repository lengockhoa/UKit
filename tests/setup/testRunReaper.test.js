// @test-size small
// Killed vitest runs must not leave their temp trees behind forever. 4 cases, temp dir per case.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OWNER_FILE, RUN_PREFIX, reapAbandonedRuns } from '../../scripts/release/test-run-reaper.mjs';
import { TEST_HOME_ROOT_ENV } from '../helpers/testHomeIsolation.mjs';

const setupUrl = new URL('./test-home-root.mjs', import.meta.url).href;
const HOUR = 3_600_000;
let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'reaper-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid;
function seed(name, owner) {
  const run = path.join(dir, `${RUN_PREFIX}${name}`);
  fs.mkdirSync(path.join(run, 'tmp'), { recursive: true });
  if (owner !== undefined) fs.writeFileSync(path.join(run, OWNER_FILE), typeof owner === 'string' ? owner : JSON.stringify(owner));
  return run;
}

describe('abandoned test run trees', () => {
  it('removes a tree whose owner is dead and keeps a live owner', () => {
    const dead = seed('dead', { pid: deadPid(), startedAt: Date.now() - HOUR });
    const live = seed('live', { pid: process.pid, startedAt: Date.now() - HOUR });
    expect(reapAbandonedRuns(dir)).toEqual([path.basename(dead)]);
    expect(fs.existsSync(dead)).toBe(false);
    expect(fs.existsSync(live)).toBe(true);
  });

  it('keeps a tree inside the grace period', () => {
    const recent = seed('recent', { pid: deadPid(), startedAt: Date.now() });
    expect(reapAbandonedRuns(dir)).toEqual([]);
    expect(fs.existsSync(recent)).toBe(true);
  });

  it('keeps trees without a valid owner record, other folders and links', () => {
    const keep = [seed('none'), seed('broken', '{'), seed('badpid', { pid: 0, startedAt: 1 })];
    const outside = path.join(dir, 'someone-else');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, OWNER_FILE), JSON.stringify({ pid: deadPid(), startedAt: 1 }));
    const link = path.join(dir, `${RUN_PREFIX}link`);
    fs.symlinkSync(outside, link, 'junction');
    expect(reapAbandonedRuns(dir)).toEqual([]);
    for (const p of [...keep, outside, link]) expect(fs.existsSync(p)).toBe(true);
  });

  it('a killed run is cleaned up by the next real setup, which removes its own tree on teardown', async () => {
    const env = { ...process.env, TMPDIR: dir, TMP: dir, TEMP: dir };
    delete env[TEST_HOME_ROOT_ENV];
    const child = spawn(process.execPath, ['--input-type=module', '-e',
      `const { default: setup } = await import(${JSON.stringify(setupUrl)}); setup(); console.log('up'); setTimeout(() => {}, 120_000);`],
    { env, stdio: ['ignore', 'pipe', 'inherit'] });
    await new Promise((resolve) => { child.stdout.once('data', resolve); });
    const [run] = fs.readdirSync(dir);
    const exited = new Promise((resolve) => { child.once('exit', resolve); });
    child.kill('SIGKILL');
    await exited;
    const ownerPath = path.join(dir, run, OWNER_FILE);
    const owner = JSON.parse(fs.readFileSync(ownerPath, 'utf8'));
    expect(owner.pid).toBe(child.pid);
    fs.writeFileSync(ownerPath, JSON.stringify({ ...owner, startedAt: owner.startedAt - HOUR }));
    const next = spawnSync(process.execPath, ['--input-type=module', '-e',
      `const { default: setup } = await import(${JSON.stringify(setupUrl)}); const down = setup(); down();`], { env, encoding: 'utf8' });
    expect(next.stderr).toBe('');
    expect(fs.readdirSync(dir)).toEqual([]);
  });
});
