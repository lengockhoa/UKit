import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { NATIVE_TARGETS } from '../../src/native/prebuilds.js';
import { runNativeOp, resetNativeBackendCache, getLastNativeStatus, MAX_V2_REQUEST_BYTES, NATIVE_OPS } from '../../template_project/.claude/ukit/index/lib/native.mjs';

// V5-16 #123-125/#327: the recorded CLI vs Node-API decision matches what the repo actually contains and does.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const DOC = fs.readFileSync(path.join(ROOT, 'docs/release/v5-16-native-boundary.md'), 'utf8');
let tmp;
beforeEach(() => { resetNativeBackendCache(); tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-nb-')); });
afterEach(() => { resetNativeBackendCache(); fs.rmSync(tmp, { recursive: true, force: true }); });

describe('native boundary decision record', () => {
  it('names every compared criterion: startup, marshaling and copying, ABI, size, isolated failure, observability, maintenance', () => {
    for (const c of ['Process startup', 'Marshaling and copying', 'ABI and runtime compatibility', 'Package size', 'Isolated failure', 'Observability', 'Maintenance']) {
      expect(DOC).toContain(`| ${c} |`);
    }
  });

  it('records the trade-off honestly: no general Rust-is-faster claim and an explicit unmeasured gap', () => {
    expect(DOC).toMatch(/Rust is not asserted to be faster in general/);
    expect(DOC).toMatch(/thresholds were not measured on Windows, Linux or x64/);
  });

  it('the CLI choice is real: no napi dependency in the native workspace and the artifacts are standalone executables', () => {
    const lock = fs.readFileSync(path.join(ROOT, 'native/Cargo.lock'), 'utf8');
    expect(lock).not.toMatch(/name = "napi/);
    for (const toml of ['native/crates/ukit-core/Cargo.toml', 'native/crates/ukit-native/Cargo.toml']) {
      expect(fs.readFileSync(path.join(ROOT, toml), 'utf8')).not.toMatch(/napi|cdylib/);
    }
    expect(fs.readFileSync(path.join(ROOT, 'native/crates/ukit-native/Cargo.toml'), 'utf8')).toMatch(/\[\[bin\]\]/);
  });

  it('the documented size claim holds against the pinned manifest: no target is larger than it says and 8 are shipped', () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'prebuilds/manifest.json'), 'utf8'));
    expect(Object.keys(manifest.targets)).toHaveLength(NATIVE_TARGETS.length);
    const limit = Number(/One executable of at most ([\d.]+) MB per target/.exec(DOC)?.[1]) * 1e6; expect(limit).toBeLessThan(2.9e6); // raised from 1.5e6 (2026-12-24) to 2.9e6 (2027-01-02): the QuickJS codemode op grew every target to 2.1-2.73 MB
    for (const t of Object.values(manifest.targets)) expect(t.size).toBeLessThanOrEqual(limit);
  });

  it('the documented ops are the ones the loader exposes and requests are bounded', () => {
    const said = /batch ops (.+?),\s*where one spawn.+?verification run \((.+?)\)[^.]*?the op `(.+?)`/s.exec(DOC);
    expect([...said[1].split(/,\s*|\s+and\s+/), ...said[2].split(/,\s*/), said[3], ...[...DOC.matchAll(/The op `codemode`/g)].map(() => 'codemode')].sort()).toEqual([...NATIVE_OPS].sort());
    expect(MAX_V2_REQUEST_BYTES).toBeGreaterThan(0);
  });

  it.skipIf(process.platform === 'win32')('isolated failure: a crashing child yields a reason, the caller is not taken down, and the backend stays disabled', async () => {
    const bin = path.join(tmp, 'ukit-native');
    fs.writeFileSync(bin, '#!/bin/sh\nkill -SEGV $$\n');
    fs.chmodSync(bin, 0o755);
    const env = { ...process.env, UKIT_NATIVE_BIN: bin };
    const first = await runNativeOp('hash', { root: tmp, files: ['a'] }, { env });
    expect(first.ok).toBe(false);
    expect(typeof first.reason).toBe('string');
    expect(getLastNativeStatus()).toMatchObject({ op: 'hash', backend: 'js' });
    const second = await runNativeOp('hash', { root: tmp, files: ['a'] }, { env });
    expect(second.ok).toBe(false);
    expect(process.pid).toBeGreaterThan(0);
  });

  it('observability: a missing artifact reports a distinct reason code', async () => {
    const res = await runNativeOp('hash', { root: tmp, files: [] }, { env: { ...process.env, UKIT_NATIVE_BIN: '' }, nativeDir: path.join(tmp, 'none') });
    expect(res.ok).toBe(false);
    expect(res.reason).toEqual(expect.any(String));
    expect(res.reason.length).toBeGreaterThan(0);
  });
});

describe('startup cost is per batch', () => {
  it.skipIf(!(process.platform === 'darwin' && process.arch === 'arm64'))('a handshake spawn of the shipped binary stays far below one second', () => {
    const t = process.hrtime.bigint();
    const r = spawnSync(path.join(ROOT, 'prebuilds/darwin-arm64/ukit-native'), ['--handshake'], { encoding: 'utf8' });
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    expect(r.status).toBe(0);
    expect(ms).toBeLessThan(1000);
  });
});
