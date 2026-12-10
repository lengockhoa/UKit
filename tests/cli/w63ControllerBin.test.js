// V5-08 wave 6: controller lease driven through the real bin/ukit entry point, one OS process per session.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const BIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../bin/ukit');
let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'w63-ctl-bin-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });
const ukit = (...args) => {
  const r = spawnSync(process.execPath, [BIN, 'mission', ...args], { cwd: root, encoding: 'utf8', timeout: 30000, env: { ...process.env, UKIT_NO_UPDATE_CHECK: '1' } });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const leaseFile = () => {
  const base = path.join(root, '.ukit', 'storage', 'mission');
  const id = fs.readdirSync(base).find((d) => fs.existsSync(path.join(base, d, 'controller.json')));
  return id ? JSON.parse(fs.readFileSync(path.join(base, id, 'controller.json'), 'utf8')) : null;
};

describe('controller lease through the shipped ukit binary', () => {
  // V5-08 #140 #340
  it('separate ukit processes for two sessions share one lease on disk: the second is refused naming the holder and the write is not recorded', () => {
    expect(ukit('capture', 'Add a CSV export to the reports page.').code).toBe(0);
    const a = ukit('controller', 'acquire');
    expect(a.code).toBe(0);
    expect(a.out).toMatch(/controller acquire ok \(generation 1\)/);
    expect(leaseFile()).toMatchObject({ owner: 'codex', generation: 1 });
    const b = ukit('--session', 'other', 'controller', 'acquire');
    expect(b.code).toBe(1);
    expect(b.out).toMatch(/refused \(controller-held; held by codex generation 1\)/);
    const d = ukit('--session', 'other', 'dispatch', 'start', 'x1', 'blocked brief');
    expect(d.out).toMatch(/not recorded \(controller-held\)/);
    expect(leaseFile().owner).toBe('codex');
  });

  // V5-08 #339
  it('status is a usable diagnostic: it reports holder, generation and active, then expired with the generation kept after release', () => {
    ukit('capture', 'Add a CSV export to the reports page.');
    expect(ukit('controller', 'status').out).toMatch(/no controller lease \(unfenced\)/);
    ukit('controller', 'acquire');
    expect(ukit('controller', 'status').out).toMatch(/controller codex generation 1 active/);
    expect(ukit('controller', 'release').out).toMatch(/controller release ok/);
    expect(ukit('controller', 'status').out).toMatch(/controller codex generation 1 expired/);
    const o = ukit('--session', 'other', 'controller', 'acquire');
    expect(o.out).toMatch(/controller acquire ok \(generation 2, took over\)/);
  });

  // V5-08 #331
  it('after the lease expires, the authorized resumer takes over with a bumped generation and the old holder is then fenced as stale', () => {
    ukit('capture', 'Add a CSV export to the reports page.');
    ukit('controller', 'acquire', '--ttl-min', '1');
    const f = (() => { const base = path.join(root, '.ukit', 'storage', 'mission'); const id = fs.readdirSync(base).find((d) => fs.existsSync(path.join(base, d, 'controller.json'))); return path.join(base, id, 'controller.json'); })();
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    expect(j.ttlMs).toBe(60000);
    fs.writeFileSync(f, JSON.stringify({ ...j, heartbeat: Date.now() - 120000 }));
    expect(ukit('controller', 'status').out).toMatch(/controller codex generation 1 expired/);
    expect(ukit('--session', 'resumer', 'controller', 'acquire').out).toMatch(/generation 2, took over/);
    const old = ukit('controller', 'renew');
    expect(old.code).toBe(1);
    expect(old.out).toMatch(/controller renew refused \(not-holder\)/);
    expect(leaseFile()).toMatchObject({ owner: 'resumer', generation: 2 });
  });
});
