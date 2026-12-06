// Native prebuild layout, platform-key mapping, install copy, loader fallback reasons.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { NATIVE_TARGETS, prebuildKeyFor, detectLibc, installNativePrebuild } from '../../src/native/prebuilds.js';
import { resolveNativeBackend, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';

const tmps = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pb-')); tmps.push(d); return d; };
afterEach(() => { resetNativeBackendCache(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
beforeEach(() => resetNativeBackendCache());

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function fakePackage(keys, { protocol = 1, tamper = null } = {}) {
  const root = mk();
  const targets = {};
  for (const key of keys) {
    const t = NATIVE_TARGETS.find((x) => x.key === key);
    const name = t.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
    const bytes = Buffer.from(`binary-${key}`);
    fs.mkdirSync(path.join(root, 'prebuilds', key), { recursive: true });
    fs.writeFileSync(path.join(root, 'prebuilds', key, name), tamper === key ? Buffer.from('tampered') : bytes);
    targets[key] = { sha256: sha(bytes), size: bytes.length };
  }
  fs.writeFileSync(path.join(root, 'prebuilds', 'manifest.json'), JSON.stringify({ protocol, version: '9.9.9', targets }));
  return root;
}

describe('platform key mapping', () => {
  it('declares exactly the 8 targets with unique keys', () => {
    expect(NATIVE_TARGETS.map((t) => t.key).sort()).toEqual([
      'darwin-arm64', 'darwin-x64', 'linux-arm64-gnu', 'linux-arm64-musl', 'linux-x64-gnu', 'linux-x64-musl', 'win32-arm64', 'win32-x64',
    ]);
  });
  it.each([
    ['darwin', 'arm64', undefined, 'darwin-arm64'],
    ['darwin', 'x64', undefined, 'darwin-x64'],
    ['win32', 'x64', undefined, 'win32-x64'],
    ['win32', 'arm64', undefined, 'win32-arm64'],
    ['linux', 'x64', 'gnu', 'linux-x64-gnu'],
    ['linux', 'x64', 'musl', 'linux-x64-musl'],
    ['linux', 'arm64', 'gnu', 'linux-arm64-gnu'],
    ['linux', 'arm64', 'musl', 'linux-arm64-musl'],
    ['linux', 'ia32', 'gnu', null],
    ['freebsd', 'x64', undefined, null],
  ])('%s/%s/%s -> %s', (platform, arch, libc, expected) => {
    expect(prebuildKeyFor({ platform, arch, libc })).toBe(expected);
  });
  it('detects libc from the node report (glibc present => gnu, absent => musl, non-linux => null)', () => {
    expect(detectLibc('linux', { header: { glibcVersionRuntime: '2.35' } })).toBe('gnu');
    expect(detectLibc('linux', { header: {} })).toBe('musl');
    expect(detectLibc('darwin', { header: {} })).toBeNull();
  });
});

describe('installNativePrebuild', () => {
  it('copies exactly one binary + a manifest the loader accepts', async () => {
    const pkg = fakePackage(['darwin-arm64', 'linux-x64-musl', 'win32-x64']);
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: process.platform, arch: process.arch, libc: undefined });
    const key = prebuildKeyFor();
    if (!['darwin-arm64', 'linux-x64-musl', 'win32-x64'].includes(key)) {
      expect(r.status).toBe('skipped');
      return;
    }
    expect(r.status).toBe('installed');
    const dir = path.join(project, '.claude', 'ukit', 'native');
    expect(fs.readdirSync(dir).sort()).toEqual([process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native', 'manifest.json'].sort());
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest).toMatchObject({ protocol: 1, platform: `${process.platform}-${process.arch}`, target: key });
    expect(resolveNativeBackend({ env: {}, nativeDir: dir })).toMatchObject({ ok: true, source: 'installed' });
  });

  it('installs the musl binary only for a musl host (explicit key, manifest platform is the node key)', async () => {
    const pkg = fakePackage(['linux-x64-gnu', 'linux-x64-musl']);
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'musl' });
    expect(r).toMatchObject({ status: 'installed', key: 'linux-x64-musl' });
    const dir = path.join(project, '.claude', 'ukit', 'native');
    expect(fs.readFileSync(path.join(dir, 'ukit-native'), 'utf8')).toBe('binary-linux-x64-musl');
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')).platform).toBe('linux-x64');
    expect(fs.readdirSync(dir)).toHaveLength(2);
  });

  it('is idempotent: second run reports unchanged', async () => {
    const pkg = fakePackage(['linux-x64-gnu']);
    const project = mk();
    const o = { packageRoot: pkg, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu' };
    expect((await installNativePrebuild(o)).status).toBe('installed');
    expect((await installNativePrebuild(o)).status).toBe('unchanged');
  });

  it('missing prebuild for the platform => skipped, nothing written', async () => {
    const pkg = fakePackage(['darwin-arm64']);
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'win32', arch: 'arm64' });
    expect(r).toMatchObject({ status: 'skipped', reason: 'prebuild-missing', key: 'win32-arm64' });
    expect(fs.existsSync(path.join(project, '.claude'))).toBe(false);
  });

  it('unsupported platform and absent prebuilds dir => skipped without throwing', async () => {
    const project = mk();
    expect((await installNativePrebuild({ packageRoot: mk(), projectRoot: project, platform: 'freebsd', arch: 'x64' })).reason).toBe('unsupported-platform');
    expect((await installNativePrebuild({ packageRoot: mk(), projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu' })).reason).toBe('prebuild-missing');
  });

  it('missing or invalid packageRoot => specific reason code with an English detail', async () => {
    const project = mk();
    const missing = await installNativePrebuild({ projectRoot: project, platform: 'darwin', arch: 'arm64' });
    expect(missing).toMatchObject({ status: 'skipped', reason: 'package-root-missing' });
    expect(missing.detail).toMatch(/packageRoot was not provided/);
    const gone = await installNativePrebuild({ packageRoot: path.join(mk(), 'nope'), projectRoot: project, platform: 'darwin', arch: 'arm64' });
    expect(gone).toMatchObject({ status: 'skipped', reason: 'package-root-invalid', key: 'darwin-arm64' });
    expect(gone.detail).toMatch(/does not exist/);
    const file = path.join(mk(), 'f.txt');
    fs.writeFileSync(file, 'x');
    const notDir = await installNativePrebuild({ packageRoot: file, projectRoot: project, platform: 'darwin', arch: 'arm64' });
    expect(notDir).toMatchObject({ reason: 'package-root-invalid' });
    expect(notDir.detail).toMatch(/not a directory/);
    expect(fs.existsSync(path.join(project, '.claude'))).toBe(false);
  });

  it('checksum mismatch in the package => skipped, nothing copied', async () => {
    const pkg = fakePackage(['linux-x64-gnu'], { tamper: 'linux-x64-gnu' });
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu' });
    expect(r).toMatchObject({ status: 'skipped', reason: 'checksum-mismatch' });
    expect(fs.existsSync(path.join(project, '.claude'))).toBe(false);
  });

  it('protocol mismatch and UKIT_NATIVE=0 => skipped', async () => {
    const project = mk();
    const bad = fakePackage(['linux-x64-gnu'], { protocol: 2 });
    expect((await installNativePrebuild({ packageRoot: bad, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu' })).reason).toBe('protocol-mismatch');
    const ok = fakePackage(['linux-x64-gnu']);
    expect((await installNativePrebuild({ packageRoot: ok, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu', env: { UKIT_NATIVE: '0' } })).reason).toBe('disabled');
  });

  it('dryRun writes nothing', async () => {
    const pkg = fakePackage(['linux-x64-gnu']);
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu', dryRun: true });
    expect(r.status).toBe('installed');
    expect(fs.existsSync(path.join(project, '.claude'))).toBe(false);
  });
});

describe('loader fallback with installed artifacts', () => {
  it('post-install tampering => checksum-mismatch (JS fallback reason)', async () => {
    const host = prebuildKeyFor();
    if (!host) return;
    const t = NATIVE_TARGETS.find((x) => x.key === host);
    const pkg = fakePackage([host]);
    const project = mk();
    await installNativePrebuild({ packageRoot: pkg, projectRoot: project });
    const dir = path.join(project, '.claude', 'ukit', 'native');
    fs.writeFileSync(path.join(dir, t.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'), 'evil');
    expect(resolveNativeBackend({ env: {}, nativeDir: dir })).toMatchObject({ ok: false, reason: 'checksum-mismatch' });
  });
  it('nothing installed => not-installed', () => {
    expect(resolveNativeBackend({ env: {}, nativeDir: path.join(mk(), 'native') })).toMatchObject({ ok: false, reason: 'not-installed' });
  });
});

describe('shipped prebuilds parity', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'prebuilds', 'manifest.json'), 'utf8'));
  it('manifest lists all targets and its version equals package.json', () => {
    expect(Object.keys(manifest.targets).sort()).toEqual(NATIVE_TARGETS.map((t) => t.key).sort());
    expect(manifest.version).toBe(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version);
  });
  it.each(NATIVE_TARGETS.map((t) => [t.key, t]))('%s artifact hash and size match the manifest', (key, t) => {
    const bin = fs.readFileSync(path.join(root, 'prebuilds', key, t.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'));
    expect(sha(bin)).toBe(manifest.targets[key].sha256);
    expect(bin.length).toBe(manifest.targets[key].size);
  });
});
