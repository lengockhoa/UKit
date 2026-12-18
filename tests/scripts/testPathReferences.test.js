// @test-size small
import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HEAVY_FIRST } from '../../scripts/release/heavy-first.mjs';

// Regression (SKILL-DEFECTS 2026-12-07): a split test file left its old path in
// live run-order lists; the batch planner then silently lost its heavy slot.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('live test-path references', () => {
  it('every HEAVY_FIRST entry exists on disk', () => {
    expect(HEAVY_FIRST.filter((f) => !existsSync(path.join(ROOT, f)))).toEqual([]);
  });
});
