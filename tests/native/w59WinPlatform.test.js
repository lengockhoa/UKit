// @test-size medium
// V5-16 platform differences exercised on the REAL host (runs in CI "Native gates" on Windows, macOS and Linux):
// cargo --manifest-path from host-separator paths, the shipped prebuild for THIS host installed and executed through the
// loader, and per-host diagnostics for a wrong-platform artifact. Assertions branch on process.platform where Windows
// legitimately differs (.exe name, path separator).
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NATIVE_TARGETS, prebuildKeyFor, binaryNameFor, installNativePrebuild } from '../../src/native/prebuilds.js';
import { resolveNativeBackend, resetNativeBackendCache, runNativeOp, nativePlatformKey, NATIVE_BINARY_NAME } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { deriveCargoCommands } from '../../template_project/.claude/ukit/index/verification-plan.mjs';

const REPO = path.resolve('.');
const tmps = [];
const mk = (prefix = 'w59-plat-') => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))); tmps.push(d); return d; };
beforeEach(() => resetNativeBackendCache());
afterEach(() => { resetNativeBackendCache(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const write = (root, rel, body) => { const f = path.join(root, ...rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); return f; };
const hostKey = prebuildKeyFor();
const shipped = JSON.parse(fs.readFileSync(path.join(REPO, 'prebuilds', 'manifest.json'), 'utf8'));

describe('V5-16 platform differences on the real host', () => {
  // V5-16 #072
  it('V5-16 #072 cargo manifest paths built from host-separator paths are forward-slash on every OS', async () => {
    const root = mk();
    write(root, 'tools/my crate/Cargo.toml', '[package]\nname = "nested"\nversion = "0.1.0"\n[features]\nfast = []\n');
    write(root, 'tools/my crate/src/lib.rs', '#[cfg(feature = "fast")]\npub fn f() {}\n');
    write(root, 'tools/my crate/src/util.rs', 'pub fn g() {}\n');
    // Targets as the host reports them: backslashes on win32, slashes elsewhere. A spaced path is single-quoted
    // (S35 audit, 2b66b1f1): plan commands are run by Bash on Claude Code/omp and PowerShell on Codex, both literal.
    const target = ['tools', 'my crate', 'src', 'util.rs'].join(path.sep);
    const r = await deriveCargoCommands({ rootDir: root, targets: [target], risky: true, rootManifest: false });
    expect(r.commands).toEqual(["cargo test -p nested --manifest-path 'tools/my crate/Cargo.toml' util"]);
    expect(r.fallbackCommands).toEqual(["cargo test --manifest-path 'tools/my crate/Cargo.toml'"]);
    for (const c of [...r.commands, ...r.fallbackCommands]) expect(c).not.toContain('\\');
    // Feature-gated run keeps the same manifest path form.
    const lib = await deriveCargoCommands({ rootDir: root, targets: [['tools', 'my crate', 'src', 'lib.rs'].join(path.sep)], rootManifest: false });
    expect(lib.commands).toContain("cargo test --features fast -p nested --manifest-path 'tools/my crate/Cargo.toml'");
  });

  // V5-16 #072
  it('V5-16 #072 a crate owned by the root workspace is selected by package from any host path', async () => {
    const root = mk();
    write(root, 'Cargo.toml', '[workspace]\nmembers = ["crates/*"]\n');
    write(root, 'crates/core/Cargo.toml', '[package]\nname = "core-x"\nversion = "0.1.0"\n');
    write(root, 'crates/core/tests/it.rs', '#[test]\nfn a() {}\n');
    const r = await deriveCargoCommands({ rootDir: root, targets: [['crates', 'core', 'tests', 'it.rs'].join(path.sep)] });
    expect(r.commands).toEqual(['cargo test -p core-x --test it']);
  });

  // V5-16 #133
  it('V5-16 #133 the shipped prebuild for this host installs under its per-OS name and answers the handshake', async () => {
    expect(hostKey).not.toBeNull();
    expect(shipped.targets[hostKey]).toBeTruthy();
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: REPO, projectRoot: project });
    expect(r).toMatchObject({ status: 'installed', key: hostKey });
    const dir = path.join(project, '.claude', 'ukit', 'native');
    const name = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
    expect(binaryNameFor(process.platform)).toBe(name); expect(NATIVE_BINARY_NAME).toBe(name);
    expect(fs.readdirSync(dir).sort()).toEqual([name, 'manifest.json'].sort());
    const backend = resolveNativeBackend({ env: {}, nativeDir: dir });
    expect(backend).toMatchObject({ ok: true, source: 'installed', bin: path.join(dir, name) });
    const hs = await runNativeOp('handshake', {}, { env: {}, nativeDir: dir, timeoutMs: 15_000 });
    expect(hs.ok).toBe(true);
    expect(Array.isArray(hs.value.capabilities)).toBe(true);
    expect(hs.value.capabilities).toContain('impact');
  }, 30_000);

  // V5-16 #194
  it('V5-16 #194 an artifact for another platform is refused with a diagnostic naming the real host key', async () => {
    const project = mk();
    await installNativePrebuild({ packageRoot: REPO, projectRoot: project });
    const dir = path.join(project, '.claude', 'ukit', 'native');
    const mf = path.join(dir, 'manifest.json');
    const other = process.platform === 'win32' ? 'linux-x64' : 'win32-x64';
    fs.writeFileSync(mf, JSON.stringify({ ...JSON.parse(fs.readFileSync(mf, 'utf8')), platform: other }));
    const r = resolveNativeBackend({ env: {}, nativeDir: dir });
    expect(r).toEqual({ ok: false, reason: 'platform-mismatch', detail: `artifact ${other}, host ${process.platform}-${process.arch}` });
    expect(nativePlatformKey()).toBe(`${process.platform}-${process.arch}`);
  });

  // V5-16 #194
  it('V5-16 #194 operator recovery: a tampered installed binary is refused, reinstall restores a working backend', async () => {
    const project = mk();
    await installNativePrebuild({ packageRoot: REPO, projectRoot: project });
    const dir = path.join(project, '.claude', 'ukit', 'native');
    const bin = path.join(dir, NATIVE_BINARY_NAME);
    fs.appendFileSync(bin, Buffer.from('x'));
    expect(resolveNativeBackend({ env: {}, nativeDir: dir })).toEqual({ ok: false, reason: 'checksum-mismatch' });
    resetNativeBackendCache();
    // Replacing a binary on win32 needs the old one closed: nothing holds it here, rename-over must succeed on every OS.
    expect((await installNativePrebuild({ packageRoot: REPO, projectRoot: project })).status).toBe('installed');
    expect(resolveNativeBackend({ env: {}, nativeDir: dir })).toMatchObject({ ok: true });
    expect(fs.readdirSync(dir).filter((n) => n.endsWith('.ukit-tmp'))).toEqual([]);
  });

  // V5-16 #226
  it('V5-16 #226 every supported platform key ships a binary that matches the published checksum', () => {
    const keys = NATIVE_TARGETS.map((t) => t.key).sort();
    expect(Object.keys(shipped.targets).sort()).toEqual(keys);
    for (const t of NATIVE_TARGETS) {
      const f = path.join(REPO, 'prebuilds', t.key, binaryNameFor(t.platform));
      const bytes = fs.readFileSync(f);
      expect(bytes.length).toBe(shipped.targets[t.key].size);
      expect(crypto.createHash('sha256').update(bytes).digest('hex')).toBe(shipped.targets[t.key].sha256);
    }
    expect(keys).toContain(hostKey); // the host this test runs on is a covered cell
  });

  // V5-16 #367
  it('V5-16 #367 a host outside the matrix is reported as unsupported, never given a binary', async () => {
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: REPO, projectRoot: project, platform: 'freebsd', arch: 'x64' });
    expect(r).toMatchObject({ status: 'skipped', reason: 'unsupported-platform', key: null });
    expect(fs.existsSync(path.join(project, '.claude'))).toBe(false);
  });
});
