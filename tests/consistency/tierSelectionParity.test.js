import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// BL-019 (SPEC FR-001): canonical↔mirror divergence guard for the measured
// tier module — same contract as tests/consistency/routeResolverParity.test.js.
// template_project/.claude/ukit/index/tier-selection.mjs cannot import src/,
// so the export surface and the resolution/promotion behavior are pinned
// identical between the twins; a drifted twin would silently route hook-path
// projects off a different measured map.

import * as canonical from '../../src/index/tierSelection.js';
import { MODEL_TIER_BY_CONTRACT } from '../../src/core/executionContracts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIRROR_PATH = path.join(root, 'template_project/.claude/ukit/index/tier-selection.mjs');

const loadMirror = () => import(MIRROR_PATH);

const PINNED_EXPORTS = [
  'MEASURED_TIER_ORDER',
  'TIER_MAP_PATH_REL',
  'deriveTierStats',
  'resolveMeasuredTier',
  'evaluateTierPromotion',
  'buildTierMapArtifact',
  'writeTierMap',
  'loadTierMap',
  'applyMeasuredTier',
];

function joinedRow({ executionMode = 'local-fix', modelTier = 'code', writeSucceeded = true } = {}) {
  return { audit: { executionMode, modelTier }, ledger: { writeSucceeded } };
}

const FIXTURE_ROWS = [
  ...Array.from({ length: 10 }, () => joinedRow({ executionMode: 'tiny-fix', modelTier: 'lite' })),
  ...Array.from({ length: 10 }, () => joinedRow({ executionMode: 'local-fix', modelTier: 'code' })),
  ...Array.from({ length: 10 }, () => joinedRow({ executionMode: 'local-fix', modelTier: 'lite' })),
  ...Array.from({ length: 10 }, () => joinedRow({ executionMode: 'local-build', modelTier: 'code' })),
  ...Array.from({ length: 10 }, () => joinedRow({ executionMode: 'find-cause', modelTier: 'code' })),
  ...Array.from({ length: 10 }, () => joinedRow({ executionMode: 'shared-edit', modelTier: 'code' })),
  ...Array.from({ length: 10 }, () => joinedRow({ executionMode: 'map-impact', modelTier: 'code' })),
  ...Array.from({ length: 10 }, () => joinedRow({ executionMode: 'review-release', modelTier: 'smart' })),
];

describe('tier-selection.mjs export surface stays locked to the canonical module', () => {
  it('exports every pinned symbol with the same type', async () => {
    const mirror = await loadMirror();
    for (const name of PINNED_EXPORTS) {
      expect(mirror[name], `mirror export ${name}`).toBeDefined();
      expect(typeof mirror[name], `mirror export ${name} type`).toBe(typeof canonical[name]);
    }
  });

  it('carries the identical tier vocabulary and artifact path', async () => {
    const mirror = await loadMirror();
    expect(mirror.MEASURED_TIER_ORDER).toEqual(canonical.MEASURED_TIER_ORDER);
    expect(mirror.TIER_MAP_PATH_REL).toEqual(canonical.TIER_MAP_PATH_REL);
  });
});

describe('tier-selection twins resolve identically (behavioral parity)', () => {
  it('deriveTierStats produces identical buckets', async () => {
    const mirror = await loadMirror();
    expect(mirror.deriveTierStats(FIXTURE_ROWS)).toEqual(canonical.deriveTierStats(FIXTURE_ROWS));
    expect(mirror.deriveTierStats(null)).toEqual(canonical.deriveTierStats(null));
  });

  it('resolveMeasuredTier picks the same tier on the same stats', async () => {
    const mirror = await loadMirror();
    const stats = canonical.deriveTierStats(FIXTURE_ROWS);
    for (const mode of ['tiny-fix', 'local-fix', 'map-impact', 'unknown-mode']) {
      const args = { executionMode: mode, staticTier: MODEL_TIER_BY_CONTRACT[mode] ?? null, stats };
      expect(mirror.resolveMeasuredTier(args), `measured pick for ${mode}`)
        .toBe(canonical.resolveMeasuredTier(args));
    }
  });

  it('evaluateTierPromotion returns identical gate decisions + reasons', async () => {
    const mirror = await loadMirror();
    for (const rows of [FIXTURE_ROWS, FIXTURE_ROWS.slice(0, 20), []]) {
      const stats = canonical.deriveTierStats(rows);
      expect(mirror.evaluateTierPromotion({ stats, staticMap: MODEL_TIER_BY_CONTRACT }))
        .toEqual(canonical.evaluateTierPromotion({ stats, staticMap: MODEL_TIER_BY_CONTRACT }));
    }
  });
});
