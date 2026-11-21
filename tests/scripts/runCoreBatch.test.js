import { describe, it, expect } from 'vitest';
import { assertBatchRunnable } from '../../scripts/release/run-core-batch.mjs';

describe('run-core-batch guard (R5-9)', () => {
  it('accepts a batch of existing files', () => {
    expect(() => assertBatchRunnable(['tests/scripts/runCoreBatch.test.js'])).not.toThrow();
  });
  it('fails when a listed file does not exist (would run 0 tests)', () => {
    expect(() => assertBatchRunnable(['tests/scripts/runCoreBatch.test.js', 'tests/nope/missing.test.js'])).toThrow(/not found.*missing\.test\.js/);
  });
  it('fails on an empty batch (vitest would run the whole suite)', () => {
    expect(() => assertBatchRunnable([])).toThrow(/empty/);
  });
});
