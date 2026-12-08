import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// TASK-C85-015 (BL-015), case 8: the review decision policy evaluator lives only in the
// shipped mirror (it cannot import src/); this test pins its export surface.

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

describe('review-policy.mjs export surface and self-containment', () => {
  it('exposes the expected export surface', async () => {
    const mirror = await import(MIRROR_PATH);
    for (const name of EXPECTED_EXPORTS) {
      expect(mirror[name], `missing export ${name}`).toBeDefined();
    }
  });

  it('the mirror never imports src/ (self-contained mirror)', () => {
    const source = fs.readFileSync(MIRROR_PATH, 'utf8');
    expect(source).not.toMatch(/from ['"][^'"]*src\//);
    expect(source).not.toMatch(/import\([^)]*src\//);
  });
});
