import fs from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { REA_VERSION, activePath, providersRoot, readProfile } from '../../src/core/techIntel/provider.js';
import { pruneVersionDirs, syncRea } from '../../src/core/techIntel/sync.js';
import { inspectRea } from '../../src/cli/commands/rea.js';
import { CANNED, cannedScript, makeFakeProvider, tmp } from './helpers.js';

const dirs = [];
const mk = async () => { const d = await tmp(); dirs.push(d); return d; };
afterEach(async () => { while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true }); });

const readActive = async (home) => JSON.parse(await fs.readFile(activePath(home), 'utf8'));
const big = async () => 10 * 1024 ** 3;


describe('syncRea', () => {
  it('same pin + profile -> up to date, no install', async () => {
    const home = await mk(); await makeFakeProvider(home, cannedScript());
    const r = await syncRea({ homeDir: home, projectRoot: await mk(), freeBytes: big });
    expect(r.status).toBe('up-to-date'); expect(r.message).toBe(`REA ${REA_VERSION} up to date`);
  });

  it('no prior setup + disabled -> silent no-op', async () => {
    const home = await mk();
    const r = await syncRea({ homeDir: home, projectRoot: await mk(), config: { enabled: false }, freeBytes: big, setupOptions: { npmRunner: () => { throw new Error('must not install'); } } });
    expect(r.status).toBe('noop'); expect(r.message).toMatch(/disabled/);
    await expect(fs.access(providersRoot(home))).rejects.toThrow();
  });

  it('no prior setup + node unsupported -> warning, no install', async () => {
    const home = await mk(); let called = false;
    const r = await syncRea({ homeDir: home, projectRoot: await mk(), nodeVersion: '20.18.3', config: {}, freeBytes: big, setupOptions: { npmRunner: () => { called = true; } } });
    expect(r.status).toBe('skipped'); expect(r.code).toBe('node-unsupported'); expect(called).toBe(false);
  });

  it('no prior setup + low disk -> warning, no install', async () => {
    const home = await mk(); let called = false;
    const r = await syncRea({ homeDir: home, projectRoot: await mk(), config: {}, freeBytes: async () => 1024, setupOptions: { npmRunner: () => { called = true; } } });
    expect(r.code).toBe('low-disk'); expect(called).toBe(false);
  });

  it('no prior setup + enabled -> runs setup (npm failure => warning, nothing left behind)', async () => {
    const home = await mk();
    const r = await syncRea({ homeDir: home, projectRoot: await mk(), config: {}, freeBytes: big, setupOptions: { npmRunner: async () => ({ status: 1, stdout: '', stderr: 'ENOTFOUND registry' }) } });
    expect(r.status).toBe('skipped'); expect(r.code).toBe('setup-network');
    const left = await fs.readdir(providersRoot(home));
    expect(left.filter((n) => n.startsWith('.staging-') || /^\d/.test(n))).toEqual([]);
    await expect(fs.access(activePath(home))).rejects.toThrow();
  });

  it('no prior setup + enabled -> installs and reports installed (fake runners)', async () => {
    const home = await mk();
    const { profileId8 } = await readProfile();
    // npmRunner populates staging with a fake provider tree; self-test/version via fake runner.
    const npmRunner = async ({ cwd }) => {
      const lock = JSON.parse(await fs.readFile(path.join(cwd, 'package-lock.json'), 'utf8'));
      for (const [key, v] of Object.entries(lock.packages)) {
        if (!key || v.optional || v.link) continue;
        await fs.mkdir(path.join(cwd, key, key.endsWith('rea-agents') ? 'scripts' : ''), { recursive: true });
        await fs.writeFile(path.join(cwd, key, 'package.json'), JSON.stringify({ name: key.split('node_modules/').pop(), version: v.version }));
      }
      await fs.writeFile(path.join(cwd, 'node_modules', 'rea-agents', 'scripts', 'rea.mjs'), '');
      return { status: 0, stdout: '', stderr: '' };
    };
    const canned = await CANNED();
    const runner = async ({ args }) => (args.includes('--version')
      ? { code: 0, stdout: `${REA_VERSION}\n`, stderr: '' }
      : { code: 0, stdout: canned, stderr: '', elapsedMs: 1 });
    const r = await syncRea({ homeDir: home, projectRoot: await mk(), config: {}, freeBytes: big, setupOptions: { npmRunner, runner } });
    expect(r.status).toBe('installed'); expect(r.message).toBe(`REA ${REA_VERSION} installed and verified`);
    const a = await readActive(home);
    expect(a.dir.endsWith(profileId8)).toBe(true); expect(a.selfTest.ok).toBe(true);
  });

  it('existing install on an older pin + setup FAIL -> old stays active, warning mentions repair', async () => {
    const home = await mk(); await makeFakeProvider(home, cannedScript());
    const a = await readActive(home); a.version = '6.6.0'; await fs.writeFile(activePath(home), JSON.stringify(a));
    const r = await syncRea({ homeDir: home, projectRoot: await mk(), freeBytes: big, setupOptions: { repair: true, npmRunner: async () => ({ status: 1, stdout: '', stderr: 'boom' }) } });
    expect(r.status).toBe('skipped'); expect(r.fix).toMatch(/--repair/);
    expect((await readActive(home)).version).toBe('6.6.0');
  });

  it('existing install on an older pin + node excluded -> warning, no install, old kept', async () => {
    const home = await mk(); await makeFakeProvider(home, cannedScript());
    const a = await readActive(home); a.version = '6.6.0'; await fs.writeFile(activePath(home), JSON.stringify(a));
    let called = false;
    const r = await syncRea({ homeDir: home, projectRoot: await mk(), nodeVersion: '22.1.0', freeBytes: big, setupOptions: { npmRunner: () => { called = true; } } });
    expect(r.code).toBe('node-unsupported'); expect(called).toBe(false);
    expect((await readActive(home)).version).toBe('6.6.0');
  });
});

