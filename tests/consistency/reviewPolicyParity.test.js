import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// TASK-C85-015 (BL-015), case 8: canonical↔mirror parity lock for the review
// decision policy evaluator. The mirror cannot import src/, so this test pins
// the export surface and asserts identical verdicts on shared fixtures.

import * as canonical from '../../src/index/reviewPolicy.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MIRROR_PATH = path.join(
  root,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'review-policy.mjs',
);

const EXPECTED_EXPORTS = [
  'REVIEW_POLICY_ACTIONS',
  'SUSPICION_SIGNAL_CATALOGUE',
  'DEFAULT_REVIEW_ROUND_CAP',
  'DEFAULT_FIX_LOOP_THRESHOLD',
  'evaluateReviewPolicy',
];

const FIXTURES = [
  {
    doneCriteria: [
      { name: 'component written', status: 'verified' },
      { name: 'wired into usage flow', status: 'verified' },
    ],
    signals: {},
    round: 0,
    cap: 2,
  },
  {
    doneCriteria: [{ name: 'reachable in usage flow', status: 'missing' }],
    signals: { 'unwired-component': true },
    round: 0,
    cap: 2,
  },
  {
    doneCriteria: [{ name: 'repro-after (pass)', status: 'missing' }],
    signals: {},
    fixLoopCount: 3,
    round: 0,
    cap: 2,
  },
  {
    doneCriteria: [{ name: 'behavioral verification', status: 'claimed' }],
    signals: {},
    round: 2,
    cap: 2,
  },
];

describe('review-policy.mjs parity with src/index/reviewPolicy.js', () => {
  it('exposes the identical export surface', async () => {
    const mirror = await import(MIRROR_PATH);
    for (const name of EXPECTED_EXPORTS) {
      expect(mirror[name], `missing export ${name}`).toBeDefined();
      expect(typeof mirror[name], `export type ${name}`).toBe(typeof canonical[name]);
    }
    expect(mirror.REVIEW_POLICY_ACTIONS).toEqual(canonical.REVIEW_POLICY_ACTIONS);
    expect(mirror.SUSPICION_SIGNAL_CATALOGUE).toEqual(canonical.SUSPICION_SIGNAL_CATALOGUE);
    expect(mirror.DEFAULT_REVIEW_ROUND_CAP).toBe(canonical.DEFAULT_REVIEW_ROUND_CAP);
  });

  it('the mirror never imports src/ (self-contained mirror)', () => {
    const source = fs.readFileSync(MIRROR_PATH, 'utf8');
    expect(source).not.toMatch(/from ['"][^'"]*src\//);
    expect(source).not.toMatch(/import\([^)]*src\//);
  });

  it('verdicts are identical on shared fixtures', async () => {
    const mirror = await import(MIRROR_PATH);
    for (const fixture of FIXTURES) {
      const expected = canonical.evaluateReviewPolicy(fixture);
      const actual = mirror.evaluateReviewPolicy(fixture);
      expect(actual.action).toBe(expected.action);
      expect(actual.namedCheck).toBe(expected.namedCheck);
      expect(actual.signalsHit).toEqual(expected.signalsHit);
      expect(actual.reviewRounds).toBe(expected.reviewRounds);
      expect(actual.missingEvidence).toEqual(expected.missingEvidence);
    }
  });
});
