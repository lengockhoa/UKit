import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

// Batch-34 follow-up (verify run 8): the release commit must regenerate prebuilds/manifest.json
// when the version bumps — w65PackProvenance caught the manifest still recording 5.2.77 after the
// 5.2.78 release commit. This pin makes the step deterministic: if it slips again, this member
// fails instead of a first-time verify lane.

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'prebuilds', 'manifest.json'), 'utf8'));

describe('prebuilds manifest stays in lockstep with package.json', { testSize: 'small' }, () => {
  it('prebuilds/manifest.json version equals the package.json version', () => {
    expect(manifest.version).toBe(pkg.version);
  });

  it('prebuilds/manifest.json protocol 1 with every declared target present on disk at the recorded size', () => {
    expect(manifest.protocol).toBe(1);
    const targets = Object.entries(manifest.targets ?? {});
    expect(targets.length).toBe(8);
    for (const [dir, t] of targets) {
      const bin = path.join(ROOT, 'prebuilds', dir, dir.startsWith('win32') ? 'ukit-native.exe' : 'ukit-native');
      expect(fs.existsSync(bin), `binary ${dir}/ukit-native`).toBe(true);
      expect(fs.statSync(bin).size).toBe(t.size);
    }
    const sums = fs.readFileSync(path.join(ROOT, 'prebuilds', 'SHA256SUMS'), 'utf8').trim().split('\n');
    expect(sums.length).toBe(8);
    for (const line of sums) {
      const [sha, rel] = line.split(/\s+/);
      const dir = rel.split('/')[0];
      expect(sha).toBe(manifest.targets[dir].sha256);
    }
  });
});
