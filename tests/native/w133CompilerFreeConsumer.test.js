// @test-size medium
// Wave 13 (N=3) V5-13: a consumer without a Rust toolchain still gets working native behaviour from the packaged prebuild.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { installNativePrebuild, prebuildKeyFor, binaryNameFor } from '../../src/native/prebuilds.js';
import { resolveNativeBackend, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';

const tmps = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w133-cf-')); tmps.push(d); return d; };
afterEach(() => { resetNativeBackendCache(); while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

const KEY = prebuildKeyFor();
const NAME = binaryNameFor(process.platform);
function pkgFor() {
  const root = mk(); const bytes = Buffer.from('#!/bin/sh\nexit 0\n');
  fs.mkdirSync(path.join(root, 'prebuilds', KEY), { recursive: true });
  fs.writeFileSync(path.join(root, 'prebuilds', KEY, NAME), bytes);
  fs.writeFileSync(path.join(root, 'prebuilds', 'manifest.json'), JSON.stringify({ protocol: 1, version: '9.9.9', targets: { [KEY]: { sha256: crypto.createHash('sha256').update(bytes).digest('hex'), size: bytes.length } } }));
  return root;
}

describe('V5-13 compiler-free native consumer', () => {
  // V5-13 #386
  it.skipIf(!KEY)('with no cargo or rustc reachable the packaged prebuild installs and the loader accepts it; the install path never invokes a compiler', async () => {
    const emptyBin = mk();
    const probe = spawnSync('cargo', ['--version'], { env: { PATH: emptyBin }, encoding: 'utf8' });
    expect(probe.error?.code).toBe('ENOENT'); // the environment really is compiler-free
    const env = { PATH: emptyBin };
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: pkgFor(), projectRoot: project, env });
    expect(r).toMatchObject({ status: 'installed', key: KEY });
    const dir = path.join(project, '.claude', 'ukit', 'native');
    expect(resolveNativeBackend({ env, nativeDir: dir })).toMatchObject({ ok: true, source: 'installed' });
    // static proof: the installer and the loader cannot spawn a toolchain at all
    for (const f of ['src/native/prebuilds.js', 'template_project/.claude/ukit/index/lib/native.mjs']) {
      const src = fs.readFileSync(path.resolve(import.meta.dirname, '../..', f), 'utf8');
      expect(src, f).not.toMatch(/\b(cargo|rustc)\b\s*['"`]/);
    }
  });

  // V5-13 #386
  it.skipIf(!KEY)('a changed native package is re-verified by checksum so a compiler-free consumer never runs unverified bytes', async () => {
    const pkg = pkgFor();
    fs.writeFileSync(path.join(pkg, 'prebuilds', KEY, NAME), 'changed after packaging');
    const r = await installNativePrebuild({ packageRoot: pkg, projectRoot: mk(), env: { PATH: mk() } });
    expect(r).toMatchObject({ status: 'skipped', reason: 'checksum-mismatch' });
  });
});
