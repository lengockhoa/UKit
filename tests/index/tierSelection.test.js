import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// BL-019 (SPEC FR-001): measured reliability → tier selection. deriveTierStats
// builds per-(mode,tier) reliability from joined route↔ledger rows;
// resolveMeasuredTier picks the cheapest tier meeting the floor;
// evaluateTierPromotion gates promote on ≥50 joined ∧ ≥60% agreement ∧
// cheaper-skewing disagreements ∧ no verdict regression; loadTierMap reads the
// derived cache artifact (absent/stale/corrupt → static stays). Tier names
// only — a model ID in the artifact must never reach the route.

import {
  MEASURED_TIER_ORDER,
  deriveTierStats,
  resolveMeasuredTier,
  evaluateTierPromotion,
  buildTierMapArtifact,
  writeTierMap,
  loadTierMap,
  applyMeasuredTier,
} from '../../src/index/tierSelection.js';
import { MODEL_TIER_BY_CONTRACT } from '../../src/core/executionContracts.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-tier-selection-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function joinedRow({ executionMode = 'local-fix', modelTier = 'code', writeSucceeded = true } = {}) {
  return {
    audit: { executionMode, modelTier },
    ledger: { writeSucceeded },
  };
}

function rows(n, fill) {
  return Array.from({ length: n }, () => joinedRow(fill));
}

// Promotion fixture: six modes agree (measured pick == static), one mode
// ('local-fix') disagrees cheaper ('lite' measured reliable) — 80 joined rows,
// 6/7 agreement, all disagreements cheaper, no regression → promote.
function promoteRows() {
  return [
    ...rows(10, { executionMode: 'tiny-fix', modelTier: 'lite' }),
    ...rows(10, { executionMode: 'local-fix', modelTier: 'code' }),
    ...rows(10, { executionMode: 'local-fix', modelTier: 'lite' }),
    ...rows(10, { executionMode: 'local-build', modelTier: 'code' }),
    ...rows(10, { executionMode: 'find-cause', modelTier: 'code' }),
    ...rows(10, { executionMode: 'shared-edit', modelTier: 'code' }),
    ...rows(10, { executionMode: 'map-impact', modelTier: 'code' }),
    ...rows(10, { executionMode: 'review-release', modelTier: 'smart' }),
  ];
}

async function seedTierMap(doc) {
  const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.writeFile(path.join(cacheDir, 'tier-map.json'), JSON.stringify(doc));
  return doc;
}

describe('deriveTierStats', () => {
  it('buckets reliability per (mode,tier) and counts joined rows', () => {
    const stats = deriveTierStats([
      ...rows(8, { executionMode: 'local-fix', modelTier: 'code', writeSucceeded: true }),
      ...rows(2, { executionMode: 'local-fix', modelTier: 'code', writeSucceeded: false }),
      ...rows(5, { executionMode: 'tiny-fix', modelTier: 'lite', writeSucceeded: true }),
      joinedRow({ executionMode: 'local-fix', modelTier: 'gpt-9-ultra', writeSucceeded: true }),
    ]);
    expect(stats.joinedRoutes).toBe(16);
    expect(stats.byModeTier['local-fix|code']).toEqual({ routes: 10, successes: 8, reliability: 0.8 });
    expect(stats.byModeTier['tiny-fix|lite']).toEqual({ routes: 5, successes: 5, reliability: 1 });
    // Model IDs are not a tier vocabulary — the canary row is counted as
    // joined but never lands in a tier bucket.
    expect(stats.byModeTier['local-fix|gpt-9-ultra']).toBeUndefined();
  });

  it('never throws on empty/malformed input', () => {
    expect(deriveTierStats(null)).toEqual({ byModeTier: {}, joinedRoutes: 0 });
    expect(deriveTierStats([null, {}, 'x'])).toEqual({ byModeTier: {}, joinedRoutes: 0 });
  });
});

describe('resolveMeasuredTier', () => {
  const stats = deriveTierStats([
    ...rows(5, { executionMode: 'local-fix', modelTier: 'lite', writeSucceeded: true }),
    ...rows(5, { executionMode: 'local-fix', modelTier: 'code', writeSucceeded: true }),
    // find-cause: lite fails the floor (0.4 < 0.8), code meets it.
    ...rows(5, { executionMode: 'find-cause', modelTier: 'lite', writeSucceeded: false }),
    ...rows(5, { executionMode: 'find-cause', modelTier: 'lite', writeSucceeded: false }),
    ...rows(2, { executionMode: 'find-cause', modelTier: 'lite', writeSucceeded: true }),
    ...rows(9, { executionMode: 'find-cause', modelTier: 'code', writeSucceeded: true }),
    ...rows(1, { executionMode: 'find-cause', modelTier: 'code', writeSucceeded: false }),
  ]);

  it('returns the cheapest tier whose measured reliability meets the floor', () => {
    expect(resolveMeasuredTier({ executionMode: 'local-fix', staticTier: 'code', stats }))
      .toBe('lite');
    expect(resolveMeasuredTier({ executionMode: 'find-cause', staticTier: 'code', stats }))
      .toBe('code');
  });

  it('returns null when no tier meets the floor or data is thin', () => {
    expect(resolveMeasuredTier({ executionMode: 'map-impact', staticTier: 'code', stats }))
      .toBeNull();
    expect(resolveMeasuredTier({ executionMode: 'local-fix', staticTier: 'code', stats: null }))
      .toBeNull();
    // A floor above every measured reliability yields no pick.
    expect(resolveMeasuredTier({
      executionMode: 'local-fix', staticTier: 'code', stats, reliabilityFloor: 1.1,
    })).toBeNull();
  });
});

