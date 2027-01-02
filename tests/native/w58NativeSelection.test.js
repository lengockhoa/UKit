// W5-8: native prebuild selection, installed-caller reachability, truthful wrong-platform diagnosis.
// Drives the real shipped host prebuild (skips cleanly on hosts without one).
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { NATIVE_TARGETS, installNativePrebuild, prebuildKeyFor, binaryNameFor } from '../../src/native/prebuilds.js';
import {
  resolveNativeBackend, resetNativeBackendCache, runNativeOp, getLastNativeStatus,
  getNativeCapabilities, describeNativeCapability,
} from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { discoverProjectFiles } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const HOST_KEY = prebuildKeyFor();
const EXE = binaryNameFor(process.platform);
const PKG_MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, 'prebuilds', 'manifest.json'), 'utf8'));
const hostArtifact = HOST_KEY ? path.join(REPO, 'prebuilds', HOST_KEY, EXE) : null;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const hasHost = Boolean(hostArtifact && fs.existsSync(hostArtifact)
  && sha(fs.readFileSync(hostArtifact)) === PKG_MANIFEST.targets?.[HOST_KEY]?.sha256);

const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w58n-'))); tmps.push(d); return d; };
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
beforeEach(() => resetNativeBackendCache());
afterEach(() => {
  for (const [k, v] of [['UKIT_NATIVE', saved.n], ['UKIT_NATIVE_BIN', saved.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetNativeBackendCache();
  vi.restoreAllMocks();
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});
const nativeDirOf = (project) => path.join(project, '.claude', 'ukit', 'native');

function fakePackage(keys, { version = '9.9.9' } = {}) {
  const root = mk();
  const targets = {};
  for (const key of keys) {
    const t = NATIVE_TARGETS.find((x) => x.key === key);
    const bytes = Buffer.from(`binary-${key}`);
    fs.mkdirSync(path.join(root, 'prebuilds', key), { recursive: true });
    fs.writeFileSync(path.join(root, 'prebuilds', key, binaryNameFor(t.platform)), bytes);
    targets[key] = { sha256: sha(bytes), size: bytes.length };
  }
  fs.writeFileSync(path.join(root, 'prebuilds', 'manifest.json'), JSON.stringify({ protocol: 1, version, targets }));
  return root;
}
async function installReal() {
  const project = mk();
  const r = await installNativePrebuild({ packageRoot: REPO, projectRoot: project, env: {} });
  return { project, r, dir: nativeDirOf(project) };
}

describe('V5-16 support policy and explicit platform boundaries', () => {
  // V5-16 #162
  it('V5-16 #162 every declared target round-trips through host detection and nothing outside the policy gets a key', () => {
    for (const t of NATIVE_TARGETS) {
      expect(prebuildKeyFor({ platform: t.platform, arch: t.arch, libc: t.libc ?? undefined })).toBe(t.key);
    }
    for (const [platform, arch] of [['freebsd', 'x64'], ['linux', 'ia32'], ['win32', 'ia32'], ['darwin', 'ppc64'], ['android', 'arm64']]) {
      expect(prebuildKeyFor({ platform, arch, libc: 'gnu' })).toBeNull();
    }
    // the shipped prebuilds directory holds exactly the policy targets
    const dirs = fs.readdirSync(path.join(REPO, 'prebuilds'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
    expect(dirs).toEqual(NATIVE_TARGETS.map((t) => t.key).sort());
  });

  // V5-16 #390
  it('V5-16 #390 unsupported hosts are refused as unsupported-platform and supported hosts without an artifact name their key', async () => {
    const pkg = fakePackage(['linux-x64-gnu']);
    for (const host of [{ platform: 'freebsd', arch: 'x64' }, { platform: 'linux', arch: 'ia32', libc: 'gnu' }, { platform: 'win32', arch: 'ia32' }]) {
      const project = mk();
      const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, env: {}, ...host });
      expect(r).toMatchObject({ status: 'skipped', reason: 'unsupported-platform', key: null });
      expect(fs.existsSync(path.join(project, '.claude'))).toBe(false);
    }
    for (const t of NATIVE_TARGETS.filter((x) => x.key !== 'linux-x64-gnu')) {
      const project = mk();
      const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, env: {}, platform: t.platform, arch: t.arch, libc: t.libc ?? undefined });
      expect(r).toMatchObject({ status: 'skipped', reason: 'prebuild-missing', key: t.key });
      expect(fs.existsSync(path.join(project, '.claude'))).toBe(false);
    }
  });

  // V5-16 #396
  it('V5-16 #396 the selector honours toggle spellings and libc variation without crossing to another target', async () => {
    const pkg = fakePackage(['linux-x64-gnu', 'linux-x64-musl']);
    for (const v of ['0', 'off', 'false', ' FALSE ']) {
      const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: mk(), env: { UKIT_NATIVE: v }, platform: 'linux', arch: 'x64', libc: 'gnu' });
      expect(r.reason).toBe('disabled');
    }
    for (const [libc, key] of [['gnu', 'linux-x64-gnu'], ['musl', 'linux-x64-musl']]) {
      const project = mk();
      const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, env: { UKIT_NATIVE: '1' }, platform: 'linux', arch: 'x64', libc });
      expect(r).toMatchObject({ status: 'installed', key });
      expect(fs.readFileSync(path.join(nativeDirOf(project), 'ukit-native'), 'utf8')).toBe(`binary-${key}`);
    }
  });

  // V5-16 #183
  it('V5-16 #183 a symlinked .claude parent is refused instead of writing the binary through the link', async () => {
    const pkg = fakePackage(['linux-x64-gnu']);
    const project = mk();
    const outside = mk();
    fs.symlinkSync(outside, path.join(project, '.claude'));
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, env: {}, platform: 'linux', arch: 'x64', libc: 'gnu' });
    expect(r).toMatchObject({ status: 'skipped', reason: 'symlinked-parent', key: 'linux-x64-gnu' });
    expect(fs.readdirSync(outside)).toEqual([]);
  });
});

