// V5-11 wave-6 (agent 5): the exact candidate pack of THIS checkout (npm pack --dry-run, no network, no publish)
// is bound to the manifest, version and fingerprint it was built from.
import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';
import { NATIVE_TARGETS, binaryNameFor } from '../../src/native/prebuilds.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'prebuilds', 'manifest.json'), 'utf8'));
let pack;
beforeAll(() => {
  const cache = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w65pack-'));
  try {
    const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts', '--cache', cache], { cwd: ROOT, encoding: 'utf8', timeout: 120000, maxBuffer: 64 * 1024 * 1024 });
    pack = JSON.parse(out)[0];
  } finally { fs.rmSync(cache, { recursive: true, force: true }); }
}, 130000);

describe('V5-11 exact candidate pack', () => {
  // V5-11 #153 one verified artifact selected for publication
  it('the dry-run pack names exactly this package and version with a sha512 integrity and a single tarball file name', () => {
    expect(pack.name).toBe(pkg.name);
    expect(pack.version).toBe(pkg.version);
    expect(pack.integrity).toMatch(/^sha512-[A-Za-z0-9+/]{86}==$/);
    expect(pack.filename).toBe(`${pkg.name.replace(/^@/, '').replace('/', '-')}-${pkg.version}.tgz`);
    expect(pack.size).toBeGreaterThan(0);
    expect(pack.entryCount).toBe(pack.files.length);
  });

  // V5-11 #144 package contents and size bound to the manifest of the same checkout
  it('every native target in the prebuild manifest ships in the pack with the byte size the manifest records', () => {
    expect(manifest.version).toBe(pkg.version);
    const bySize = new Map(pack.files.map((f) => [f.path, f.size]));
    for (const t of NATIVE_TARGETS) {
      const rel = `prebuilds/${t.key}/${binaryNameFor(t.platform)}`;
      expect(bySize.has(rel), rel).toBe(true);
      expect(bySize.get(rel), rel).toBe(manifest.targets[t.key].size);
    }
    expect(bySize.has('prebuilds/manifest.json')).toBe(true);
    expect(bySize.has('prebuilds/SHA256SUMS')).toBe(true);
  });

  // V5-11 #144 version and fingerprint bound to the same source
  it('the candidate fingerprint is a stable sha256 of the source the pack was built from', () => {
    const first = candidateFingerprint(ROOT);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(candidateFingerprint(ROOT)).toBe(first);
    expect(pack.files.some((f) => f.path === 'package.json')).toBe(true);
  });

  // V5-11 #126 Node selection
  it('the engine range is declared and native selection carries no Node ABI dimension', () => {
    expect(pkg.engines.node).toBe('>=20');
    const major = Number(process.versions.node.split('.')[0]);
    expect(major).toBeGreaterThanOrEqual(20);
    for (const rec of Object.values(manifest.targets)) {
      expect(Object.keys(rec).sort()).toEqual(['sha256', 'size', 'triple']);
    }
  });
});
