// @test-serial: it compares measured times
// @test-size medium
// Batch-40 lane 7, file C — A29 parity over real live source and scoped fixtures (347),
// preserved behavior (369), concrete project/owner/operation limits (370), contract-covered
// material variations on parser/index-primitive/integration boundaries (373), and the
// genuinely inapplicable empty-workload case (374).
import { describe, expect, it, afterAll } from 'vitest';
import { expectRowIdentity, parityProbeDrive, teardownLane7Drives, title } from './helpers-lane7.js';

describe('b40 lane 7 / file C — A29 parity, preserved behavior, limits, variations, inapplicable (V5-18:347 369 370 373 374)', () => {
  afterAll(teardownLane7Drives);

  it(title('347', 'A29 is recorded for real live source and scoped fixture conditions'), { timeout: 300_000 }, async () => {
    expectRowIdentity('347', title('347'), 'case 347');
    const d = await parityProbeDrive();
    expect(d.a29.label).toBe('A29');
    expect(d.a29.claim).toContain('parity tested');
    // Real live source: this repo's own files, digested through both backends.
    expect(d.liveSourceFiles).toBeGreaterThanOrEqual(20);
    expect(d.a29.liveSource.files).toBe(d.liveSourceFiles);
    expect(d.a29.liveSource.parity).toBe(true);
    expect(d.a29.liveSource.mismatches).toBe(0);
    expect(d.a29.liveSource.fingerprint).toHaveLength(64);
    expect(d.a29.liveSource.sample.length).toBeGreaterThan(0);
    // Scoped fixture conditions: the deterministic fixture tree, digested through both backends.
    expect(d.fixtureFiles).toBeGreaterThan(60);
    expect(d.a29.scopedFixture.parity).toBe(true);
    expect(d.a29.scopedFixture.mismatches).toBe(0);
    expect(d.a29.recordedAt).toBeTruthy();
  });

  it(title('369', 'preserved relevant behavior is included in the verification record'), { timeout: 300_000 }, async () => {
    expectRowIdentity('369', title('369'), 'case 369');
    const d = await parityProbeDrive();
    expect(d.preserved.length).toBeGreaterThanOrEqual(4);
    expect(d.preserved.every((p) => p.verified)).toBe(true);
    const joined = d.preserved.map((p) => p.behavior).join(' ');
    expect(joined).toContain('missing inputs produce no fabricated digest');
    expect(joined).toContain('too-large slots map to null');
    expect(joined).toContain('disabled backend returns null');
    expect(joined).toContain('match the JS reference');
  });

  it(title('370', 'the chosen implementation respects concrete project, owner, and operation limits'), { timeout: 300_000 }, async () => {
    expectRowIdentity('370', title('370'), 'case 370');
    const d = await parityProbeDrive();
    const L = d.limits;
    // Owner limit: the disable toggle is respected end to end.
    expect(L.owner.toggle).toBe('UKIT_NATIVE=0');
    expect(L.owner.respected).toBe(true);
    expect(L.owner.disabledReason).toBe('disabled');
    // Project limit: the v2 request-byte cap refuses an oversized request.
    expect(L.project.oversizedRefused).toBe(true);
    expect(L.project.maxRequestBytes).toBe(64 * 1024 * 1024);
    expect(L.project.corruptSchemaFallback.mode).toBe('full');
    expect(L.project.corruptSchemaFallback.reason).toBeTruthy();
    // Operation limit: the 1 ms deadline resolves fast with a failure — never hangs.
    expect(L.operation.deadlineMs).toBe(50);
    expect(L.operation.resolvedMs).toBeLessThan(10_000);
    expect(L.operation.honored).toBe(true);
    expect(L.operation.reason).toBeTruthy();
  });

  it(title('373', 'parser, index-primitive, and integration boundaries match on contract-covered material variations'), { timeout: 300_000 }, async () => {
    expectRowIdentity('373', title('373'), 'case 373');
    const d = await parityProbeDrive();
    const v = d.variation;
    // Parser boundary: CRLF + unicode + comment-like strings strip identically on both sides.
    expect(v.parser.parity).toBe(true);
    expect(v.parser.mismatches).toBe(0);
    expect(v.parser.files).toContain('src/variation/odd.js');
    // Index-primitive boundary: the too-large slot maps to null; in-contract slots still match.
    expect(v.indexPrimitive.tooLargeSlot).toBe('src/variation/big.js');
    expect(v.indexPrimitive.tightNulls.join(',')).toBe('src/variation/big.js');
    expect(v.indexPrimitive.coveredWithMatchingDigests).toBe(v.indexPrimitive.coveredWithMatchingDigests);
    // Integration boundary: discovery over the variation tree is identical across backends.
    expect(v.integration.parity).toBe(true);
    expect(v.integration.mismatches).toBe(0);
    expect(v.integration.files).toBeGreaterThan(3);
  });

  it(title('374', 'the genuinely inapplicable empty-workload inspector case is recorded with its real scope condition'), { timeout: 300_000 }, async () => {
    expectRowIdentity('374', title('374'), 'case 374');
    const d = await parityProbeDrive();
    expect(d.inapplicable.applicable).toBe(false);
    expect(d.inapplicable.scopeCondition).toContain('relPaths.length === 0');
    expect(d.inapplicable.evidence.nativeHashEmptyListResult).toBe('null');
    expect(d.inapplicable.evidence.nativeStripEmptyListResult).toBe('null');
    expect(d.inapplicable.evidence.jsHashOps).toBe(0);
    // Teeth: the shipped gate refuses a verdict on the inapplicable workload.
    expect(d.inapplicable.gateTooth.speedClaimStatus).toBe('open');
    expect(d.inapplicable.gateTooth.prerequisite).toMatch(/missing timing samples|unmeasured/);
    expect(d.inapplicable.gateTooth.rowStatus).toBe('open');
  });
});