describe.skipIf(!hasHost)('V5-16 real host prebuild selection and CLI use', () => {
  // V5-16 #364
  it('V5-16 #364 the selected binary is the host target, byte-identical to the package artifact, and reports a matching arch', async () => {
    const { r, dir } = await installReal();
    expect(r).toMatchObject({ status: 'installed', key: HOST_KEY });
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest).toMatchObject({ target: HOST_KEY, platform: `${process.platform}-${process.arch}`, version: PKG_MANIFEST.version, source: 'ukit-prebuilds' });
    expect(sha(fs.readFileSync(path.join(dir, EXE)))).toBe(PKG_MANIFEST.targets[HOST_KEY].sha256);
    const backend = resolveNativeBackend({ env: {}, nativeDir: dir });
    expect(backend).toMatchObject({ ok: true, source: 'installed', bin: path.join(dir, EXE) });
    const hs = await runNativeOp('handshake', {}, { env: {}, nativeDir: dir });
    const triple = NATIVE_TARGETS.find((t) => t.key === HOST_KEY).triple;
    expect(hs.ok).toBe(true);
    expect(hs.value.target.split('-')[0]).toBe(triple.split('-')[0]);
  });

  // V5-16 #365 #343
  it('V5-16 #365 #343 the installed artifact answers an ordinary hash request with real digests and the status names the native path', async () => {
    const { dir } = await installReal();
    const root = mk();
    fs.writeFileSync(path.join(root, 'a.txt'), 'alpha\n');
    fs.writeFileSync(path.join(root, 'b.js'), 'export const b = 1;\n');
    const res = await runNativeOp('hash', { root, files: ['a.txt', 'b.js'], maxBytes: 1024 }, { env: {}, nativeDir: dir });
    expect(res.ok).toBe(true);
    expect(res.value.files.map((f) => [f.path, f.sha256])).toEqual([
      ['a.txt', sha('alpha\n')], ['b.js', sha('export const b = 1;\n')],
    ]);
    expect(getLastNativeStatus()).toMatchObject({ op: 'hash', backend: 'native', source: 'installed' });
  });

  // V5-16 #126 #345
  it('V5-16 #126 #345 malformed, unknown and path-escaping requests are rejected with typed codes and do not disable the backend', async () => {
    const { dir } = await installReal();
    const o = { env: {}, nativeDir: dir };
    expect(await runNativeOp('bogus', {}, o)).toMatchObject({ ok: false, reason: 'unknown-op' });
    expect(await runNativeOp('hash', { root: mk(), files: 'not-a-list' }, o)).toMatchObject({ ok: false, reason: 'bad-request' });
    const esc = await runNativeOp('hash', { root: mk(), files: ['../../etc/passwd'] }, o);
    expect(esc.ok).toBe(true);
    expect(esc.value.files[0]).toMatchObject({ reason: 'invalid-path', sha256: null });
    // request-level rejections never latch the process into JS fallback
    expect(resolveNativeBackend(o)).toMatchObject({ ok: true });
    expect((await runNativeOp('handshake', {}, o)).ok).toBe(true);
  });

  // V5-16 #340 #135
  it('V5-16 #340 #135 discovery through the installed artifact yields the same records the JS backend produces', async () => {
    const { dir } = await installReal();
    const root = mk();
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'x.js'), 'export const x = 1;\n');
    fs.writeFileSync(path.join(root, 'src', 'y.ts'), 'export const y: number = 2;\n');
    fs.writeFileSync(path.join(root, 'README.md'), '# r\n');
    const norm = (files) => files.map((f) => [path.relative(root, f.absolutePath).split(path.sep).join('/'), f.size, f.sha256]).sort((a, b) => a[0].localeCompare(b[0]));
    process.env.UKIT_NATIVE = '';
    process.env.UKIT_NATIVE_BIN = path.join(dir, EXE);
    resetNativeBackendCache();
    const native = norm(await discoverProjectFiles(root));
    expect(getLastNativeStatus()).toMatchObject({ backend: 'native', source: 'override' });
    process.env.UKIT_NATIVE = '0';
    resetNativeBackendCache();
    const js = norm(await discoverProjectFiles(root));
    expect(getLastNativeStatus()).toMatchObject({ backend: 'js', reason: 'disabled' });
    expect(native).toEqual(js);
    expect(native.find((r) => r[0] === 'src/x.js')[2]).toBe(sha('export const x = 1;\n'));
  });

  // V5-16 #326 #140
  it('V5-16 #326 #140 an installed copy of the loader finds the project binary with no env override', async () => {
    const { project } = await installReal();
    const lib = path.join(project, '.claude', 'ukit', 'index', 'lib');
    fs.mkdirSync(lib, { recursive: true });
    for (const f of ['native.mjs', 'impact.mjs']) fs.copyFileSync(path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'lib', f), path.join(lib, f));
    fs.writeFileSync(path.join(project, 'note.txt'), 'hi\n');
    const script = path.join(mk(), 'probe.mjs');
    fs.writeFileSync(script, [
      `import { resolveNativeBackend, runNativeOp } from ${JSON.stringify(new URL(`file://${path.join(lib, 'native.mjs')}`).href)};`,
      'const b = resolveNativeBackend({ env: {} });',
      `const h = await runNativeOp('hash', { root: ${JSON.stringify(project)}, files: ['note.txt'] }, { env: {} });`,
      'console.log(JSON.stringify({ b, digest: h.ok ? h.value.files[0].sha256 : h.reason }));',
    ].join('\n'));
    const out = spawnSync(process.execPath, [script], { encoding: 'utf8', env: { PATH: path.dirname(process.execPath) } });
    expect(out.status).toBe(0);
    const parsed = JSON.parse(out.stdout.trim());
    expect(parsed.b).toMatchObject({ ok: true, source: 'installed', bin: path.join(nativeDirOf(project), EXE) });
    expect(parsed.digest).toBe(sha('hi\n'));
  });

  // V5-16 #363 #187
  it('V5-16 #363 #187 with no Rust toolchain reachable the real prebuild installs and answers a handshake', () => {
    const project = mk();
    const env = { PATH: path.dirname(process.execPath), HOME: mk() };
    expect(spawnSync('cargo', ['--version'], { env }).error?.code).toBe('ENOENT');
    expect(spawnSync('rustc', ['--version'], { env }).error?.code).toBe('ENOENT');
    const script = path.join(mk(), 'inst.mjs');
    const prebuildsUrl = new URL(`file://${path.join(REPO, 'src', 'native', 'prebuilds.js')}`).href;
    fs.writeFileSync(script, [
      `import { installNativePrebuild } from ${JSON.stringify(prebuildsUrl)};`,
      `const r = await installNativePrebuild({ packageRoot: ${JSON.stringify(REPO)}, projectRoot: ${JSON.stringify(project)} });`,
      'console.log(JSON.stringify(r));',
    ].join('\n'));
    const out = spawnSync(process.execPath, [script], { encoding: 'utf8', env });
    expect(JSON.parse(out.stdout.trim())).toMatchObject({ status: 'installed', key: HOST_KEY });
    const hs = spawnSync(path.join(nativeDirOf(project), EXE), ['--handshake'], { encoding: 'utf8', env });
    expect(JSON.parse(hs.stdout)).toMatchObject({ ok: true, protocol: 1 });
  });

  // V5-16 #198 #400
  it('V5-16 #198 #400 an artifact recorded for another platform is refused before spawn with artifact and host named', async () => {
    const { dir } = await installReal();
    const mPath = path.join(dir, 'manifest.json');
    const m = JSON.parse(fs.readFileSync(mPath, 'utf8'));
    const other = NATIVE_TARGETS.find((t) => `${t.platform}-${t.arch}` !== m.platform);
    fs.writeFileSync(mPath, JSON.stringify({ ...m, platform: `${other.platform}-${other.arch}` }));
    resetNativeBackendCache();
    const res = await runNativeOp('hash', { root: mk(), files: ['x'] }, { env: {}, nativeDir: dir });
    expect(res).toMatchObject({ ok: false, reason: 'platform-mismatch' });
    expect(res.detail).toBe(`artifact ${other.platform}-${other.arch}, host ${process.platform}-${process.arch}`);
    expect(res.ms).toBeUndefined(); // no process was spawned
    expect(getLastNativeStatus()).toMatchObject({ op: 'hash', backend: 'js', reason: 'platform-mismatch' });
  });

  // V5-16 #392
  it('V5-16 #392 an upgrade package missing the host target leaves the previously verified binary usable', async () => {
    const { project, dir } = await installReal();
    const before = sha(fs.readFileSync(path.join(dir, EXE)));
    const other = NATIVE_TARGETS.find((t) => t.key !== HOST_KEY).key;
    const r = await installNativePrebuild({ packageRoot: fakePackage([other]), projectRoot: project, env: {} });
    expect(r).toMatchObject({ status: 'skipped', reason: 'prebuild-missing', key: HOST_KEY });
    expect(sha(fs.readFileSync(path.join(dir, EXE)))).toBe(before);
    expect(resolveNativeBackend({ env: {}, nativeDir: dir })).toMatchObject({ ok: true, source: 'installed' });
  });

  // V5-16 #334
  // shebang stub binaries cannot execute on Windows (same convention as nativeHash/nativeGrep)
  it.skipIf(process.platform === 'win32')('V5-16 #334 a crashing binary is captured as crashed and later ops fall back without respawning', async () => {
    const bins = mk();
    const bad = path.join(bins, 'bad-native');
    const counter = path.join(bins, 'count');
    fs.writeFileSync(bad, `#!${process.execPath}\nrequire('fs').appendFileSync(${JSON.stringify(counter)}, 'x');\nprocess.stdout.write('garbage');\n`, { mode: 0o755 });
    const env = { UKIT_NATIVE_BIN: bad };
    expect(await runNativeOp('hash', { root: bins, files: [] }, { env })).toMatchObject({ ok: false, reason: 'crashed' });
    expect(getLastNativeStatus()).toMatchObject({ backend: 'js', reason: 'crashed' });
    expect(await runNativeOp('hash', { root: bins, files: [] }, { env })).toMatchObject({ ok: false, reason: 'crashed' });
    expect(fs.readFileSync(counter, 'utf8')).toBe('x');
  });

  // V5-16 #335 #142
  // shebang stub binaries cannot execute on Windows (same convention as nativeHash/nativeGrep)
  it.skipIf(process.platform === 'win32')('V5-16 #335 #142 capabilities are re-proven when the selected binary changes instead of reusing the old handshake', async () => {
    const bins = mk();
    const old = path.join(bins, 'old-native');
    fs.writeFileSync(old, `#!${process.execPath}\nlet r='';process.stdin.on('data',c=>r+=c);process.stdin.on('end',()=>console.log(JSON.stringify({ok:true,protocol:1,capabilities:['discover']})));\n`, { mode: 0o755 });
    expect(await getNativeCapabilities({ env: { UKIT_NATIVE_BIN: old } })).toEqual(['discover']);
    expect(describeNativeCapability({ env: { UKIT_NATIVE_BIN: old } })).toMatchObject({ backend: 'native', ops: ['discover'], handshake: true });
    const { dir } = await installReal();
    const fresh = { env: {}, nativeDir: dir };
    expect(describeNativeCapability(fresh)).toMatchObject({ backend: 'native', reason: 'installed', handshake: false });
    expect(await getNativeCapabilities(fresh)).toEqual(expect.arrayContaining(['discover', 'hash', 'grep', 'strip', 'impact']));
    expect(describeNativeCapability(fresh)).toMatchObject({ ops: ['discover', 'hash', 'grep', 'strip', 'impact', 'schedule', 'select', 'judge', 'execute', 'mentions', 'closure', 'codemode'], handshake: true });
  });
});