describe('evaluateTierPromotion', () => {
  const staticMap = MODEL_TIER_BY_CONTRACT;

  it('promotes when every gate passes (case 2)', () => {
    const stats = deriveTierStats(promoteRows());
    const result = evaluateTierPromotion({ stats, staticMap });
    expect(result.decision).toBe('promote');
    expect(result.agreement).toBeCloseTo(6 / 7, 5);
    expect(result.cheaperShare).toBe(1);
    expect(result.regressionFree).toBe(true);
    expect(result.byMode['local-fix']).toBe('lite');
    expect(result.byMode['local-build']).toBe('code');
  });

  it('holds below the 50-joined floor (case 3)', () => {
    const stats = deriveTierStats(rows(30, { executionMode: 'local-fix', modelTier: 'code' }));
    const result = evaluateTierPromotion({ stats, staticMap });
    expect(result.decision).toBe('hold');
    expect(result.reasons).toContain('joined<50');
  });

  it('holds when disagreements skew expensive (case 4)', () => {
    // tiny-fix: static 'lite', but lite fails the floor and 'code' is reliable
    // → measured pick is PRICIER. Everything else agrees.
    const stats = deriveTierStats([
      ...rows(9, { executionMode: 'tiny-fix', modelTier: 'lite', writeSucceeded: false }),
      ...rows(1, { executionMode: 'tiny-fix', modelTier: 'lite', writeSucceeded: true }),
      ...rows(10, { executionMode: 'tiny-fix', modelTier: 'code', writeSucceeded: true }),
      ...rows(10, { executionMode: 'local-fix', modelTier: 'code' }),
      ...rows(10, { executionMode: 'local-build', modelTier: 'code' }),
      ...rows(10, { executionMode: 'find-cause', modelTier: 'code' }),
      ...rows(10, { executionMode: 'shared-edit', modelTier: 'code' }),
      ...rows(10, { executionMode: 'map-impact', modelTier: 'code' }),
      ...rows(10, { executionMode: 'review-release', modelTier: 'smart' }),
    ]);
    const result = evaluateTierPromotion({ stats, staticMap });
    expect(result.agreement).toBeCloseTo(6 / 7, 5);
    expect(result.decision).toBe('hold');
    expect(result.reasons).toContain('disagreements-not-cheaper');
  });

  it('holds on any verdict regression (case 4b)', () => {
    // shared-edit: lite measured 0.8 (meets floor) but static code is 0.9 —
    // the cheaper pick carries lower measured reliability → regression.
    const stats = deriveTierStats([
      ...rows(10, { executionMode: 'tiny-fix', modelTier: 'lite' }),
      ...rows(10, { executionMode: 'local-fix', modelTier: 'code' }),
      ...rows(10, { executionMode: 'local-build', modelTier: 'code' }),
      ...rows(10, { executionMode: 'find-cause', modelTier: 'code' }),
      ...rows(4, { executionMode: 'shared-edit', modelTier: 'lite' }),
      ...rows(1, { executionMode: 'shared-edit', modelTier: 'lite', writeSucceeded: false }),
      ...rows(9, { executionMode: 'shared-edit', modelTier: 'code' }),
      ...rows(1, { executionMode: 'shared-edit', modelTier: 'code', writeSucceeded: false }),
      ...rows(10, { executionMode: 'map-impact', modelTier: 'code' }),
      ...rows(10, { executionMode: 'review-release', modelTier: 'smart' }),
    ]);
    const result = evaluateTierPromotion({ stats, staticMap });
    expect(result.regressionFree).toBe(false);
    expect(result.decision).toBe('hold');
    expect(result.reasons).toContain('regression:shared-edit');
  });

  it('holds when agreement is below 60%', () => {
    // Three modes disagree (all cheaper) → agreement 4/7 ≈ 0.57.
    const stats = deriveTierStats([
      ...rows(10, { executionMode: 'tiny-fix', modelTier: 'lite' }),
      ...rows(10, { executionMode: 'local-fix', modelTier: 'code' }),
      ...rows(10, { executionMode: 'local-fix', modelTier: 'lite' }),
      ...rows(10, { executionMode: 'local-build', modelTier: 'code' }),
      ...rows(10, { executionMode: 'local-build', modelTier: 'lite' }),
      ...rows(10, { executionMode: 'find-cause', modelTier: 'code' }),
      ...rows(10, { executionMode: 'find-cause', modelTier: 'lite' }),
      ...rows(10, { executionMode: 'shared-edit', modelTier: 'code' }),
      ...rows(10, { executionMode: 'map-impact', modelTier: 'code' }),
      ...rows(10, { executionMode: 'review-release', modelTier: 'smart' }),
    ]);
    const result = evaluateTierPromotion({ stats, staticMap });
    expect(result.agreement).toBeCloseTo(4 / 7, 5);
    expect(result.decision).toBe('hold');
    expect(result.reasons).toContain('agreement<0.6');
  });
});

