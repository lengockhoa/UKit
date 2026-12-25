// @test-size app-heavy
// b28 lane C: the installed native backend. Package integrity (install.json hashes + native manifest provenance),
// native selector ownership (the canonical installed loader makes every native/js decision), real consumption
// through runNativeOp, the off-path failure reasons, and the native ops matching their JS baselines byte for byte.
// Cases: 3
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openInstalledProject } from '../b27/_installedProject.js';
import { cleanTmp, mkTmp, REPO } from './_c-helpers.js';

let ctx; let nativeDir; let installedNative; let fixture; let savedEnv;
const sha256Buf = (b) => crypto.createHash('sha256').update(b).digest('hex');
const binName = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';

beforeAll(async () => {
  savedEnv = ['HOME', 'USERPROFILE'].map((k) => [k, process.env[k]]);
  ctx = openInstalledProject('ukit-b28-c5-');
  await ctx.install('5.2.71-b28c5');
  nativeDir = path.join(ctx.proj, '.claude', 'ukit', 'native');
  installedNative = await import(path.join(ctx.proj, '.claude', 'ukit', 'index', 'lib', 'native.mjs'));
  fixture = mkTmp('ukit-b28-c5-fix-');
  fs.writeFileSync(path.join(fixture, 'alpha.js'), 'export function parseWidget(x) {\n  // widget parser\n  return x; /* inline */\n}\n');
  fs.writeFileSync(path.join(fixture, 'beta.txt'), 'needle here\nsecond line\nNEEDLE again\n');
  fs.writeFileSync(path.join(fixture, 'gamma.json'), '{"k": 1}\n');
  fixture = fs.realpathSync(fixture);
}, 120000);
afterAll(() => {
  for (const [k, v] of savedEnv ?? []) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  ctx?.close();
  cleanTmp();
});
const manifestOf = () => JSON.parse(fs.readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
const trackedIntegrity = () => {
  const meta = JSON.parse(fs.readFileSync(path.join(ctx.proj, '.claude/ukit/.ukit/install.json'), 'utf8'));
  const files = (meta.files ?? []).filter((f) => f && typeof f.p === 'string' && typeof f.h === 'string');
  return { files, mismatched: files.filter((f) => sha256Buf(fs.readFileSync(path.join(ctx.proj, f.p))) !== f.h) };
};

describe('b28 lane C: installed native backend — integrity, ownership, consumption, baseline', () => {
  it('[V5-16:164] package integrity checks pass and the canonical installed loader owns every native selector decision', async () => {
    const { files, mismatched } = trackedIntegrity();
    expect(files.length).toBeGreaterThan(100);
    expect(mismatched).toEqual([]); // tracked managed bytes match their recorded hashes
    const manifest = manifestOf();
    expect(manifest).toMatchObject({ protocol: 1, platform: `${process.platform}-${process.arch}`, source: 'ukit-prebuilds' });
    expect(manifest.sha256).toBe(sha256Buf(fs.readFileSync(path.join(nativeDir, binName)))); // placed bytes are the manifest bytes
    // the canonical loader owns the selection: installed artifact → native
    installedNative.resetNativeBackendCache();
    const resolved = installedNative.resolveNativeBackend({ nativeDir });
    expect(resolved).toMatchObject({ ok: true, source: 'installed', bin: path.join(nativeDir, binName) });
    expect(installedNative.describeNativeCapability({ nativeDir })).toMatchObject({ backend: 'native', reason: 'installed' });
    expect(installedNative.NATIVE_OPS.every((op) => installedNative.describeNativeCapability({ nativeDir }).ops.includes(op))).toBe(true);
    // and the same loader owns every off state, with a distinct reason each
    installedNative.resetNativeBackendCache();
    expect(installedNative.resolveNativeBackend({ nativeDir, env: { ...process.env, UKIT_NATIVE: '0' } })).toMatchObject({ ok: false, reason: 'disabled' });
    installedNative.resetNativeBackendCache();
    const shifted = { ...manifest, platform: process.platform === 'linux' ? 'win32-x64' : 'linux-x64' };
    try {
      fs.writeFileSync(path.join(nativeDir, 'manifest.json'), JSON.stringify(shifted));
      expect(installedNative.resolveNativeBackend({ nativeDir })).toMatchObject({ ok: false, reason: 'platform-mismatch' });
    } finally {
      fs.writeFileSync(path.join(nativeDir, 'manifest.json'), JSON.stringify(manifest));
    }
    installedNative.resetNativeBackendCache();
    try {
      fs.appendFileSync(path.join(nativeDir, binName), 'tamper');
      expect(installedNative.resolveNativeBackend({ nativeDir })).toMatchObject({ ok: false, reason: 'checksum-mismatch' }); // integrity enforced by the loader
    } finally {
      fs.writeFileSync(path.join(nativeDir, binName), fs.readFileSync(path.join(REPO, 'prebuilds', manifest.target ?? `${process.platform}-${process.arch}`, binName)));
    }
    installedNative.resetNativeBackendCache();
    expect(installedNative.resolveNativeBackend({ nativeDir }).ok).toBe(true); // restored: verified placement is reusable
  }, 60000);

  it('[V5-13:166] the native package is consumed on the supported path and fails with the expected behavior off it', async () => {
    installedNative.resetNativeBackendCache();
    const hashes = await installedNative.nativeHashFiles(fixture, ['alpha.js', 'beta.txt', 'gamma.json'], { maxBytes: 1_000_000, nativeDir });
    expect(hashes).toBeInstanceOf(Map);
    expect(hashes.get('alpha.js')).toBe(sha256Buf(fs.readFileSync(path.join(fixture, 'alpha.js')))); // real consumption
    const status = installedNative.getLastNativeStatus();
    expect(status, `status=${JSON.stringify(status)} hashes=${JSON.stringify([...(hashes ?? [])])}`).toMatchObject({ op: 'hash', backend: 'native', source: 'installed' });
    // off the supported path: a host/platform mismatch refuses the artifact and reports js fallback
    installedNative.resetNativeBackendCache();
    const manifest = manifestOf();
    try {
      fs.writeFileSync(path.join(nativeDir, 'manifest.json'), JSON.stringify({ ...manifest, platform: 'sunos-sparc' }));
      const refused = await installedNative.nativeHashFiles(fixture, ['alpha.js'], { maxBytes: 1_000_000, nativeDir });
      expect(refused).toBeNull(); // caller falls back to its JS reference
      const refusedOp = await installedNative.runNativeOp('hash', { root: fixture, files: ['alpha.js'] }, { nativeDir });
      expect(refusedOp).toMatchObject({ ok: false, reason: 'platform-mismatch' }); // documented failure reason
      expect(installedNative.getLastNativeStatus()).toMatchObject({ backend: 'js', reason: 'platform-mismatch' });
    } finally {
      fs.writeFileSync(path.join(nativeDir, 'manifest.json'), JSON.stringify(manifest)); // verified artifact restored before any assertion can abort
    }
    installedNative.resetNativeBackendCache();
    // a broken artifact costs one failed spawn, then the process disables the backend
    const fakeDir = mkTmp('ukit-b28-c5-fake-');
    const fakeBin = path.join(fakeDir, binName);
    fs.writeFileSync(fakeBin, '#!/bin/sh\necho not-json\n', { mode: 0o755 });
    const fakeManifest = { protocol: 1, platform: `${process.platform}-${process.arch}`, sha256: sha256Buf(fs.readFileSync(fakeBin)), version: 'b28-fake', source: 'test' };
    fs.writeFileSync(path.join(fakeDir, 'manifest.json'), JSON.stringify(fakeManifest));
    installedNative.resetNativeBackendCache();
    const crashed = await installedNative.runNativeOp('hash', { root: fixture, files: ['alpha.js'] }, { nativeDir: fakeDir });
    expect(crashed.ok).toBe(false);
    expect(crashed.reason).toBe('crashed'); // garbage response → the documented failure behavior
    expect(installedNative.getLastNativeStatus()).toMatchObject({ backend: 'js', reason: 'crashed' });
    expect(installedNative.resolveNativeBackend({ nativeDir: fakeDir })).toMatchObject({ ok: false, reason: 'crashed' }); // disabled for the rest of the process
    installedNative.resetNativeBackendCache();
  }, 60000);

  it('[V5-16:333] native ops match their JS baselines: hash, grep and comment-stripping are byte-equal on the same inputs', async () => {
    installedNative.resetNativeBackendCache();
    // hash baseline
    const relPaths = ['alpha.js', 'beta.txt', 'gamma.json'];
    const caps = await installedNative.getNativeCapabilities({ nativeDir });
    const nativeHashes = await installedNative.nativeHashFiles(fixture, relPaths, { maxBytes: 1_000_000, nativeDir });
    expect(nativeHashes, `caps=${JSON.stringify(caps)}`).toBeInstanceOf(Map);
    for (const rel of relPaths) expect(nativeHashes.get(rel)).toBe(sha256Buf(fs.readFileSync(path.join(fixture, rel))));
    // grep baseline (needles lower-cased; JS reference scans the same lines)
    const nativeGrep = await installedNative.nativeGrepFiles(fixture, ['beta.txt', 'gamma.json'], ['needle'], { maxBytes: 1_000_000, maxMatchesPerFile: 10, nativeDir });
    const beta = fs.readFileSync(path.join(fixture, 'beta.txt'), 'utf8');
    const jsBetaLines = beta.split('\n').map((l, i) => (l.toLowerCase().includes('needle') ? i + 1 : null)).filter(Boolean);
    expect(nativeGrep[0]).toEqual({ size: Buffer.byteLength(beta), lines: jsBetaLines });
    const gamma = fs.readFileSync(path.join(fixture, 'gamma.json'), 'utf8');
    expect(nativeGrep[1]).toEqual({ size: Buffer.byteLength(gamma), lines: [] }); // authoritative read, zero matches
    // strip baseline: the 1:1 port of stripCommentsStringAware from the installed index core
    const { stripCommentsStringAware } = await import(path.join(ctx.proj, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'));
    const nativeStrip = await installedNative.nativeStripFiles(fixture, ['alpha.js'], { maxBytes: 1_000_000, nativeDir });
    expect(nativeStrip.get('alpha.js')).toBe(stripCommentsStringAware(fs.readFileSync(path.join(fixture, 'alpha.js'), 'utf8')));
    installedNative.resetNativeBackendCache();
  }, 60000);
});
