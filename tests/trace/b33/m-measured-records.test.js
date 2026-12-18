// @test-size medium
// Lane M (batch 33, measured-comparison lane) — the two family driving tests over REAL drives, one
// per master sentence (sha-verified against every pooled row's ledger textSha):
//
//   family 018 — "Prefer a measured fast path that meets the same correctness, compatibility, and
//   verification criteria." The test MEASURES a real fast path vs a baseline at the SAME workload:
//   both impact engines (the shipped native prebuild binary via the v2 protocol — the fast path —
//   and the JS twin computeImpact — the baseline) drive the same real repo workload, generated
//   IN-TEST by the real buildCodeIndex over the tracked repo tree copied into a temp dir
//   (self-contained and deterministic — never the gitignored repo .cache/index, the audit defect).
//   The comparison is recorded by the established speed-compare.mjs harness, and each clause of the
//   sentence gets its OWN assertion plus a contrast case proving the criteria have teeth: same
//   correctness (identical cold AND warm classification on both engines; a candidate without
//   accepted evidence on a selected check is refused), same compatibility (fairComparison over
//   workload/checks/authorizations/release criteria/host/config/cache state; a perturbed host or
//   configuration is refused), same verification criteria (proof parity whose verifier runs carry
//   the checks of a REAL scripts/release/verify-release.mjs PASS run over a disposable consumer;
//   a dropped check is named and the verifier's REAL failing run is the newly-failing contrast),
//   and the PREFER clause (chooseApproach picks on measured end-to-end totals; a faster-looking
//   option without end-to-end proof loses). Warm samples, totals and the decision persist into the
//   per-row closure record content (closeRow clause 4), not only into temp files.
//
//   family 028 — "Capture a representative failure or gap through the most direct supported
//   baseline." Four real captures through supported entry points (installed harness), each with the
//   environment and the result recorded: (1) the release verifier (scripts/release/verify-release.mjs,
//   the w108 harness pattern) run against a disposable consumer with a failing yarn stub (run
//   serially, UKIT_VERIFY_CONCURRENCY=1 — natively honored by the shipped verifier — so the recorded
//   failed phase is the first yarn-invoking phase in canonical order, deterministic across runs) — the
//   persisted run record carries the invocation environment, the failed phase and its log; (2) the
//   Sol advisor entry point with a fake codex quota failure (spawn + immediate completion, no
//   sleeps) — status 'unavailable', never a verdict, the failed call persisted in the advisor
//   ledger; (3) the mission plan runtime — an unreconciled mutation intent records the recovery
//   failure ('never replay blindly') through the supported caller; (4) the mission PreToolUse hook —
//   eight background agents admitted, the ninth denied with the recorded reason, exit 2 through the
//   hook chain runner. Representativeness is flip-safe: each accepted row's ledger gap is tied to its
//   capture class by an exact fragment of the row's own recorded gap text, asserted ONLY while the
//   row is still partial (a flipped row carries its tie in the committed closure record). Four rows
//   are honest keep-partial (V5-11/12/13/17 — upgrade graph, delegated-task baseline, lean-pass
//   entry point, pre-change memory baseline). The nine CAPTURE_VERIFIER-tied rows
//   (V5-01/03/05/06/10/14/15/18/19) were restored after the round-3 audit ACCEPTED the serial-capture
//   determinism fix (capture 1 below runs serially with its full determinism assertions; the recorded
//   content is byte-identical across fresh drives and the contrast teeth stay intact), so they close
//   on the CAPTURE_VERIFIER content again.
//
// Cases: 2. The per-row closure bar lives in m-measured-rows-a.test.js (family 018 accepted rows)
// and m-measured-rows-b.test.js (family 028 accepted rows); those files are RED by design until
// apply-b33 commits docs/release/evidence/v5-batch33-closures.json — the only allowed failure there
// is the helpers' missing-evidence error.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resetNativeBackendCache } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { cleanRoots } from '../../mission/_wp3-helpers.js';
import {
  DRIVING, FAMILIES, HOST_BINARY, MEASURED_SENTENCES, sha16, ledgerRow,
  expectGapTie, FRAGMENT_018_ACCEPTED, FRAGMENT_018_KEEP_PARTIAL, CAPTURE_028, FRAGMENT_028_KEEP_PARTIAL,
  ACCEPTED_FAMILIES, measuredDrive, passingVerifierRun, failingVerifierCapture,
  advisorCapture, recoveryCapture, dispatchCapture,
} from './m-measured-helpers.mjs';

