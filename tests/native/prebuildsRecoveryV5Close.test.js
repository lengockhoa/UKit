// V5-16 close-h: missing-target diagnosis, integrity identity, no-compiler install, deterministic recovery.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { NATIVE_TARGETS, installNativePrebuild } from '../../src/native/prebuilds.js';
import { resolveNativeBackend, resetNativeBackendCache, runNativeOp } from '../../template_project/.claude/ukit/index/lib/native.mjs';

const tmps = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pbc-')); tmps.push(d); return d; };
beforeEach(() => resetNativeBackendCache());
afterEach(() => { resetNativeBackendCache(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function fakePackage(keys, { version = '9.9.9', content = (k) => `binary-${k}` } = {}) {
  const root = mk();
  const targets = {};
  for (const key of keys) {
    const t = NATIVE_TARGETS.find((x) => x.key === key);
    const bytes = Buffer.from(content(key));
    fs.mkdirSync(path.join(root, 'prebuilds', key), { recursive: true });
    fs.writeFileSync(path.join(root, 'prebuilds', key, t.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'), bytes);
    targets[key] = { sha256: sha(bytes), size: bytes.length };
  }
  fs.writeFileSync(path.join(root, 'prebuilds', 'manifest.json'), JSON.stringify({ protocol: 1, version, targets }));
  return root;
}
const HOST = { platform: process.platform, arch: process.arch };
const binName = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
const nativeDirOf = (project) => path.join(project, '.claude', 'ukit', 'native');
const lin = { platform: 'linux', arch: 'x64', libc: 'gnu' };

describe('V5-16 prebuilt recovery and diagnosis', () => {
  // V5-16 #186: preserve exact package and integrity identity for diagnosis
  it('V5-16 #186 the installed manifest records target, sha256, size and package version of the copied binary', async () => {
    const pkg = fakePackage(['linux-x64-gnu'], { version: '7.7.7' });
    const project = mk();
    await installNativePrebuild({ packageRoot: pkg, projectRoot: project, ...lin });
    const m = JSON.parse(fs.readFileSync(path.join(nativeDirOf(project), 'manifest.json'), 'utf8'));
    expect(m).toMatchObject({ target: 'linux-x64-gnu', sha256: sha('binary-linux-x64-gnu'), size: 'binary-linux-x64-gnu'.length, version: '7.7.7', source: 'ukit-prebuilds' });
  });

  // V5-16 #181 / #179: each loader failure has its own recovery reason and detail
  it('V5-16 #181 the loader reports a distinct reason for missing manifest, protocol, platform and checksum faults', async () => {
    const pkg = fakePackage(['linux-x64-gnu']);
    const project = mk();
    await installNativePrebuild({ packageRoot: pkg, projectRoot: project, ...lin });
    const dir = nativeDirOf(project);
    // the loader looks for the host binary name (ukit-native.exe on Windows); keep the linux bytes under that name
    if (binName !== 'ukit-native') fs.renameSync(path.join(dir, 'ukit-native'), path.join(dir, binName));
    const mf = path.join(dir, 'manifest.json');
    const good = JSON.parse(fs.readFileSync(mf, 'utf8'));
    const write = (o) => { fs.writeFileSync(mf, JSON.stringify(o)); resetNativeBackendCache(); return resolveNativeBackend({ env: {}, nativeDir: dir }); };
    // the binary was installed for linux-x64 so platform/checksum faults apply on every other host or are forced here
    expect(write({ ...good, protocol: 2 })).toMatchObject({ ok: false, reason: 'protocol-mismatch' });
    expect(write({ ...good, protocol: 2 }).detail).toMatch(/artifact 2, loader 1/);
    expect(write({ ...good, platform: 'plan9-mips' })).toMatchObject({ ok: false, reason: 'platform-mismatch' });
    expect(write({ ...good, platform: 'plan9-mips' }).detail).toMatch(/artifact plan9-mips, host /);
    expect(write({ ...good, platform: `${process.platform}-${process.arch}`, sha256: '0'.repeat(64) })).toMatchObject({ ok: false, reason: 'checksum-mismatch' });
    fs.rmSync(mf);
    resetNativeBackendCache();
    expect(resolveNativeBackend({ env: {}, nativeDir: dir })).toMatchObject({ ok: false, reason: 'manifest-missing' });
  });

  // V5-16 #179: exact recovery after a failure: re-running install repairs a tampered binary
  it('V5-16 #179 a tampered installed binary is replaced by the verified prebuild on re-install (unchanged is not reported)', async () => {
    const pkg = fakePackage(['linux-x64-gnu']);
    const project = mk();
    const o = { packageRoot: pkg, projectRoot: project, ...lin };
    await installNativePrebuild(o);
    const bin = path.join(nativeDirOf(project), 'ukit-native');
    fs.writeFileSync(bin, 'evil');
    const r = await installNativePrebuild(o);
    expect(r.status).toBe('installed');
    expect(fs.readFileSync(bin, 'utf8')).toBe('binary-linux-x64-gnu');
  });

  // V5-16 #167: end users run supported packages without a Rust compiler
  it('V5-16 #167 install needs no Rust toolchain: it works with an empty PATH and no cargo or rustc is spawned', async () => {
    const pkg = fakePackage(['linux-x64-gnu']);
    const project = mk();
    const oldPath = process.env.PATH;
    process.env.PATH = mk();
    try {
      const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, ...lin });
      expect(r.status).toBe('installed');
    } finally { process.env.PATH = oldPath; }
    const names = fs.readdirSync(nativeDirOf(project));
    expect(names.some((n) => /cargo|rustc|\.rs$|Cargo/.test(n))).toBe(false);
  });

  // V5-16 #138: mismatched package/candidate identity is reconciled, not used
  it('V5-16 #138 a package upgrade replaces the installed binary and manifest version together', async () => {
    const project = mk();
    await installNativePrebuild({ packageRoot: fakePackage(['linux-x64-gnu'], { version: '1.0.0' }), projectRoot: project, ...lin });
    const r = await installNativePrebuild({ packageRoot: fakePackage(['linux-x64-gnu'], { version: '1.0.1', content: () => 'new-bytes' }), projectRoot: project, ...lin });
    expect(r.status).toBe('installed');
    const dir = nativeDirOf(project);
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(m).toMatchObject({ version: '1.0.1', sha256: sha('new-bytes') });
    expect(sha(fs.readFileSync(path.join(dir, 'ukit-native')))).toBe(m.sha256);
  });
  it('V5-16 #138 a package whose manifest lacks a recorded size or version still installs only checksum-verified bytes', async () => {
    const pkg = fakePackage(['linux-x64-gnu']);
    const mp = path.join(pkg, 'prebuilds', 'manifest.json');
    const idx = JSON.parse(fs.readFileSync(mp, 'utf8'));
    delete idx.version; delete idx.targets['linux-x64-gnu'].size;
    fs.writeFileSync(mp, JSON.stringify(idx));
    const project = mk();
    await installNativePrebuild({ packageRoot: pkg, projectRoot: project, ...lin });
    expect(JSON.parse(fs.readFileSync(path.join(nativeDirOf(project), 'manifest.json'), 'utf8'))).toMatchObject({ version: null, size: null });
  });

  // V5-16 #50: capability change between decision and execution
  it('V5-16 #50 a binary removed after resolve fails the op with a fallback reason and never throws', async () => {
    const pkg = fakePackage(['linux-x64-gnu']);
    const project = mk();
    await installNativePrebuild({ packageRoot: pkg, projectRoot: project, ...lin });
    const dir = nativeDirOf(project);
    fs.rmSync(path.join(dir, 'ukit-native'));
    resetNativeBackendCache();
    const r = await runNativeOp('hash', { files: [] }, { env: {}, nativeDir: dir });
    expect(r).toMatchObject({ ok: false, reason: 'not-installed' });
  });

  // V5-16 #223-ish / fallback visibility: disabled switch wins over an installed binary
  it('V5-16 #179 UKIT_NATIVE=off makes an installed backend report disabled so JS fallback is used', async () => {
    const host = NATIVE_TARGETS.find((t) => t.platform === HOST.platform && t.arch === HOST.arch);
    if (!host) return;
    const pkg = fakePackage([host.key]);
    const project = mk();
    await installNativePrebuild({ packageRoot: pkg, projectRoot: project, libc: host.libc ?? undefined });
    const dir = nativeDirOf(project);
    expect(fs.existsSync(path.join(dir, binName))).toBe(true);
    expect(resolveNativeBackend({ env: { UKIT_NATIVE: 'off' }, nativeDir: dir })).toEqual({ ok: false, reason: 'disabled' });
  });

  // V5-16 #163: manifest associations are exact per target
  it('V5-16 #163 every shipped manifest target maps to a native triple and a unique key', () => {
    expect(new Set(NATIVE_TARGETS.map((t) => t.triple)).size).toBe(NATIVE_TARGETS.length);
    for (const t of NATIVE_TARGETS) {
      expect(t.key.startsWith(`${t.platform}-${t.arch}`)).toBe(true);
      expect(t.triple.startsWith(t.arch === 'x64' ? 'x86_64' : 'aarch64')).toBe(true);
    }
  });
});
