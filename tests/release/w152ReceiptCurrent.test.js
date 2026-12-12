// @test-size medium
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanup, fixture, forge, guardWithReceipt, passing, verify } from './w152VerifierHarness.js';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';

afterAll(cleanup);
const { root, bin } = fixture('3.4.72');
passing(bin);
const { evidence } = verify(root, bin);
const result = path.join(evidence, 'result.json');
import { releaseSteps } from '../../scripts/release/release-steps.mjs';
const run4 = () => releaseSteps[4].label;
const base = () => ({ schema: 'ukit-release-review-receipt/1', version: '3.4.72', candidate: candidateFingerprint(root) });

describe('w152 an exact matching current receipt', () => {
  // V5-10 #278
  it('a receipt for another candidate is refused as fingerprint drift even though verification passed', () => {
    const g = guardWithReceipt(root, result, { ...base(), candidate: 'oldfingerprint' });
    expect(g.status).toBe(1);
    expect(g.out).toContain('receipt fingerprint drift: receipt oldfingerprint !== current candidate');
  });
  // V5-10 #278
  it('a receipt for another version is refused as candidate identity mismatch', () => {
    const g = guardWithReceipt(root, result, { ...base(), version: '3.4.71' });
    expect(g.out).toContain("receipt targets version '3.4.71' but package.json is '3.4.72'");
  });
  // V5-10 #278
  it('a receipt of another schema is refused before its verdict is read', () => {
    const g = guardWithReceipt(root, result, { ...base(), schema: 'other/1' });
    expect(g.out).toContain("review receipt schema 'other/1' is not 'ukit-release-review-receipt/1'");
  });
  // V5-10 #278
  it('an exactly matching receipt gets past identity and is only then judged on its verdict content', () => {
    const g = guardWithReceipt(root, result, base());
    expect(g.out).not.toMatch(/fingerprint drift|candidate identity mismatch|schema/);
    expect(g.out).toContain('final delta verdict must be exactly APPROVED');
  });
  // V5-10 #278
  it('dependents come first: a matching receipt cannot rescue a run whose phases are not all verified', () => {
    const broken = forge(evidence, (run) => { run.phases[4].nativeExitCode = 1; });
    const g = guardWithReceipt(root, broken, base());
    expect(g.status).toBe(1);
    expect(g.out).toContain(`phase '${run4()}' did not end in native exit 0`);
    expect(g.out).not.toContain('verdict');
  });
});
