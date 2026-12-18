// W8-8: native prebuild evidence is tied to the exact package bytes and the installed consumer (V5-18).
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { installNativePrebuild, prebuildKeyFor, binaryNameFor, NATIVE_TARGETS } from '../../src/native/prebuilds.js';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const PKG = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
const MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, 'prebuilds', 'manifest.json'), 'utf8'));
const SUMS = fs.readFileSync(path.join(REPO, 'prebuilds', 'SHA256SUMS'), 'utf8');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w88p-'))); tmps.push(d); return d; };
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

describe('V5-18 release evidence tied to the exact package and consumer', () => {
  // V5-18 #227
  it('every shipped prebuild matches its manifest digest and size, the SHA256SUMS line, and the package version', () => {
    expect(MANIFEST.version).toBe(PKG.version);
    expect(Object.keys(MANIFEST.targets).sort()).toEqual(NATIVE_TARGETS.map((t) => t.key).sort());
    for (const t of NATIVE_TARGETS) {
      const rel = `${t.key}/${binaryNameFor(t.platform)}`;
      const bytes = fs.readFileSync(path.join(REPO, 'prebuilds', rel));
      expect([t.key, sha(bytes), bytes.length]).toEqual([t.key, MANIFEST.targets[t.key].sha256, MANIFEST.targets[t.key].size]);
      expect(SUMS.split('\n')).toContain(`${MANIFEST.targets[t.key].sha256}  ${rel}`);
    }
  });

  // V5-18 #227
  it.skipIf(!prebuildKeyFor())('the installed consumer manifest records the package version, target and the digest of the bytes actually copied', async () => {
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: REPO, projectRoot: project, env: {} });
    expect(r.status).toBe('installed');
    const dir = path.join(project, '.claude', 'ukit', 'native');
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(m).toMatchObject({ version: PKG.version, target: r.key, source: 'ukit-prebuilds', sha256: MANIFEST.targets[r.key].sha256 });
    expect(sha(fs.readFileSync(path.join(dir, binaryNameFor(process.platform))))).toBe(m.sha256);
    expect((await installNativePrebuild({ packageRoot: REPO, projectRoot: project, env: {} })).status).toBe('unchanged');
  });

  // V5-18 #227
  it('a package whose prebuild bytes differ from its manifest is refused before anything is installed', async () => {
    const key = prebuildKeyFor({ platform: 'linux', arch: 'x64', libc: 'gnu' });
    const pkg = mk();
    fs.mkdirSync(path.join(pkg, 'prebuilds', key), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'prebuilds', 'manifest.json'), JSON.stringify(MANIFEST));
    fs.writeFileSync(path.join(pkg, 'prebuilds', key, 'ukit-native'), 'tampered');
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: project, env: {}, platform: 'linux', arch: 'x64', libc: 'gnu' });
    expect(r).toEqual({ status: 'skipped', reason: 'checksum-mismatch', key, files: [] });
    expect(fs.existsSync(path.join(project, '.claude'))).toBe(false);
  });
});

describe('V5-18 native platform support cells', () => {
  // V5-18 #407
  it('each of the eight supported cells resolves to its own prebuild and every other cell reports unsupported-platform exactly', async () => {
    const project = mk();
    const cells = [];
    for (const t of NATIVE_TARGETS) {
      const r = await installNativePrebuild({ packageRoot: REPO, projectRoot: project, env: {}, platform: t.platform, arch: t.arch, libc: t.libc ?? undefined, dryRun: true });
      cells.push([t.key, r.status, r.key]);
    }
    expect(cells).toEqual(NATIVE_TARGETS.map((t) => [t.key, 'installed', t.key]));
    for (const [platform, arch] of [['freebsd', 'x64'], ['linux', 'ia32'], ['darwin', 'ppc64'], ['win32', 'ia32']]) {
      expect(await installNativePrebuild({ packageRoot: REPO, projectRoot: project, env: {}, platform, arch, dryRun: true })).toEqual({ status: 'skipped', reason: 'unsupported-platform', key: null, files: [] });
    }
    expect(fs.existsSync(path.join(project, '.claude'))).toBe(false);
  });
});
