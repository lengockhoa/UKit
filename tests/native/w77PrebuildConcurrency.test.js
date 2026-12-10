// V5-11 wave-7 (agent 7): concurrent and repeated runtime installs, platform/libc selection, hand-off shape.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { NATIVE_TARGETS, prebuildKeyFor, detectLibc, installNativePrebuild, binaryNameFor } from '../../src/native/prebuilds.js';

const tmps = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w77pb-')); tmps.push(d); return d; };
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function fakePackage(keys, { version = '9.9.9', payload = (k) => `binary-${k}` } = {}) {
  const root = mk();
  const targets = {};
  for (const key of keys) {
    const t = NATIVE_TARGETS.find((x) => x.key === key);
    const bytes = Buffer.from(payload(key));
    fs.mkdirSync(path.join(root, 'prebuilds', key), { recursive: true });
    fs.writeFileSync(path.join(root, 'prebuilds', key, binaryNameFor(t.platform)), bytes);
    targets[key] = { sha256: sha(bytes), size: bytes.length };
  }
  fs.writeFileSync(path.join(root, 'prebuilds', 'manifest.json'), JSON.stringify({ protocol: 1, version, targets }));
  return root;
}
const nativeDir = (project) => path.join(project, '.claude', 'ukit', 'native');

describe('V5-11 package contents and installed adapters under concurrent access', () => {
  // V5-11 #136
  it('V5-11 #136 many concurrent installs into one project all succeed and leave one verified binary and no temp file', async () => {
    const pkg = fakePackage(['linux-x64-gnu'], { payload: () => 'x'.repeat(400_000) });
    const project = mk();
    const results = await Promise.all(Array.from({ length: 12 }, () => installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'linux', arch: 'x64', libc: 'gnu', env: {} })));
    for (const r of results) expect(['installed', 'unchanged']).toContain(r.status);
    expect(results.filter((r) => r.status === 'skipped')).toEqual([]);
    expect(fs.readdirSync(nativeDir(project)).sort()).toEqual(['manifest.json', 'ukit-native']);
    expect(sha(fs.readFileSync(path.join(nativeDir(project), 'ukit-native')))).toBe(sha(Buffer.from('x'.repeat(400_000))));
  });
});

describe('V5-11 what invalidates the active runtime', () => {
  // V5-11 #137
  it('V5-11 #137 a changed candidate replaces the installed binary and manifest, an identical one stays unchanged, a tampered one is refused', async () => {
    const project = mk();
    const args = { projectRoot: project, platform: 'darwin', arch: 'arm64', env: {} };
    const v1 = fakePackage(['darwin-arm64'], { version: '1.0.0', payload: () => 'one' });
    const v2 = fakePackage(['darwin-arm64'], { version: '2.0.0', payload: () => 'two' });
    expect((await installNativePrebuild({ packageRoot: v1, ...args })).status).toBe('installed');
    expect((await installNativePrebuild({ packageRoot: v1, ...args })).status).toBe('unchanged');
    expect((await installNativePrebuild({ packageRoot: v2, ...args })).status).toBe('installed');
    const bin = path.join(nativeDir(project), 'ukit-native');
    expect(fs.readFileSync(bin, 'utf8')).toBe('two');
    expect(JSON.parse(fs.readFileSync(path.join(nativeDir(project), 'manifest.json'), 'utf8'))).toMatchObject({ version: '2.0.0', sha256: sha(Buffer.from('two')) });
    fs.writeFileSync(path.join(v2, 'prebuilds', 'darwin-arm64', 'ukit-native'), 'evil');
    const bad = await installNativePrebuild({ packageRoot: v2, ...args });
    expect(bad).toMatchObject({ status: 'skipped', reason: 'checksum-mismatch', key: 'darwin-arm64' });
    expect(fs.readFileSync(bin, 'utf8')).toBe('two');
  });

  // V5-11 #137 environment change
  it('V5-11 #137 turning the runtime off by environment skips the install and writes nothing', async () => {
    const project = mk();
    const pkg = fakePackage(['darwin-arm64']);
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'darwin', arch: 'arm64', env: { UKIT_NATIVE: 'off' } });
    expect(r).toMatchObject({ status: 'skipped', reason: 'disabled', files: [] });
    expect(fs.existsSync(nativeDir(project))).toBe(false);
  });
});

describe('V5-11 platform, architecture and libc selection', () => {
  // V5-11 #126
  it('V5-11 #126 a failing libc probe falls back to gnu and the glibc report decides gnu versus musl for the key', () => {
    const broken = { get header() { throw new Error('no report'); } };
    expect(detectLibc('linux', broken)).toBe('gnu');
    expect(prebuildKeyFor({ platform: 'linux', arch: 'x64', libc: detectLibc('linux', { header: { glibcVersionRuntime: '2.39' } }) })).toBe('linux-x64-gnu');
    expect(prebuildKeyFor({ platform: 'linux', arch: 'arm64', libc: detectLibc('linux', { header: {} }) })).toBe('linux-arm64-musl');
  });

  // V5-11 #126
  it('V5-11 #126 a gnu host never receives the musl binary of the same architecture and vice versa', async () => {
    const pkg = fakePackage(['linux-x64-gnu', 'linux-x64-musl']);
    for (const libc of ['gnu', 'musl']) {
      const project = mk();
      const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'linux', arch: 'x64', libc, env: {} });
      expect(r.key).toBe(`linux-x64-${libc}`);
      expect(fs.readFileSync(path.join(nativeDir(project), 'ukit-native'), 'utf8')).toBe(`binary-linux-x64-${libc}`);
    }
  });

  // V5-11 #126
  it('V5-11 #126 the real host key matches the running architecture triple', () => {
    const key = prebuildKeyFor();
    if (!key) return;
    const target = NATIVE_TARGETS.find((t) => t.key === key);
    expect(target.platform).toBe(process.platform);
    expect(target.arch).toBe(process.arch);
    expect(target.triple.startsWith(process.arch === 'x64' ? 'x86_64' : 'aarch64')).toBe(true);
  });
});

describe('V5-11 hand-off of a verified result or precise prerequisite', () => {
  // V5-11 #139
  it('V5-11 #139 a verified install hands the next caller exactly the files it wrote and a skip names the reason, key and missing prerequisite', async () => {
    const project = mk();
    const pkg = fakePackage(['darwin-arm64']);
    const ok = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, platform: 'darwin', arch: 'arm64', env: {} });
    expect(ok.files.map((f) => path.relative(project, f).split(path.sep).join('/'))).toEqual(['.claude/ukit/native/ukit-native', '.claude/ukit/native/manifest.json']);
    expect(ok.files.every((f) => fs.existsSync(f))).toBe(true);
    const missing = await installNativePrebuild({ packageRoot: pkg, projectRoot: mk(), platform: 'linux', arch: 'x64', libc: 'gnu', env: {} });
    expect(missing).toEqual({ status: 'skipped', reason: 'prebuild-missing', key: 'linux-x64-gnu', files: [] });
    const nopkg = await installNativePrebuild({ packageRoot: path.join(pkg, 'nope'), projectRoot: mk(), platform: 'darwin', arch: 'arm64', env: {} });
    expect(nopkg.reason).toBe('package-root-invalid');
    expect(nopkg.detail).toMatch(/does not exist/);
  });
});