// The family driving it() titles are LITERAL single-quoted strings below (the lane never writes
// backtick titles) — they are byte-exact and cited by the lane map keep-partial records as
// test:tests/trace/b33/m-measured-records.test.js#<title>.

const d018 = HOST_BINARY ? describe : describe.skip;

// Condition-based wait is not needed here (every capture completes when its own process/hook call
// returns) — the lane never sleeps.

afterEach(cleanRoots);
beforeEach(() => { resetNativeBackendCache(); });
afterEach(() => { resetNativeBackendCache(); });

d018('b33 lane M, family 018 — measured fast path vs baseline at the same real workload', () => {
  it('family 018: the native impact fast path and the JS baseline drive the same real repo workload, and the measured comparison records the same correctness, the same compatibility and the same verification criteria with the preference chosen on the measured totals', async () => {
    // sentence identity: sha256(master sentence) prefix equals the ledger textSha of every pooled row
    for (const w of FAMILIES['018']) {
      expect(sha16(MEASURED_SENTENCES['018']), `${w}:018 textSha`).toBe(ledgerRow(w, '018').textSha);
    }
    // flip-safe gap ties: every pooled row's own recorded gap names the proof shape the lane drives
    // for it (accepted: the generic recorded-artifact gap; keep-partial: the precise unmet clause)
    for (const w of FAMILIES['018']) {
      const fragment = FRAGMENT_018_ACCEPTED[w] ?? FRAGMENT_018_KEEP_PARTIAL[w];
      expect(fragment, `${w}:018 has a recorded tie fragment`).toBeTruthy();
      expectGapTie(w, '018', fragment, `${w}:018 ledger gap names its proof shape`);
    }

    // the REAL drive: workload generated in-test (real buildCodeIndex over the tracked repo tree in
    // a temp dir), both engines cold + 3 real warm samples each, recorded by the established harness
    const drive = await measuredDrive();
    expect(drive.workload.generatedInTemp, 'the workload is generated in a temp dir, not the gitignored repo cache').toBe(true);
    expect(drive.workload.edges, 'the generated import graph is non-empty').toBeGreaterThan(0);
    expect(drive.workload.testsMap, 'the generated tests map is non-empty').toBeGreaterThan(0);

    // ---- clause 1: same correctness — both engines classify the real workload identically, cold
    // AND warm (the drive refuses to record a comparison whose sides disagree)
    expect(drive.canon.cold.length, 'a canonical cold classification was recorded').toBeGreaterThan(2);

    // ---- clause 2: same compatibility — the comparison is fair (same workload, selected checks,
    // authorizations, release criteria, host, configuration and cache state) and the verdict is a
    // real measured one from our own samples, never an assumption
    expect(drive.fair).toEqual({ fair: true, reasons: [] });
    expect(drive.claim.status, 'the comparison is measured, not open').toBe('measured');
    expect(drive.claim.result.verdict).toMatch(/^(faster|slower|equal)$/);
    expect(Number.isFinite(drive.claim.result.baselineMs) && drive.claim.result.baselineMs > 0, 'a real recorded baseline median').toBe(true);
    expect(Number.isFinite(drive.claim.result.candidateMs) && drive.claim.result.candidateMs > 0, 'a real recorded candidate median').toBe(true);
    // teeth: a side on a different host or configuration is not a comparable fast path
    expect(drive.teeth.hostTooth).toMatchObject({ status: 'open', prerequisite: 'host differs' });
    expect(drive.teeth.configTooth).toMatchObject({ status: 'open', prerequisite: 'configuration differs' });
    // correctness tooth: a candidate without accepted evidence on a selected check is refused, named
    expect(drive.teeth.noEvidenceTooth).toMatchObject({ verdict: 'not-accepted', reasons: ['check impact-parity-warm has no accepted evidence on the candidate'] });

    // ---- clause 3: same verification criteria — proof parity whose verifier runs carry the checks
    // of a REAL verify-release PASS run (never hand-built literals)
    expect(drive.realVerifier.result, 'the release verifier really ran to PASS').toBe('passed');
    expect(drive.realVerifier.gate).toBe('pass');
    expect(Object.keys(drive.realVerifier.checks).length, 'the real run recorded checks for every official phase').toBeGreaterThan(3);
    expect(drive.parity).toEqual({ parity: true, reasons: [] });
    // teeth: a dropped check on the candidate breaks verification parity and is named
    expect(drive.teeth.droppedKey, 'the dropped tooth removed one real recorded check').toBeTruthy();
    expect(drive.teeth.droppedTooth.reasons).toEqual([`checks not run on candidate: ${drive.teeth.droppedKey}`]);
    // tooth from the REAL failing verifier run: the newly failing phase is named
    expect(drive.teeth.failRunTooth.parity).toBe(false);
    expect(drive.teeth.failRunTooth.reasons.join(' ')).toMatch(/newly failing on candidate/);

    // ---- the PREFER clause: the choice is made on measured end-to-end totals among proof-carrying
    // options, never on an isolated-stage speedup
    const faster = drive.content.totalsMs.candidate < drive.content.totalsMs.baseline ? 'native-fast-path' : 'js-baseline';
    expect(drive.pick.chosen, `the measured winner (${faster}) is chosen on recorded totals`).toBe(faster);
    // tooth: a faster-looking option without end-to-end proof loses with the concrete reason
    expect(drive.trap.chosen).toBe('measured');
    expect(drive.trap.looksFasterButLost).toEqual(['looks-fast-no-proof']);

    // the measured content that persists into the per-row closure records carries the real numbers
    expect(drive.content.warmSamplesMs.candidate.length, '3 real warm samples on the fast path').toBe(3);
    expect(drive.content.warmSamplesMs.baseline.length, '3 real warm samples on the baseline').toBe(3);
  }, 30_000);
});

