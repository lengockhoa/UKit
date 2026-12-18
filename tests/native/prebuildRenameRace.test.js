// @test-size small
// Regression (CI windows-latest, V5-11 #136): win32 refuses a rename over a target another installer is replacing
// (EPERM/EBUSY/EACCES). A concurrent prebuild install must retry and, when the target already holds the identical
// verified bytes, succeed instead of reporting 'skipped'. Simulated on every OS via a fs/promises rename spy.
import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { installNativePrebuild } from '../../src/native/prebuilds.js';

const tmps = [];
afterEach(() => { vi.restoreAllMocks(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'prebuild-rr-'))); tmps.push(d); return d; };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const pkg = (body) => {
  const root = mk(); const bytes = Buffer.from(body);
  fs.mkdirSync(path.join(root, 'prebuilds', 'linux-x64-gnu'), { recursive: true });
  fs.writeFileSync(path.join(root, 'prebuilds', 'linux-x64-gnu', 'ukit-native'), bytes);
  fs.writeFileSync(path.join(root, 'prebuilds', 'manifest.json'), JSON.stringify({ protocol: 1, version: '1.0.0', targets: { 'linux-x64-gnu': { sha256: sha(bytes), size: bytes.length } } }));
  return root;
};
const args = (packageRoot, projectRoot) => ({ packageRoot, projectRoot, platform: 'linux', arch: 'x64', libc: 'gnu', env: {} });
const eperm = () => Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
const nativeDir = (project) => path.join(project, '.claude', 'ukit', 'native');

describe('prebuild install rename race', () => {
  it('retries a transient rename refusal and installs', async () => {
    const p = pkg('bin-a'); const project = mk();
    const real = fsp.rename; let failures = 3;
    vi.spyOn(fsp, 'rename').mockImplementation((a, b) => (failures-- > 0 ? Promise.reject(eperm()) : real(a, b)));
    const r = await installNativePrebuild(args(p, project));
    expect(r.status).toBe('installed');
    expect(fs.readdirSync(nativeDir(project)).sort()).toEqual(['manifest.json', 'ukit-native']);
  });

  it('accepts a target a concurrent writer already filled with identical bytes', async () => {
    const p = pkg('bin-b'); const project = mk();
    expect((await installNativePrebuild(args(p, project))).status).toBe('installed');
    fs.rmSync(path.join(nativeDir(project), 'manifest.json')); // force a re-install over the identical binary
    const real = fsp.rename; // the binary target stays locked by the "other writer"; the manifest is free
    vi.spyOn(fsp, 'rename').mockImplementation((a, b) => (String(b).endsWith('ukit-native') ? Promise.reject(eperm()) : real(a, b)));
    const r = await installNativePrebuild(args(p, project));
    expect(r.status).toBe('installed');
    expect(fs.existsSync(path.join(nativeDir(project), 'manifest.json'))).toBe(true);
    expect(fs.readdirSync(nativeDir(project)).filter((n) => n.endsWith('.ukit-tmp'))).toEqual([]);
  });

  it('a persistent refusal over different bytes is reported, never a silent success', async () => {
    const p = pkg('bin-new'); const project = mk();
    fs.mkdirSync(nativeDir(project), { recursive: true });
    fs.writeFileSync(path.join(nativeDir(project), 'ukit-native'), 'bin-old');
    vi.spyOn(fsp, 'rename').mockImplementation(() => Promise.reject(eperm()));
    const r = await installNativePrebuild(args(p, project));
    expect(r).toMatchObject({ status: 'skipped', reason: 'error' });
    expect(fs.readFileSync(path.join(nativeDir(project), 'ukit-native'), 'utf8')).toBe('bin-old');
    expect(fs.readdirSync(nativeDir(project)).filter((n) => n.endsWith('.ukit-tmp'))).toEqual([]);
  });

  it('a non-transient rename failure is not retried into success', async () => {
    const p = pkg('bin-c'); const project = mk();
    vi.spyOn(fsp, 'rename').mockImplementation(() => Promise.reject(Object.assign(new Error('EXDEV'), { code: 'EXDEV' })));
    expect(await installNativePrebuild(args(p, project))).toMatchObject({ status: 'skipped', reason: 'error' });
  });
});
