// @test-size medium
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NATIVE_TARGETS, installNativePrebuild, binaryNameFor } from '../../src/native/prebuilds.js';

const pkgRoot = path.resolve(import.meta.dirname, '..', '..');
const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w111-pre-')); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const manifest = JSON.parse(fs.readFileSync(path.join(pkgRoot, 'prebuilds', 'manifest.json'), 'utf8'));
const target = (key) => NATIVE_TARGETS.find((t) => t.key === key);
const install = (t, project, extra = {}) => installNativePrebuild({ packageRoot: pkgRoot, projectRoot: project, platform: t.platform, arch: t.arch, libc: t.libc ?? undefined, env: { PATH: '' }, ...extra });

describe('V5-11 clean managed runtime and prebuilt matrix', () => {
  // V5-11 #127
  it('every claimed target installs from the shipped prebuild into a clean project with no Cargo.toml', async () => {
    for (const t of NATIVE_TARGETS) {
      const project = tmp();
      const r = await install(t, project);
      expect(r.status, t.key).toBe('installed');
      expect(fs.existsSync(path.join(project, 'Cargo.toml'))).toBe(false);
      expect(fs.existsSync(path.join(project, '.claude', 'ukit', 'native', binaryNameFor(t.platform)))).toBe(true);
    }
  });

  // V5-11 #121
  it('package contents: the shipped manifest covers each target and each installed manifest records its target and size', async () => {
    for (const t of NATIVE_TARGETS) {
      const project = tmp();
      await install(t, project);
      const m = JSON.parse(fs.readFileSync(path.join(project, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
      expect(m).toMatchObject({ target: t.key, source: 'ukit-prebuilds', sha256: manifest.targets[t.key].sha256 });
      expect(m.size).toBe(manifest.targets[t.key].size);
    }
  });

  // V5-11 #131
  it('dependencies are resolved first: an unreadable manifest, protocol mismatch or symlinked parent installs nothing', async () => {
    const t = target('linux-x64-gnu');
    const badProto = tmp();
    fs.cpSync(path.join(pkgRoot, 'prebuilds'), path.join(badProto, 'prebuilds'), { recursive: true });
    const mp = path.join(badProto, 'prebuilds', 'manifest.json');
    fs.writeFileSync(mp, JSON.stringify({ ...JSON.parse(fs.readFileSync(mp, 'utf8')), protocol: 99 }));
    const p1 = tmp();
    expect(await installNativePrebuild({ packageRoot: badProto, projectRoot: p1, platform: t.platform, arch: t.arch, libc: t.libc, env: {} })).toMatchObject({ status: 'skipped', reason: 'protocol-mismatch' });
    expect(fs.existsSync(path.join(p1, '.claude'))).toBe(false);
    const p2 = tmp();
    expect(await installNativePrebuild({ packageRoot: path.join(p2, 'nope'), projectRoot: p2, platform: t.platform, arch: t.arch, libc: t.libc, env: {} })).toMatchObject({ status: 'skipped', reason: 'package-root-invalid' });
    const p3 = tmp(); const elsewhere = tmp();
    fs.symlinkSync(elsewhere, path.join(p3, '.claude'));
    expect(await install(t, p3)).toMatchObject({ status: 'skipped', reason: 'symlinked-parent' });
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });

  // V5-11 #134
  it('the installer owns the persistent effect: writes only under .claude/ukit/native and dryRun writes nothing', async () => {
    const t = target('darwin-arm64');
    const dry = tmp();
    const d = await install(t, dry, { dryRun: true });
    expect(d.status).toBe('installed');
    expect(fs.readdirSync(dry)).toEqual([]);
    const real = tmp();
    const r = await install(t, real);
    expect(r.files.every((f) => f.startsWith(path.join(real, '.claude', 'ukit', 'native')))).toBe(true);
    expect(fs.readdirSync(real)).toEqual(['.claude']);
  });

  // V5-11 #135
  it('related behaviour is kept: a second install is unchanged and disabled or unsupported hosts are skipped without writes', async () => {
    const t = target('linux-arm64-musl');
    const project = tmp();
    expect((await install(t, project)).status).toBe('installed');
    expect((await install(t, project)).status).toBe('unchanged');
    const off = tmp();
    expect(await install(t, off, { env: { UKIT_NATIVE: 'off' } })).toMatchObject({ status: 'skipped', reason: 'disabled' });
    expect(await installNativePrebuild({ packageRoot: pkgRoot, projectRoot: off, platform: 'freebsd', arch: 'x64', env: {} })).toMatchObject({ status: 'skipped', reason: 'unsupported-platform' });
    expect(fs.readdirSync(off)).toEqual([]);
  });
});