describe('b33 lane M, family 028 — representative failure capture through the most direct supported baseline', () => {
  it('family 028: representative failures are captured through the most direct supported baseline entry points with the environment and the result recorded', async () => {
    // sentence identity for every pooled row (including the four honest keep-partial rows)
    for (const w of FAMILIES['028']) {
      expect(sha16(MEASURED_SENTENCES['028']), `${w}:028 textSha`).toBe(ledgerRow(w, '028').textSha);
    }
    // representativeness tie (flip-safe): every accepted 028 row names exactly one capture class, and
    // the tied fragment is an exact substring of the row's own recorded ledger gap text — asserted
    // only while the row is partial; flipped rows carry the tie in the closure record
    const tied = new Set();
    for (const [w, [cls, fragment]] of Object.entries(CAPTURE_028)) {
      const item = `${w}:028`;
      expect(ACCEPTED_FAMILIES['028'], `${item} is an accepted row`).toContain(w);
      expectGapTie(w, '028', fragment, `${item}: ledger gap names the ${cls} fragment`);
      expect(tied.has(item), `${item} tied to exactly one capture class`).toBe(false);
      tied.add(item);
    }
    const accepted = ACCEPTED_FAMILIES['028'].map((w) => `${w}:028`);
    expect([...tied].sort(), 'every accepted 028 row is tied to a capture class').toEqual([...accepted].sort());
    // the four keep-partial rows stay untied, and their own gaps name the unrepresented class
    for (const w of ['V5-11', 'V5-12', 'V5-13', 'V5-17']) {
      expect(tied.has(`${w}:028`), `${w}:028 is an honest keep-partial (untied)`).toBe(false);
      expectGapTie(w, '028', FRAGMENT_028_KEEP_PARTIAL[w], `${w}:028 gap names the unrepresented failure class`);
    }

    // ---- capture 1: the release verifier (the most direct supported baseline entry point) against a
    // disposable consumer with a failing yarn stub, run serially (concurrency 1). Env + result are
    // recorded in the persisted run record: invocation (node/platform/arch/osRelease/cpus/probe
    // config), failed phase, gate.
    const failing = await failingVerifierCapture();
    expect(failing.run.result, 'the recorded result is a failure').toBe('failed');
    expect(failing.run.gate).toMatchObject({ decision: 'refuse' });
    // the environment is recorded (probe config + toolchain of the executing runtime); the run is
    // serial, which is what makes the recorded failed phase deterministic
    expect(failing.invocation.config).toMatchObject({ UKIT_VERIFY_PROBE: 'b33-m028', UKIT_VERIFY_CONCURRENCY: '1' });
    expect(failing.content.env.config.UKIT_VERIFY_CONCURRENCY, 'the persisted capture content records the serial run').toBe('1');
    expect(failing.invocation.platform).toBe(process.platform);
    expect(failing.invocation.node).toBe(process.version);
    // the captured failure itself is recorded: the failed phase + its log carry the real output
    expect(failing.failedIdx, 'a failed phase is recorded').toBeGreaterThan(-1);
    expect(failing.phaseLog.includes('yarn stub boom: 3 failing'), 'the captured failure output is stored in the phase log').toBe(true);
    expect(failing.content.result.status, 'the capture content records the failure').toBe('failed');
    // content/checks consistency: the recorded failedPhase is exactly the first failing recorded phase
    const firstFailKey = Object.entries(failing.checks).find(([, v]) => v === 'fail')?.[0];
    expect(firstFailKey, 'the recorded checks contain the failing phase').toBeTruthy();
    expect(failing.content.result.failedPhase, 'the recorded failedPhase is the first failing recorded phase').toBe(firstFailKey.slice(firstFailKey.indexOf(': ') + 2));

    // ---- capture 2: reviewer unavailability through the Sol advisor entry point (the supported
    // advisor harness: fake codex on PATH over a temp git repo; the call completes when the spawned
    // process exits — no sleeps). Env (projectRoot, PATH override, captured call log) and result
    // (unavailable status, quota reason, persisted failed call) are recorded; never a verdict.
    const advisor = await advisorCapture();
    expect(advisor.result.status).toBe('unavailable');
    expect(advisor.result.unavailableReason).toBe('quota');
    expect(advisor.result.reason).toMatch(/quota/);
    expect(advisor.result.assessment ?? advisor.result.verdict ?? null, 'availability is never approval').toBeNull();
    expect(advisor.ledgerCall, 'the failed advisor call is persisted').toMatchObject({ status: 'failed', reason: 'quota' });
    expect(advisor.fakeLogText.trim().length > 0, 'the captured call is recorded in the env log').toBe(true);
    expect(advisor.content.result.status, 'the capture content records the unavailability').toBe('unavailable');

    // ---- capture 3: a representative recovery failure through the mission plan runtime (the
    // supported caller): a mutation intent without its receipt records the unreconciled state, the
    // next step is reconcile (never replay), and the reconcile action names the recovery rule.
    const recovery = await recoveryCapture();
    expect(recovery.nextKind, 'the recorded gap is unreconciled: recover, never replay').toBe('reconcile-mutation');
    expect(recovery.actions).toMatch(/never replay/);
    expect(recovery.content.result.status, 'the capture content records the recovery gap').toBe('reconcile-mutation');

    // ---- capture 4: a representative denial through the mission PreToolUse hook (the supported
    // hook-chain caller): eight background agents admitted, the ninth denied with the recorded
    // reason, and the chain runner turns the deny into exit 2.
    const dispatch = await dispatchCapture();
    expect(dispatch.admitted.length, 'eight background agents admitted').toBe(8);
    expect(dispatch.deny.permissionDecision, 'the captured gap is a real recorded denial').toBe('deny');
    expect(dispatch.deny.permissionDecisionReason).toBe('8 subagents already running for this task; wait for one to finish or run it inline.');
    expect(dispatch.chainCode, 'the hook chain runner turns the deny into exit 2').toBe(2);
    expect(dispatch.content.result.status, 'the capture content records the denial').toBe('deny');

    // the real PASS run backing the 018 verification-criteria clause comes from the same real
    // verifier entry point (never a hand-built literal)
    const pass = await passingVerifierRun();
    expect(pass.result).toBe('passed');
    expect(pass.gate).toBe('pass');
  }, 30_000);
});
