// @test-size small
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rec = JSON.parse(fs.readFileSync(path.join(repo, 'docs/release/evidence/v5-16-native-trace-2026-12-15.json'), 'utf8'));

// V5-16 #500 / #407: the committed trace record must be internally consistent (read-only; nothing is re-measured).
describe('V5-16 native trace record', () => {
  it('every op in the decision has measured medians and a speedup equal to jsMedian / nativeMedian', () => {
    const ops = Object.entries(rec.decision.ops);
    expect(ops.map(([op]) => op).sort()).toEqual(['discover', 'grep', 'hash', 'strip']);
    for (const [op, d] of ops) {
      const m = rec.bench.roots.repo.ops[op];
      expect(m.jsMedianMs, op).toBeGreaterThan(0);
      expect(m.nativeMedianMs, op).toBeGreaterThan(0);
      expect(d.jsMedianMs).toBe(m.jsMedianMs);
      expect(d.nativeMedianMs).toBe(m.nativeMedianMs);
      expect(Math.abs(m.speedup - m.jsMedianMs / m.nativeMedianMs), op).toBeLessThanOrEqual(0.01);
      expect(m.mismatches, op).toBe(0);
    }
  });

  it('e2e phase ratios are js/native medians within rounding', () => {
    for (const root of ['repo', 'mixedFixture']) {
      for (const [phase, p] of Object.entries(rec.bench.roots[root].e2e.phases)) {
        expect(Math.abs(p.speedup - p.jsMedianMs / p.nativeMedianMs), `${root} ${phase}`).toBeLessThanOrEqual(0.01);
      }
    }
  });

  it('the profile was taken before the decision and the decision names its hot spot', () => {
    expect(Date.parse(rec.decision.profiledAt)).toBeLessThanOrEqual(Date.parse(rec.decision.decidedAt));
    expect(rec.profile.jsReferenceCold.topFrames.length).toBeGreaterThan(0);
    expect(rec.decision.jsReferenceHotSpot.nativeOp).toBeTruthy();
    expect(rec.decision.newNativeReplacement).toBeTruthy();
    expect(rec.decision.rationale).toBeTruthy();
  });

  it('the three fixtures are real cargo projects and the workspace plan has a per-member cargo test command', () => {
    for (const name of ['standalone', 'workspace', 'mixed']) {
      expect(rec.fixtures[name].cargo.cargoBuildExit, name).toBe(0);
      expect(rec.fixtures[name].cargo.cargoTestExit, name).toBe(0);
      expect(rec.fixtures[name].cargo.cargoTestsPassed, name).toBeGreaterThan(0);
    }
    const cmds = Object.values(rec.fixtures.workspace.entryPoints.verificationPlan).flatMap((v) => v.commands);
    expect(cmds.some((c) => /^cargo test -p core-lib\b/.test(c))).toBe(true);
    expect(cmds.some((c) => /^cargo test -p cli-app\b/.test(c))).toBe(true);
    expect(rec.fixtures.mixed.entryPoints.verificationPlan['native/src/hash.rs'].commands[0]).toContain('--manifest-path native/Cargo.toml');
    for (const fx of ['standalone', 'workspace', 'mixed']) {
      expect(rec.fixtures[fx].entryPoints.projectIntel.some((e) => /\.rs$/.test(e.path || '')), `${fx} Rust entry point`).toBe(true);
    }
    expect(rec.findings).toEqual([]);
  });

  it('ratios below 1 are recorded rather than dropped', () => {
    const below = rec.decision.slowerThanJs;
    const expectedCount = Object.values(rec.bench.roots).reduce((n, r) => n
      + Object.values(r.ops ?? {}).filter((m) => m.speedup < 1).length
      + Object.values(r.e2e?.phases ?? {}).filter((m) => m.speedup < 1).length, 0);
    expect(below.length).toBe(expectedCount);
  });
});
