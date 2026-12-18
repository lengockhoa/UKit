// @test-size medium
// UVE-P2 L515: when infrastructure is unavailable for a native target (no runner / no evidence), the REAL staged-release
// CLI's delivery report names that specific target as unverified instead of fabricating evidence. Real CLI, fixture
// package root with a prebuilds manifest + evidence directory, fake npm; plus the real committed manifest/evidence through the same resolver. 6 cases.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { resolveNativeTargetClaims } from '../../../scripts/release/staged-release-core.mjs';
import { cleanup, staged } from '../../release/w135StagedCliHarness.js';

afterEach(cleanup);
const TARGETS = ['darwin-arm64', 'darwin-x64', 'win32-x64'];
function fixture({ flagDarwinX64 = false, evidence = true, arm = null } = {}) {
  const s = staged();
  const targets = Object.fromEntries(TARGETS.map((k) => [k, { sha256: 'a'.repeat(64), size: 1, ...(k === 'darwin-x64' && flagDarwinX64 ? { verified: true } : {}) }]));
  fs.mkdirSync(path.join(s.root, 'prebuilds'), { recursive: true });
  fs.writeFileSync(path.join(s.root, 'prebuilds', 'manifest.json'), JSON.stringify({ protocol: 1, version: '9.1.0', targets }));
  const ev = path.join(s.root, 'docs', 'release', 'uve-evidence');
  fs.mkdirSync(ev, { recursive: true });
  if (evidence) {
    const armDoc = arm ?? { schema: 2, platform: 'darwin-arm64', results: [{ id: 1, falseNegatives: 0 }], falseNegatives: 0 };
    fs.writeFileSync(path.join(ev, 'shadow-arm.json'), JSON.stringify(armDoc));
    fs.writeFileSync(path.join(ev, 'ci.json'), JSON.stringify({ verdict: 'PASS', notCovered: 'darwin-x64 (no runner in the matrix)' }));
  }
  return s;
}

describe('UVE-P2 L515 unverified native target reporting', { timeout: 60_000 }, () => {
  it('unverified native target: the delivery report names the evidence-less target with the recorded reason and does not list it as verified', () => {
    const r = fixture().run();
    expect(r.status, r.out).toBe(0);
    expect(r.stdout).toMatch(/Nền tảng native CHƯA kiểm chứng: darwin-x64 \(.*no runner in the matrix\)/);
    expect(r.stdout).toMatch(/Nền tảng native CHƯA kiểm chứng: win32-x64/);
    expect(r.stdout).toMatch(/Nền tảng native đã kiểm chứng: darwin-arm64$/m);
    expect(r.stdout).not.toMatch(/đã kiểm chứng:.*darwin-x64/);
  });

  it('unverified native target: a manifest verified flag without an evidence record is rejected, not echoed as proof', () => {
    const r = fixture({ flagDarwinX64: true }).run();
    expect(r.status, r.out).toBe(0);
    expect(r.stdout).toMatch(/CHƯA kiểm chứng: darwin-x64/);
    expect(r.stdout).not.toMatch(/đã kiểm chứng:.*darwin-x64/);
  });

  it('unverified native target: with no evidence at all every target is reported unverified (nothing is fabricated)', () => {
    const r = fixture({ evidence: false }).run();
    expect(r.status, r.out).toBe(0);
    for (const k of TARGETS) expect(r.stdout).toContain(`CHƯA kiểm chứng: ${k}`);
    expect(r.stdout).not.toContain('Nền tảng native đã kiểm chứng');
  });

  it('unverified native target: an empty results record naming the target does not verify it', () => {
    const r = fixture({ arm: { schema: 2, platform: 'darwin-arm64', results: [] } }).run();
    expect(r.status, r.out).toBe(0);
    expect(r.stdout).toMatch(/CHƯA kiểm chứng: darwin-arm64 \(.*không đạt/);
    expect(r.stdout).not.toContain('Nền tảng native đã kiểm chứng');
  });

  it('unverified native target: a record with a FAIL verdict or a recorded miss does not verify it', () => {
    for (const arm of [{ platform: 'darwin-arm64', verdict: 'FAIL', results: [{ id: 1 }] }, { platform: 'darwin-arm64', results: [{ id: 1 }], falseNegatives: 1 }]) {
      const r = fixture({ arm }).run();
      expect(r.status, r.out).toBe(0);
      expect(r.stdout).toMatch(/CHƯA kiểm chứng: darwin-arm64/);
      expect(r.stdout).not.toMatch(/đã kiểm chứng:.*darwin-arm64/);
    }
  });

  it('unverified native target: the committed manifest and evidence directory resolve darwin-x64 as unverified and darwin-arm64 as verified', () => {
    const root = path.resolve(import.meta.dirname, '..', '..', '..');
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'prebuilds', 'manifest.json'), 'utf8'));
    const dir = path.join(root, 'docs', 'release', 'uve-evidence');
    const evidenceDocs = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
    const c = resolveNativeTargetClaims({ manifest, evidenceDocs });
    expect(c.verified).toContain('darwin-arm64');
    expect(c.verified).not.toContain('darwin-x64');
    expect(c.unverified.find((t) => t.key === 'darwin-x64')?.reason).toContain('no runner in the matrix');
  });
});
