// @test-size medium
// Wave 9 (N=6): V5-16 native prebuild through the ordinary install/update pipeline into a disposable consumer,
// then resolved by the consumer installed loader (.claude/ukit/index/lib/native.mjs) in a fresh node process.
// Skips cleanly on hosts without a shipped, checksum-valid prebuild.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import fss from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { prebuildKeyFor, binaryNameFor } from '../../src/native/prebuilds.js';

const REPO = path.resolve(import.meta.dirname, '../..');
const KEY = prebuildKeyFor();
const EXE = binaryNameFor(process.platform);
const PKG = JSON.parse(fss.readFileSync(path.join(REPO, 'prebuilds/manifest.json'), 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const SRC_BIN = KEY ? path.join(REPO, 'prebuilds', KEY, EXE) : null;
const hasHost = Boolean(SRC_BIN && fss.existsSync(SRC_BIN) && sha(fss.readFileSync(SRC_BIN)) === PKG.targets?.[KEY]?.sha256);

// Probe run inside the consumer: imports the INSTALLED loader, reports resolution, capability and a native hash batch.
const PROBE = `
import { pathToFileURL } from 'node:url';
const [lib, root] = process.argv.slice(2);
const n = await import(pathToFileURL(lib).href);
const resolved = n.resolveNativeBackend();
const caps = await n.getNativeCapabilities();
const describe = n.describeNativeCapability();
const hashed = await n.nativeHashFiles(root, ['src/a.js', 'src/b.txt']);
process.stdout.write(JSON.stringify({ resolved, caps, describe, hashed: hashed ? Object.fromEntries(hashed) : null }));
`;

let tmp; let project; let home; let logs; const runs = [];
const nativeDir = () => path.join(project, '.claude/ukit/native');
const pc = (packageRoot = REPO) => ({
  projectRoot: project, templatesRoot: path.join(REPO, 'template_project'), manifestPath: path.join(REPO, 'manifests/platform.full.yaml'),
  userManifestPath: path.join(REPO, 'manifests/platform.user.yaml'), packageRoot,
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
async function run(version, packageRoot) {
  const l = console.log; const w = console.warn; logs = [];
  console.log = (...a) => logs.push(a.join(' ')); console.warn = () => {};
  try { const r = await runInstallPipeline({ packageVersion: version, pathConfig: pc(packageRoot), dryRun: false, homeDir: home }); runs.push(r); return r; } finally { console.log = l; console.warn = w; }
}
function probe() {
  const env = { PATH: process.env.PATH, HOME: home };
  const r = spawnSync(process.execPath, [path.join(tmp, 'probe.mjs'), path.join(project, '.claude/ukit/index/lib/native.mjs'), project], { cwd: project, env, encoding: 'utf8', timeout: 20000 });
  return JSON.parse(r.stdout);
}
const S = {};

beforeAll(async () => {
  if (!hasHost) return;
  tmp = fss.realpathSync(await fs.mkdtemp(path.join(os.tmpdir(), 'w96-native-')));
  project = path.join(tmp, 'project'); home = path.join(tmp, 'home');
  await fs.mkdir(path.join(project, 'src'), { recursive: true }); await fs.mkdir(home, { recursive: true });
  await fs.writeFile(path.join(tmp, 'probe.mjs'), PROBE);
  await fs.writeFile(path.join(project, 'src/a.js'), 'export const a = 1;\n');
  await fs.writeFile(path.join(project, 'src/b.txt'), 'plain text\n');
  S.r1 = await run('0.1.0-test');
  S.p1 = probe();
  S.binStat1 = await fs.stat(path.join(nativeDir(), EXE));
  S.man1 = JSON.parse(await fs.readFile(path.join(nativeDir(), 'manifest.json'), 'utf8'));
  S.binSha1 = sha(await fs.readFile(path.join(nativeDir(), EXE)));
  // user-owned state placed next to the managed artifact and in the runtime config
  await fs.writeFile(path.join(nativeDir(), 'user-note.txt'), 'mine\n');
  const cfgPath = path.join(project, '.ukit/storage/config.json');
  const cfg = JSON.parse(await fs.readFile(cfgPath, 'utf8'));
  cfg.userExtension = { keep: true };
  await fs.writeFile(cfgPath, `${JSON.stringify(cfg, null, 2)}\n`);
  S.r2 = await run('0.1.1-test');
  S.p2 = probe();
  S.binStat2 = await fs.stat(path.join(nativeDir(), EXE));
  S.cfg2 = JSON.parse(await fs.readFile(cfgPath, 'utf8'));
  S.dir2 = (await fs.readdir(nativeDir())).sort();
  S.note2 = await fs.readFile(path.join(nativeDir(), 'user-note.txt'), 'utf8');
  // material failure: the installed binary is corrupted
  await fs.appendFile(path.join(nativeDir(), EXE), Buffer.from('corrupt'));
  S.pCorrupt = probe();
  S.r3 = await run('0.1.2-test');
  S.pRepaired = probe();
  // wrong-platform manifest with a matching checksum must never run silently
  const man = JSON.parse(await fs.readFile(path.join(nativeDir(), 'manifest.json'), 'utf8'));
  await fs.writeFile(path.join(nativeDir(), 'manifest.json'), JSON.stringify({ ...man, platform: man.platform === 'linux-x64' ? 'darwin-arm64' : 'linux-x64' }));
  S.pWrongPlatform = probe();
  // a package that lacks the host prebuild: the update reports a usable skip diagnostic
  const fake = path.join(tmp, 'pkg-no-host');
  await fs.mkdir(path.join(fake, 'prebuilds'), { recursive: true });
  await fs.writeFile(path.join(fake, 'prebuilds/manifest.json'), JSON.stringify({ protocol: 1, version: '0.0.0', targets: {} }));
  await fs.rm(nativeDir(), { recursive: true, force: true });
  S.r4 = await run('0.1.3-test', fake);
  S.logs4 = logs;
  S.pSkipped = probe();
}, 90000);
afterAll(async () => { if (tmp) await fs.rm(tmp, { recursive: true, force: true }); });

describe.skipIf(!hasHost)('V5-16 native prebuild on the installed consumer path', () => {
  // V5-16 #371 #440 #336
  it('the installed caller resolves the installed artifact whose version and checksum equal the package manifest', async () => {
    expect(S.r1.nativePrebuild).toMatchObject({ status: 'installed', key: KEY });
    const man = S.man1;
    expect(man.version).toBe(PKG.version);
    expect(man.sha256).toBe(PKG.targets[KEY].sha256);
    expect(S.p1.resolved).toMatchObject({ ok: true, source: 'installed', version: PKG.version });
    expect(S.p1.resolved.bin).toBe(path.join(nativeDir(), EXE));
    expect(S.p1.describe).toMatchObject({ backend: 'native', reason: 'installed', handshake: true });
  });

  // V5-16 #445
  it('the packaged prebuild, the installed binary and the recorded manifest checksum are the same bytes', async () => {
    const installed = S.binSha1;
    expect(installed).toBe(sha(await fs.readFile(SRC_BIN)));
    expect(installed).toBe(PKG.targets[KEY].sha256);
  });

  // V5-16 #336 #440
  it('the installed native hash batch returns the same digests as a direct sha256 of the consumer files', async () => {
    expect(S.p1.caps).toContain('hash');
    expect(S.p1.hashed['src/a.js']).toBe(sha(await fs.readFile(path.join(project, 'src/a.js'))));
    expect(S.p1.hashed['src/b.txt']).toBe(sha(await fs.readFile(path.join(project, 'src/b.txt'))));
  });

  // V5-16 #366 #444 #478
  it('an update from the installed predecessor keeps the valid native artifact unchanged and still resolvable', () => {
    expect(S.r2.nativePrebuild).toMatchObject({ status: 'unchanged', key: KEY });
    expect(S.binStat2.mtimeMs).toBe(S.binStat1.mtimeMs);
    expect(S.p2.resolved).toEqual(S.p1.resolved);
    expect(S.p2.hashed).toEqual(S.p1.hashed);
  });

  // V5-16 #145 #484
  it('user-owned files beside the native artifact and user runtime config extensions survive the update', async () => {
    expect(S.note2).toBe('mine\n');
    expect(S.dir2).toContain('user-note.txt');
    expect(S.cfg2.userExtension).toEqual({ keep: true });
  });

  // V5-16 #432
  it('repeated installs never duplicate the native artifact: one binary and one manifest besides user files', () => {
    expect(S.dir2).toEqual([EXE, 'manifest.json', 'user-note.txt'].sort());
  });

  // V5-16 #240 #148
  it('a corrupted installed binary is refused with the exact checksum-mismatch condition and JS fallback, and the update repairs it', () => {
    expect(S.pCorrupt.resolved).toEqual({ ok: false, reason: 'checksum-mismatch' });
    expect(S.pCorrupt.describe).toEqual({ backend: 'js-fallback', reason: 'checksum-mismatch', ops: [], handshake: false });
    expect(S.pCorrupt.hashed).toBeNull();
    expect(S.pCorrupt.caps).toEqual([]);
    expect(S.r3.nativePrebuild).toMatchObject({ status: 'installed', key: KEY });
    expect(S.pRepaired.resolved).toMatchObject({ ok: true, source: 'installed', version: PKG.version });
  });

  // V5-16 #394 #381
  it('an installed manifest for another platform is a truthful platform-mismatch, never a silent wrong-platform run', () => {
    expect(S.pWrongPlatform.resolved.ok).toBe(false);
    expect(S.pWrongPlatform.resolved.reason).toBe('platform-mismatch');
    expect(S.pWrongPlatform.resolved.detail).toContain(`host ${process.platform}-${process.arch}`);
    expect(S.pWrongPlatform.hashed).toBeNull();
  });

  // V5-16 #339
  it('a package without the host prebuild reports a usable skip diagnostic and the installed caller falls back to JS', () => {
    expect(S.r4.nativePrebuild).toMatchObject({ status: 'skipped', reason: 'prebuild-missing', key: KEY });
    expect(S.logs4).toContain(`[UKit] native backend: skipped (prebuild-missing, ${KEY}); JavaScript fallback in use.`);
    expect(S.pSkipped.describe).toEqual({ backend: 'js-fallback', reason: 'not-installed', ops: [], handshake: false });
    expect(S.r4.writes.some((w) => w.type === 'native')).toBe(false);
  });
});