describe('buildTierMapArtifact + writeTierMap + loadTierMap', () => {
  it('round-trips the SPEC §7 artifact shape', async () => {
    const stats = deriveTierStats(promoteRows());
    const artifact = buildTierMapArtifact({ stats, staticMap: MODEL_TIER_BY_CONTRACT });
    expect(artifact.version).toBe(1);
    expect(artifact.joinedRoutes).toBe(80);
    expect(artifact.decision).toBe('promote');
    expect(typeof artifact.derivedAt).toBe('string');
    expect(artifact.byMode['local-fix']).toBe('lite');

    const written = await writeTierMap(tmpDir, artifact);
    expect(written.written).toBe(true);
    const loaded = await loadTierMap(tmpDir);
    expect(loaded.decision).toBe('promote');
    expect(loaded.byMode['local-fix']).toBe('lite');
    expect(loaded.joinedRoutes).toBe(80);
  });

  it('returns null for absent, corrupt, wrong-version, or stale artifacts (case 6)', async () => {
    expect(await loadTierMap(tmpDir)).toBeNull();

    const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(cacheDir, 'tier-map.json'), '{ not json');
    expect(await loadTierMap(tmpDir)).toBeNull();

    await seedTierMap({ version: 2, decision: 'promote', byMode: { 'local-fix': 'lite' } });
    expect(await loadTierMap(tmpDir)).toBeNull();

    await seedTierMap({
      version: 1,
      derivedAt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString(),
      joinedRoutes: 80,
      agreement: 0.9,
      decision: 'promote',
      byMode: { 'local-fix': 'lite' },
    });
    expect(await loadTierMap(tmpDir)).toBeNull();
  });

  it('drops non-tier values so a model ID can never reach a route (case 5)', async () => {
    await seedTierMap({
      version: 1,
      derivedAt: new Date().toISOString(),
      joinedRoutes: 80,
      agreement: 0.9,
      decision: 'promote',
      byMode: { 'local-fix': 'claude-opus-99', 'map-impact': 'lite' },
    });
    const loaded = await loadTierMap(tmpDir);
    expect(loaded.byMode['local-fix']).toBeUndefined();
    expect(loaded.byMode['map-impact']).toBe('lite');
    for (const tier of Object.values(loaded.byMode)) {
      expect(MEASURED_TIER_ORDER).toContain(tier);
    }
  });
});

describe('applyMeasuredTier', () => {
  function routeSummary(executionMode = 'local-fix', modelTier = 'code') {
    return {
      executionMode,
      executionContract: { modelTier, verificationPolicy: 'targeted-if-covered' },
    };
  }

  it('applies the measured tier only when the persisted map says promote', async () => {
    await seedTierMap({
      version: 1,
      derivedAt: new Date().toISOString(),
      joinedRoutes: 80,
      agreement: 0.9,
      decision: 'promote',
      byMode: { 'local-fix': 'lite' },
    });
    const summary = routeSummary();
    const result = await applyMeasuredTier({ projectRoot: tmpDir, routeSummary: summary });
    expect(result.measuredPick).toBe('lite');
    expect(result.promoted).toBe(true);
    expect(summary.measuredTier).toBe('lite');
    expect(summary.executionContract.modelTier).toBe('lite');
  });

  it('keeps the static map authoritative on hold (thin/disagreement data)', async () => {
    await seedTierMap({
      version: 1,
      derivedAt: new Date().toISOString(),
      joinedRoutes: 12,
      agreement: 0.5,
      decision: 'hold',
      byMode: { 'local-fix': 'lite' },
    });
    const summary = routeSummary();
    const result = await applyMeasuredTier({ projectRoot: tmpDir, routeSummary: summary });
    expect(result.promoted).toBe(false);
    expect(result.measuredPick).toBe('lite');
    expect(summary.measuredTier).toBeNull();
    expect(summary.executionContract.modelTier).toBe('code');
  });

  it('emits measuredTier:null and never throws with no artifact (case 6)', async () => {
    const summary = routeSummary();
    const result = await applyMeasuredTier({ projectRoot: tmpDir, routeSummary: summary });
    expect(result.map).toBeNull();
    expect(summary.measuredTier).toBeNull();
    expect(summary.executionContract.modelTier).toBe('code');
  });
});