describe('V5-16 install pipeline diagnostic for a missing target', () => {
  // V5-16 #380 #386
  it('V5-16 #380 #386 the ordinary install names the skip reason and host key, says JS fallback is in use, and writes no native files', async () => {
    const tmp = mk();
    const other = NATIVE_TARGETS.find((t) => t.key !== HOST_KEY).key;
    const pkg = fakePackage([other]);
    const project = path.join(tmp, 'p');
    const home = path.join(tmp, 'home');
    fs.mkdirSync(project);
    fs.mkdirSync(home);
    const logs = [];
    vi.spyOn(console, 'log').mockImplementation((...a) => { logs.push(a.join(' ')); });
    const pathConfig = {
      packageRoot: pkg,
      projectRoot: project,
      templatesRoot: path.join(REPO, 'template_project'),
      manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'),
      installMetaPath: path.join(project, '.claude', 'ukit', '.ukit', 'install.json'),
      backupRoot: path.join(project, '.claude', 'ukit', '.ukit', 'backups'),
    };
    const result = await runInstallPipeline({ packageVersion: '0.0.0-test', pathConfig, homeDir: home });
    if (!HOST_KEY) {
      expect(result.nativePrebuild).toMatchObject({ status: 'skipped', reason: 'unsupported-platform' });
      return;
    }
    expect(result.nativePrebuild).toMatchObject({ status: 'skipped', reason: 'prebuild-missing', key: HOST_KEY });
    expect(logs).toContain(`[UKit] native backend: skipped (prebuild-missing, ${HOST_KEY}); JavaScript fallback in use.`);
    expect(fs.existsSync(nativeDirOf(project))).toBe(false);
    const tracked = JSON.parse(fs.readFileSync(pathConfig.installMetaPath, 'utf8')).files.map((f) => f.p);
    expect(tracked.some((p) => p.startsWith('.claude/ukit/native/'))).toBe(false);
  }, 120000);
});
