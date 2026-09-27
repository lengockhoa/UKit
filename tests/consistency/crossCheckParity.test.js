import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// TASK-C85-016 (BL-016), case 8: canonical↔mirror parity lock for the adaptive
// cross-check depth matrix. The mirror cannot import src/, so this test pins
// the export surface and asserts identical depths on shared fixtures.

import * as canonical from '../../src/index/crossCheckMatrix.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIRROR_PATH = path.join(
  root,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'cross-check-matrix.mjs',
);

const EXPECTED_EXPORTS = [
  'CROSS_CHECK_DEPTHS',
  'CROSS_CHECK_RISK_LEVELS',
  'CROSS_CHECK_RELIABILITY_LEVELS',
  'CROSS_CHECK_EVIDENCE_QUALITIES',
  'CROSS_CHECK_MATRIX',
  'resolveCrossCheckDepth',
];

const FIXTURES = [
  // ARCH case (a): trusted model + strong evidence, low risk → none.
  {
    riskFloor: { floor: 'none', codes: [] },
    implementerReliability: 'trusted',
    evidenceQuality: 'strong',
  },
  // ARCH case (b): needs-oversight + thin evidence → review-round.
  {
    riskFloor: 'low',
    implementerReliability: 'needs-oversight',
    evidenceQuality: 'thin',
    implementer: { modelFamily: 'impl' },
    reviewer: { modelFamily: 'other' },
  },
  // ARCH case (c): high-risk overrides reliability → escalate.
  {
    riskFloor: { floor: 'high-risk', codes: ['auth-surface'] },
    implementerReliability: 'trusted',
    evidenceQuality: 'strong',
  },
  // No independent reviewer → runnable + stated limit.
  {
    riskFloor: 'low',
    implementerReliability: 'needs-oversight',
    evidenceQuality: 'thin',
    reviewer: null,
  },
  // Missing hooks → runnable + stated limit.
  {
    riskFloor: 'medium',
    implementerReliability: 'unknown',
    evidenceQuality: 'missing-hooks',
  },
  // Maintainer override clamps.
  {
    riskFloor: 'low',
    implementerReliability: 'needs-oversight',
    evidenceQuality: 'thin',
    reviewer: { modelFamily: 'other' },
    overrides: { maxDepth: 'runnable' },
  },
];

describe('cross-check-matrix.mjs parity with src/index/crossCheckMatrix.js', () => {
  it('exposes the identical export surface', async () => {
    const mirror = await import(MIRROR_PATH);
    for (const name of EXPECTED_EXPORTS) {
      expect(mirror[name], `missing export ${name}`).toBeDefined();
      expect(typeof mirror[name], `export type ${name}`).toBe(typeof canonical[name]);
    }
    expect(mirror.CROSS_CHECK_DEPTHS).toEqual(canonical.CROSS_CHECK_DEPTHS);
    expect(mirror.CROSS_CHECK_MATRIX).toEqual(canonical.CROSS_CHECK_MATRIX);
  });

  it('the mirror never imports src/ (self-contained mirror)', () => {
    const source = fs.readFileSync(MIRROR_PATH, 'utf8');
    expect(source).not.toMatch(/from ['"][^'"]*src\//);
    expect(source).not.toMatch(/import\([^)]*src\//);
  });

  it('depths and reasons are identical on shared fixtures', async () => {
    const mirror = await import(MIRROR_PATH);
    for (const fixture of FIXTURES) {
      const expected = canonical.resolveCrossCheckDepth(fixture);
      const actual = mirror.resolveCrossCheckDepth(fixture);
      expect(actual.depth).toBe(expected.depth);
      expect(actual.reasons).toEqual(expected.reasons);
    }
  });
});
