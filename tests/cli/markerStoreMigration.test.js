import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { liveProjectProcesses, migrateMarkerStore, STORE_REL } from '../../src/core/markerStoreMigration.js';

const h = (s) => crypto.createHash('sha256').update(s).digest('hex');
const BIN = path.resolve('bin/ukit');
let root; let store;
const seed = (kind, i, body = { v: 2, p: 'old', k: 0 }) => {
  const name = `${h(`k${i}`)}.${h(`s${i}`)}.${kind}`;
  fs.writeFileSync(path.join(store, name), JSON.stringify(body));
  return name;
};
const dump = (dir) => Object.fromEntries(fs.readdirSync(dir).map((n) => [n, fs.readFileSync(path.join(dir, n), 'utf8')]));
const run = (opts) => migrateMarkerStore({ projectRoot: root, observeMs: 50, ...opts });
const APPLY = { apply: true, attestWritersStopped: true };

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-marker-mig-')));
  store = path.join(root, STORE_REL);
  fs.mkdirSync(store, { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('marker store migration (isolated store)', () => {
  it('plan is read-only; apply without attestation is refused', async () => {
    seed('block', 1); seed('release', 2);
    const before = dump(store);
    expect(await run({})).toMatchObject({ ok: true, status: 'plan', blocks: 1, releases: 1 });
    expect(await run({ apply: true })).toMatchObject({ ok: false, reason: expect.stringContaining('attestation') });
    expect(dump(store)).toEqual(before);
  });

  it('release-only saturation is already migrated and untouched', async () => {
    for (let i = 0; i < 512; i += 1) seed('release', i);
    const before = dump(store);
    expect(await run(APPLY)).toMatchObject({ ok: true, status: 'already-migrated', releases: 512 });
    expect(dump(store)).toEqual(before);
  });

  it('converts blocks to releases, keeps releases byte-exact, quarantines the original, and reruns idempotently', async () => {
    const rel = seed('release', 1, { v: 2, p: 'x', k: 7 });
    const blk = seed('block', 2);
    const original = dump(store);
    const result = await run(APPLY);
    expect(result).toMatchObject({ ok: true, status: 'migrated', blocks: 1, releases: 1 });
    expect(dump(result.quarantine)).toEqual(original);
    const after = dump(store);
    expect(after[rel]).toBe(original[rel]);
    expect(Object.keys(after).sort()).toEqual([rel, blk.replace(/block$/, 'release')].sort());
    expect(await run(APPLY)).toMatchObject({ ok: true, status: 'already-migrated' });
    expect(dump(store)).toEqual(after);
  });

  it.runIf(process.platform === 'darwin')('a process list over 1 MB is read in full: the last process in it still counts', () => {
    const bin = path.join(root, 'bin'); fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'ps'), `#!${process.execPath}\nprocess.stdout.write('1 /sbin/other --flag\\n'.repeat(80000) + '4242 node ${root}/job.js\\n');\n`, { mode: 0o755 });
    const was = process.env.PATH; process.env.PATH = `${bin}:${was}`;
    try { expect(liveProjectProcesses(root)).toContain('4242'); } finally { process.env.PATH = was; }
  });

  it('refuses while a live process uses the project, and while the store keeps changing', async () => {
    seed('block', 1);
    const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { cwd: root });
    await new Promise((r) => setTimeout(r, 300));
    try {
      expect(await run(APPLY)).toMatchObject({ ok: false, reason: expect.stringContaining('processes still use this project') });
    } finally { child.kill(); await new Promise((r) => child.once('exit', r)); }
    expect(fs.readdirSync(store)).toHaveLength(1);
  });

  it('refuses when writer temp files exist (late writer mid-publication)', async () => {
    seed('block', 1);
    fs.writeFileSync(path.join(store, `${h('a')}.${h('b')}.block.tmp-1-0-abc`), '{}');
    expect(await run(APPLY)).toMatchObject({ ok: false, reason: expect.stringContaining('temp files') });
    expect(fs.existsSync(`${store}.migration.json`)).toBe(false);
  });

  it('a late writer during the observation window makes the migration refuse', async () => {
    seed('block', 1);
    const p = run({ ...APPLY, observeMs: 600 });
    await new Promise((r) => setTimeout(r, 200));
    seed('block', 2);
    expect(await p).toMatchObject({ ok: false, reason: expect.stringContaining('changed during') });
    expect(fs.readdirSync(store)).toHaveLength(2);
  });

  it.each(['journaled', 'quarantined', 'fenced'])('interruption after %s resumes to the same result with nothing deleted', async (point) => {
    seed('block', 1); seed('release', 2);
    const original = dump(store);
    await expect(run({ ...APPLY, hooks: { step: (n) => { if (n === point) throw new Error('crash'); } } })).rejects.toThrow('crash');
    const result = await run(APPLY);
    expect(result).toMatchObject({ ok: true, status: 'migrated' });
    expect(dump(result.quarantine)).toEqual(original);
    expect(Object.keys(dump(store)).every((n) => n.endsWith('.release'))).toBe(true);
    expect(fs.existsSync(`${store}.migration.json`)).toBe(false);
  });

  it('while fenced, a bridge-style writer cannot create anything in the store path', async () => {
    seed('block', 1);
    await expect(run({ ...APPLY, hooks: { step: (n) => { if (n === 'fenced') throw new Error('crash'); } } })).rejects.toThrow('crash');
    expect(fs.statSync(store).isFile()).toBe(true);
    await expect(fs.promises.mkdir(store, { recursive: true })).rejects.toMatchObject({ code: 'EEXIST' });
  });

  it('a journal whose fresh directory is gone is refused without changing anything', async () => {
    seed('block', 1);
    fs.writeFileSync(`${store}.migration.json`, JSON.stringify({ v: 1, id: 'lost' }));
    const before = dump(store);
    expect(await run(APPLY)).toMatchObject({ ok: false, reason: expect.stringContaining('no fresh directory') });
    expect(dump(store)).toEqual(before);
  });

  it('CLI: refuses with exit code 2 and guidance, plans with exit 0', () => {
    seed('block', 1);
    const plan = spawnSync(process.execPath, [BIN, 'marker-store', 'migrate'], { cwd: root, encoding: 'utf8' });
    expect(plan.status).toBe(0);
    const refused = spawnSync(process.execPath, [BIN, 'marker-store', 'migrate', '--apply'], { cwd: root, encoding: 'utf8' });
    expect(refused.status).toBe(2);
    expect(refused.stdout).toContain('--writers-stopped');
  });
});