describe('upgrade with rollback', () => {
  it('PASS -> pointer switched, previous kept as rollback, older pruned to 2', async () => {
    const home = await mk(); const root = providersRoot(home);
    await fs.mkdir(path.join(root, '6.5.0-aaaaaaaa'), { recursive: true });
    await fs.mkdir(path.join(root, '6.6.0-bbbbbbbb'), { recursive: true });
    await fs.writeFile(activePath(home), JSON.stringify({ dir: '6.6.0-bbbbbbbb', version: '6.6.0', profileId: 'old', selfTest: { ok: true } }));
    const npmRunner = async ({ cwd }) => {
      const lock = JSON.parse(await fs.readFile(path.join(cwd, 'package-lock.json'), 'utf8'));
      for (const [key, v] of Object.entries(lock.packages)) {
        if (!key || v.optional || v.link) continue;
        await fs.mkdir(path.join(cwd, key, key.endsWith('rea-agents') ? 'scripts' : ''), { recursive: true });
        await fs.writeFile(path.join(cwd, key, 'package.json'), JSON.stringify({ name: key.split('node_modules/').pop(), version: v.version }));
      }
      await fs.writeFile(path.join(cwd, 'node_modules', 'rea-agents', 'scripts', 'rea.mjs'), '');
      return { status: 0, stdout: '', stderr: '' };
    };
    const canned = await CANNED();
    const runner = async ({ args }) => (args.includes('--version') ? { code: 0, stdout: `${REA_VERSION}\n`, stderr: '' } : { code: 0, stdout: canned, stderr: '', elapsedMs: 1 });
    const r = await syncRea({ homeDir: home, projectRoot: await mk(), freeBytes: big, setupOptions: { npmRunner, runner } });
    expect(r.status).toBe('upgraded');
    const a = await readActive(home);
    expect(a.version).toBe(REA_VERSION); expect(a.rollback).toEqual({ dir: '6.6.0-bbbbbbbb', version: '6.6.0' });
    const names = (await fs.readdir(root)).filter((n) => /^\d/.test(n));
    expect(names.length).toBe(2); expect(names).toContain('6.6.0-bbbbbbbb'); expect(names).not.toContain('6.5.0-aaaaaaaa');
  });
});

describe('prune + status', () => {
  it('keeps active + rollback, removes older version dirs only', async () => {
    const home = await mk(); const root = providersRoot(home);
    for (const n of ['6.5.0-aaaaaaaa', '6.6.0-bbbbbbbb', '6.7.0-cccccccc', 'notes']) await fs.mkdir(path.join(root, n), { recursive: true });
    const removed = await pruneVersionDirs(home, ['6.7.0-cccccccc', '6.6.0-bbbbbbbb']);
    expect(removed).toEqual(['6.5.0-aaaaaaaa']);
    expect((await fs.readdir(root)).sort()).toEqual(['6.6.0-bbbbbbbb', '6.7.0-cccccccc', 'notes']);
  });

  it('status surfaces pin, active, lastSelfTest and rollback', async () => {
    const home = await mk(); await makeFakeProvider(home, cannedScript());
    const a = await readActive(home); a.rollback = { dir: '6.6.0-bbbbbbbb', version: '6.6.0' }; await fs.writeFile(activePath(home), JSON.stringify(a));
    const { info } = await inspectRea({ projectRoot: await mk(), homeDir: home });
    expect(info.pin).toBe(REA_VERSION); expect(info.active).toBe(REA_VERSION);
    expect(info.rollback).toBe('6.6.0'); expect(info.lastSelfTest.ok).toBe(true);
  });
});
