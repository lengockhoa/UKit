// UVE 765: a native target may only be advertised as verified when an evidence file references it.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'prebuilds', 'manifest.json'), 'utf8'));
const evDir = path.join(root, 'docs', 'release', 'uve-evidence');
const evidence = fs.readdirSync(evDir).filter((f) => f.endsWith('.json')).map((f) => [f, fs.readFileSync(path.join(evDir, f), 'utf8')]);
const evidenceFor = (key) => {
  const [os, arch, libc] = key.split('-');
  const needles = [key, `${os}-${arch}-${libc || ''}`.replace(/-$/, '')];
  return evidence.filter(([f, t]) => f.includes(key) || needles.some((n) => t.includes(`"${n}"`)));
};

describe('native target verified claims need evidence (UVE 765)', () => {
  it('no manifest target carries a verified flag without an evidence file naming it', () => {
    // Regression guard: today no target has a `verified` field, so the inner expect only fires once one is added.
    expect(Object.keys(manifest.targets).length).toBeGreaterThan(0);
    for (const [key, t] of Object.entries(manifest.targets)) {
      if (t.verified === true) expect(evidenceFor(key).length, `${key} marked verified without evidence`).toBeGreaterThan(0);
    }
  });

  it('the evidence-less target (darwin-x64) is never marked verified and its gap is recorded', () => {
    expect(evidenceFor('darwin-x64')).toEqual([]);
    expect(manifest.targets['darwin-x64'].verified).not.toBe(true);
    const ci = fs.readFileSync(path.join(evDir, 'ci-cross-platform-2026-12-08-v5211.json'), 'utf8');
    expect(ci).toMatch(/notCovered[^\n]*darwin-x64/);
  });

  it('release docs do not call win32 or darwin-x64 executed/verified without qualification', () => {
    const m = fs.readFileSync(path.join(root, 'docs', 'release', 'v5-acceptance-matrix.md'), 'utf8');
    expect(m).toMatch(/win32 still not executed|Windows execution unverified/);
  });
});
