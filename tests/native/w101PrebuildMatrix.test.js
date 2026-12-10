// @test-size medium
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { NATIVE_TARGETS, NATIVE_PROTOCOL, binaryNameFor, installNativePrebuild, prebuildKeyFor } from '../../src/native/prebuilds.js';

const pkgRoot = path.resolve(import.meta.dirname, '..', '..');
const pre = path.join(pkgRoot, 'prebuilds');
const manifest = JSON.parse(fs.readFileSync(path.join(pre, 'manifest.json'), 'utf8'));
const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'w101-pre-'));

describe('prebuilt artifact manifest associations', () => {
  // V5-16 #163
  it('V5-16 #163 manifest lists exactly the 8 supported targets with the matching triple', () => {
    expect(Object.keys(manifest.targets).sort()).toEqual(NATIVE_TARGETS.map((t) => t.key).sort());
    expect(manifest.protocol).toBe(NATIVE_PROTOCOL);
    for (const t of NATIVE_TARGETS) expect(manifest.targets[t.key].triple).toBe(t.triple);
  });

  // V5-16 #163
  it('V5-16 #163 every manifest sha256 and size equals the shipped binary bytes', () => {
    for (const t of NATIVE_TARGETS) {
      const file = path.join(pre, t.key, binaryNameFor(t.platform));
      const rec = manifest.targets[t.key];
      expect(sha(file), t.key).toBe(rec.sha256);
      expect(fs.statSync(file).size, t.key).toBe(rec.size);
    }
  });

  // V5-16 #163
  it('V5-16 #163 SHA256SUMS carries the same digest for the same relative path as the manifest', () => {
    const lines = fs.readFileSync(path.join(pre, 'SHA256SUMS'), 'utf8').trim().split('\n');
    expect(lines).toHaveLength(NATIVE_TARGETS.length);
    const map = new Map(lines.map((l) => { const [h, p] = l.split(/\s+/); return [p, h]; }));
    for (const t of NATIVE_TARGETS) {
      expect(map.get(`${t.key}/${binaryNameFor(t.platform)}`), t.key).toBe(manifest.targets[t.key].sha256);
    }
  });

  // V5-16 #163
  it('V5-16 #163 binary digests are distinct per target so no manifest entry points at another target artifact', () => {
    const digests = Object.values(manifest.targets).map((r) => r.sha256);
    expect(new Set(digests).size).toBe(digests.length);
  });
});

describe('prebuilt artifact selected through normal install', () => {
  for (const t of NATIVE_TARGETS) {
    // V5-16 #361
    it(`V5-16 #361 ${t.key} host receives its own artifact with the manifest digest`, async () => {
      const project = tmp();
      const r = await installNativePrebuild({ packageRoot: pkgRoot, projectRoot: project, platform: t.platform, arch: t.arch, libc: t.libc ?? undefined, env: {} });
      expect(r.status).toBe('installed');
      expect(r.key).toBe(t.key);
      const dest = path.join(project, '.claude', 'ukit', 'native', binaryNameFor(t.platform));
      expect(sha(dest)).toBe(manifest.targets[t.key].sha256);
      const installed = JSON.parse(fs.readFileSync(path.join(project, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
      expect(installed).toMatchObject({ target: t.key, platform: `${t.platform}-${t.arch}`, sha256: manifest.targets[t.key].sha256, protocol: 1 });
    });
  }

  // V5-16 #361
  it('V5-16 #361 linux selection splits on libc so a musl host never gets the glibc build', () => {
    expect(prebuildKeyFor({ platform: 'linux', arch: 'x64', libc: 'musl' })).toBe('linux-x64-musl');
    expect(prebuildKeyFor({ platform: 'linux', arch: 'x64', libc: 'gnu' })).toBe('linux-x64-gnu');
  });

  // V5-11 #127
  it('V5-11 #127 installing a prebuilt needs no compiler: succeeds with an empty PATH and no cargo or rustc', async () => {
    const project = tmp();
    const saved = process.env.PATH;
    process.env.PATH = '';
    try {
      const r = await installNativePrebuild({ packageRoot: pkgRoot, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu', env: { PATH: '' } });
      expect(r.status).toBe('installed');
    } finally { process.env.PATH = saved; }
  });

  // V5-16 #361
  it('V5-16 #361 a tampered shipped binary is refused with checksum-mismatch and nothing is installed', async () => {
    const pkg = tmp();
    fs.cpSync(pre, path.join(pkg, 'prebuilds'), { recursive: true });
    fs.appendFileSync(path.join(pkg, 'prebuilds', 'linux-x64-gnu', 'ukit-native'), 'x');
    const project = tmp();
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu', env: {} });
    expect(r).toMatchObject({ status: 'skipped', reason: 'checksum-mismatch', key: 'linux-x64-gnu' });
    expect(fs.existsSync(path.join(project, '.claude'))).toBe(false);
  });
});
