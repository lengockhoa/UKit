// @test-size medium
// V5-13 lane 6 — measured comparisons, workstream: native replacement (rows 164..172).
// Measure class: every case runs the REAL native backend over the shipped prebuild (installed by the
// canonical src/native/prebuilds.js helper) plus one memoized real drive shared by the rows.
import { afterAll, describe, it } from 'vitest';
import {
  expectGapTie, expectRowIdentity, nativeReplacementDrive, teardownLane6Drives, title,
} from './helpers-lane6.js';

afterAll(teardownLane6Drives);

describe('V5-13 lane 6 — native replacement (measured)', () => {
  it(title('164', 'driven: the canonical helper reuses the one installed native path over a real tree'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:164';
    expectRowIdentity('164', title('164', 'driven: the canonical helper reuses the one installed native path over a real tree'), label);
    expectGapTie('164', label);
    const d = await nativeReplacementDrive();
    const r = d.reuse;
    if (!(r.installedBinaryCount === 1 && r.duplicateNativePaths === 0)) throw new Error(`164: the canonical install must be the ONE native path (binaries ${r.installedBinaryCount})`);
    if (!(r.reusedHelper === 'installNativePrebuild (src/native/prebuilds.js)' && r.canonicalOwner.includes('native.mjs'))) throw new Error(`164: the record must name the real canonical helpers (${r.reusedHelper} | ${r.canonicalOwner})`);
    if (!(r.manifestProtocol === 1 && r.ops.includes('hash') && r.ops.includes('strip'))) throw new Error(`164: the real ops must include the ones the drive uses (${JSON.stringify(r.ops)})`);
    if (!(r.capabilities.includes('hash') && r.capabilities.includes('strip') && r.realOpCovered === 6)) throw new Error(`164: the handshake and the real op must cover the drive tree (${JSON.stringify(r.capabilities)}, covered ${r.realOpCovered})`);
    if (!(d.backend.ok === true && d.backend.source === 'installed')) throw new Error(`164: the shipped prebuild must resolve as the installed backend (${JSON.stringify(d.backend)})`);
  });

  it(title('168', 'driven: the mismatched source identity is detected, refused, reconciled, then used'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:168';
    expectRowIdentity('168', title('168', 'driven: the mismatched source identity is detected, refused, reconciled, then used'), label);
    expectGapTie('168', label);
    const d = await nativeReplacementDrive();
    const m = d.mismatch;
    if (!(m.unreconciledMismatches === 1 && m.detectedRel.endsWith('m0.js'))) throw new Error(`168: the mutated source identity must be the one real mismatch (${m.unreconciledMismatches} at ${m.detectedRel})`);
    if (!(m.reconciledMismatches === 0 && m.usableOnlyAfterReconcile)) throw new Error('168: after reconciliation both sides must match on every file');
    if (m.order.join(',') !== 'detect-mismatch,refuse-unreconciled-result,reconcile-both-sides,use-reconciled-result') throw new Error(`168: the order must be detect -> refuse -> reconcile -> use (${m.order.join(',')})`);
    if (!(m.scopeTeeth.verifierNoFpReasons.includes('baseline verifier run has no candidate fingerprint'))) throw new Error(`168: a result with no bound candidate identity must be refused before use (${JSON.stringify(m.scopeTeeth.verifierNoFpReasons)})`);
    if (!(m.scopeTeeth.sameCandidateReasons.includes('both runs are on the same candidate'))) throw new Error(`168: a before/after pair without a real candidate change must be refused (${JSON.stringify(m.scopeTeeth.sameCandidateReasons)})`);
    if (!(m.scopeTeeth.partitionExcluded.length === 1 && /materially different workload/.test(m.scopeTeeth.partitionExcluded[0].rationale))) throw new Error(`168: the out-of-scope run must be excluded with its rationale (${JSON.stringify(m.scopeTeeth.partitionExcluded)})`);
  });

  it(title('169', 'driven: the verified result hands off with precise outstanding prerequisites'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:169';
    expectRowIdentity('169', title('169', 'driven: the verified result hands off with precise outstanding prerequisites'), label);
    expectGapTie('169', label);
    const d = await nativeReplacementDrive();
    const h = d.handoff;
    if (!(h.verified.length === 5 && h.verified.every((v) => /^[0-9a-f]{64}$/.test(v.sha256)))) throw new Error(`169: every covered slot must hand off a real digest (${h.verified.length})`);
    if (h.tooLargeMappedNull !== true) throw new Error('169: the too-large slot must map to null, not a fabricated digest');
    if (!(h.outstanding.length === 2 && h.outstanding.every((s) => s.rel && s.reason.length > 0))) throw new Error(`169: every outstanding prerequisite must be precise (${JSON.stringify(h.outstanding)})`);
    if (!(h.outstanding[1].jsDecision === 'threw' || h.outstanding[1].jsDecision === 'null-no-digest')) throw new Error(`169: the missing slot must be decided without a fabricated digest (${h.outstanding[1].jsDecision})`);
    if (!(h.outstanding[0].jsDecision === 'js-reference-digest')) throw new Error(`169: the too-large slot must carry the real JS-reference decision (${h.outstanding[0].jsDecision})`);
  });

  it(title('170', 'driven: the installed entry point resolves to the caller that actually owns the operation'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:170';
    expectRowIdentity('170', title('170', 'driven: the installed entry point resolves to the caller that actually owns the operation'), label);
    expectGapTie('170', label);
    const d = await nativeReplacementDrive();
    const c = d.callerChain;
    if (c.installedEntryIsPackageCopy !== true) throw new Error(`170: the driven entry point must be the installed package copy (${c.installedEntry})`);
    if (!(c.binInsideInstalledProject && c.backendSource === 'installed')) throw new Error(`170: the owning binary must live inside the installed project (${c.resolvedBin})`);
    if (c.opsExecuted !== 4) throw new Error(`170: the installed owner must really run the op over the tree (${c.opsExecuted})`);
    if (c.ownerModule !== 'template_project/.claude/ukit/index/lib/native.mjs') throw new Error(`170: the record must name the real owning module (${c.ownerModule})`);
  });

  it(title('171', 'driven: the real manifest and entry-point schema verified against the installed binary'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:171';
    expectRowIdentity('171', title('171', 'driven: the real manifest and entry-point schema verified against the installed binary'), label);
    expectGapTie('171', label);
    const d = await nativeReplacementDrive();
    const s = d.schema;
    if (s.checksumVerified !== true) throw new Error('171: the installed binary must match the real manifest checksum');
    if (s.protocolVersion !== 1) throw new Error(`171: the real protocol version must be 1 (${s.protocolVersion})`);
    if (!(s.manifestFields.includes('platform') && s.manifestFields.includes('protocol') && s.manifestFields.includes('sha256') && s.manifestFields.includes('source'))) throw new Error(`171: the record must carry the real manifest schema (${s.manifestFields.join('/')})`);
    if (s.entryPoints.length !== 3) throw new Error(`171: the real entry points must be named (${JSON.stringify(s.entryPoints)})`);
    if (!s.entryPoints.every((e) => e.includes('native.mjs') || e.includes('prebuilds.js'))) throw new Error('171: every named entry point must be a real repository module');
  });

  it(title('172', 'driven: capability and input changes between decision and execution are really inspected'), { timeout: 300_000 }, async () => {
    const label = 'V5-13:172';
    expectRowIdentity('172', title('172', 'driven: capability and input changes between decision and execution are really inspected'), label);
    expectGapTie('172', label);
    const d = await nativeReplacementDrive();
    const m = d.midFlight;
    if (!(m.capabilityChange.nativeReturnedNull === true && m.capabilityChange.reason === 'disabled')) throw new Error(`172: the removed capability must resolve as disabled with a null native answer (${JSON.stringify(m.capabilityChange)})`);
    if (m.capabilityChange.fallbackDigestsMatchDecision !== true) throw new Error('172: the JS fallback must still produce the decided digests — no fabricated data');
    if (!(m.inputChange.leftOut === true && m.inputChange.remainingCovered === 3 && m.inputChange.deletedRel.endsWith('d0.js'))) throw new Error(`172: the deleted input must be left out of the real native answer (${JSON.stringify(m.inputChange)})`);
    if (!(m.lastStatus && typeof m.lastStatus === 'object')) throw new Error(`172: the real last-status must be recorded (${JSON.stringify(m.lastStatus)})`);
    if (!(d.stripParity.matched === true && d.stripParity.files === 6)) throw new Error('172: the other canonical op must keep parity over the same tree');
  });
});
