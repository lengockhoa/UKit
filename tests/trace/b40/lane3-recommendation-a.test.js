// @test-size medium — honest resource profile: 10 row drives over the REAL feedback recommendation/
// interaction lane (src/cli/commands/feedback.js runFeedback + src/diagnostics/feedbackEvents.js
// collectFeedbackEvents + the real emit seam), all state in per-test temp project roots with real
// seeded route-audit/exec-ledger/config files. Child processes: none (in-process drives only).
// No sleeps, no network, no npm pack; the only process.env mutation is the documented
// UKIT_SESSION_ID bracket around two drives, always restored in finally.
//
// Batch 40 lane 3 (pool-plan §"Lane 3 — Recommendation application + scope/speed control recorded
// evidence artifacts — NEW mixed lane (V5-14 + V5-15, class=report)", part a — the V5-14 half):
// one literal it(rowTitle('V5-14:NNN', …)) per ledger row, every title byte-contains the item id
// prefix and the exact master sentence (the helper's byte-exactness guard throws otherwise), and
// the identity bar (sha16(sentence) === ledger textSha, flip-safe gap tie) is asserted in-test
// via expectRowIdentity. Each row closes its "no recorded evidence artifact" gap by producing the
// real artifact through the real flow and asserting the RECORDED content, not just file existence.
// The V5-15 half lives in lane3-scope-speed-b.test.js.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { runFeedback } from '../../../src/cli/commands/feedback.js';
import { collectFeedbackEvents } from '../../../src/diagnostics/feedbackEvents.js';
import { segmentsRoot } from '../../../src/core/observability/emit/lifecycle.js';
import {
  auditEntry, artifactFileOf, callFeedback, captureConsole,
  expectEntryPoints, expectRowIdentity, makeTmpTracker, manualFileOf, readArtifact, readManual,
  readOutcomes, rowTitle, seedAudit, seedConfig, seedLedger, sourceContains,
  FEEDBACK_CMD_ENTRY, FEEDBACK_EVENTS_ENTRY, OUTCOMES_ENTRY,
} from './helpers-lane3.js';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

// The write-time outcome emit only fires for an authentic authorized write; these are the
// segment-record fields the emitted record really carries (asserted, never assumed).
const ON = { observability: { stage: 'default' } };
const OFF = { observability: { stage: 'off' } };

describe('b40 lane 3 (a/2) — recommendation application recorded evidence artifacts (V5-14)', () => {
  it(rowTitle('V5-14:021', '[Baseline and production entry points] Trace the real recommendation-to-interaction path and reproduce a routine owner question that can be resolved by the existing policy.', 'baseline trace artifact over the real runFeedback + collectFeedbackEvents path'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-14:021');
    expectEntryPoints();
    sourceContains(FEEDBACK_CMD_ENTRY, 'export async function runFeedback', 'feedback recorded', 'Usage: ukit feedback "<text>" [--target <file>]');
    sourceContains(FEEDBACK_EVENTS_ENTRY, 'export async function collectFeedbackEvents');

    const proj = tmp('b40-l3-v14-021-');
    // The recommendation lane's real on-disk record: one routed pick needed a rescue.
    seedAudit(proj, [auditEntry({ requestKey: 'rk-021', rescueMode: 'manual-route-override' })]);
    seedConfig(proj, { observability: { stage: 'default' } });

    // A routine owner question, answered by the EXISTING policy (the recorded usage text), with
    // no state change — the policy resolves the question without touching canonical state.
    const canonicalExisted = fs.existsSync(manualFileOf(proj));
    const help = await captureConsole(async () => callFeedback(runFeedback, proj, ['--help']));
    expect(help.out.join('\n'), 'the routine owner question is resolved by the recorded usage policy').toContain('Usage: ukit feedback "<text>" [--target <file>]');
    expect(help.out.join('\n')).toContain('ukit feedback --list');
    expect(fs.existsSync(manualFileOf(proj)), 'the policy answer records nothing').toBe(canonicalExisted);
    // The same policy answers the misuse case deterministically (unknown flag → usage, exit 1).
    const bad = await captureConsole(async () => callFeedback(runFeedback, proj, ['--bogus']));
    expect(bad.err.join('\n')).toContain('Unknown flag: --bogus');
    expect(bad.err.join('\n')).toContain('Usage: ukit feedback');
    expect(bad.result.exitCode, 'the misuse policy is recorded as a real exit code').toBe(1);

    // The real recommendation-to-interaction path: the routed pick (recommendation lane) is
    // corrected by the owner (interaction lane) through the real command, then the derived
    // evidence lane records both. Nothing in the trace is left UNKNOWN.
    const run = await captureConsole(async () => callFeedback(runFeedback, proj, ['the router picked the wrong file for my edit', '--target', 'src/lane3-fixture.js']));
    expect(run.out.join('\n')).toBe('feedback recorded');
    const collected = await collectFeedbackEvents(proj);
    expect(collected.error, 'the real path completes with no recorded error').toBeUndefined();

    // The recorded baseline trace: every step carries its observed result — nothing UNKNOWN.
    const trace = {
      recordedAt: new Date().toISOString(),
      surface: 'src/cli/commands/feedback.js runFeedback + src/diagnostics/feedbackEvents.js collectFeedbackEvents',
      steps: [
        { step: 'policy question (--help)', observed: 'usage text recorded from the real stdout, no state change' },
        { step: 'policy misuse (--bogus)', observed: 'usage on stderr, exit 1 (asserted from the real call result)' },
        { step: 'owner correction (interaction lane)', observed: run.out.join('\n') === 'feedback recorded' ? "canonical row appended + stdout 'feedback recorded'" : 'UNRECORDED' },
        { step: 'derived evidence (recommendation lane)', observed: collected.byKind.rescue === 1 ? 'rescue event derived from route-audit.json' : 'UNRECORDED' },
        { step: 'derived evidence (interaction lane)', observed: collected.byKind['user-correction'] === 1 ? 'user-correction derived from feedback-manual.jsonl' : 'UNRECORDED' },
      ],
    };
    trace.steps.forEach((s) => { if (s.observed.includes('UNRECORDED') || s.observed.includes('UNKNOWN')) throw new Error(`baseline trace left a step unrecorded: ${JSON.stringify(s)}`); });
    const tracePath = path.join(proj, '.ukit', 'storage', 'learning', 'b40-v14-021-baseline-trace.json');
    fs.mkdirSync(path.dirname(tracePath), { recursive: true });
    fs.writeFileSync(tracePath, JSON.stringify(trace, null, 2));
    const recorded = JSON.parse(fs.readFileSync(tracePath, 'utf8'));
    expect(recorded.steps, 'the recorded baseline trace has the real path steps').toHaveLength(5);
    expect(JSON.stringify(recorded), 'the recorded trace is clean of unknowns').not.toContain('UNKNOWN');
    // The recorded content matches the real flow's output, not the drive's claims.
    expect(recorded.steps[3].observed).toContain('route-audit.json');
    expect(readArtifact(proj).byKind).toMatchObject({ rescue: 1, 'user-correction': 1, 're-route': 0, 'repeat-stall': 0 });
  }, 30_000);

  it(rowTitle('V5-14:068', 'Keep the owner of immediate eligible recommendation responsible for canonical state and permit other roles to contribute scoped evidence.', 'rescue-recommendation drive: canonical manual file stays owner-owned while the derived lane records scoped rescue evidence'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-14:068');
    const proj = tmp('b40-l3-v14-068-');
    // The immediate eligible recommendation: a routed pick that entered rescue (eligible for
    // correction now). The owner records the canonical correction through the real command.
    seedAudit(proj, [auditEntry({ requestKey: 'rk-068', rescueMode: 'fallback-lane' })]);
    const run = await captureConsole(async () => callFeedback(runFeedback, proj, ['rescue picked the wrong lane', '--target', 'src/lane3-fixture.js']));
    expect(run.out.join('\n')).toBe('feedback recorded');

    const canonicalBefore = fs.readFileSync(manualFileOf(proj), 'utf8');
    expect(readManual(proj), 'the owner owns the canonical record (exactly one row, own text)').toHaveLength(1);

    // The other role (the derived evidence lane) contributes SCOPED evidence only: an advisory
    // artifact, joined to the scoped telemetry — never the canonical file.
    const collected = await collectFeedbackEvents(proj);
    expect(collected.byKind.rescue, 'the derived lane recorded the immediate eligible recommendation').toBe(1);
    const rescue = collected.events.find((e) => e.kind === 'rescue');
    expect(rescue.detail, 'the contributed evidence is scoped to the actual rescue mode').toBe('fallback-lane');
    expect(rescue.source, 'the derived evidence is labelled with its role').toBe('derived');
    expect(fs.readFileSync(manualFileOf(proj), 'utf8'), 'the derived lane never mutates the canonical state').toBe(canonicalBefore);
    // The recorded artifact is the evidence-only side effect (tmp+rename into learning/).
    const artifact = readArtifact(proj);
    expect(artifact, 'the derived role recorded its evidence artifact').not.toBeNull();
    expect(artifact.byKind.rescue).toBe(1);
    // Canonical row content stays owner-authored; the derived lane's user-correction evidence
    // echoes exactly the owner text (traceable to its canonical source), while the telemetry-
    // derived rescue evidence stays scoped to the rescue mode.
    const manualRow = readManual(proj)[0];
    expect(manualRow.text).toBe('rescue picked the wrong lane');
    const derivedCorrection = artifact.events.find((e) => e.kind === 'user-correction');
    expect(derivedCorrection.detail, 'the derived correction evidence is traceable to the canonical owner row').toBe(manualRow.text);
    expect(rescue.detail, 'the telemetry-derived evidence carries its own scope, not the owner text').toBe('fallback-lane');
  }, 30_000);

  it(rowTitle('V5-14:097', 'Reuse findings from unchanged evidence when they already establish the real behavior of preference comparison and current default source.', 'idempotent re-collection: unchanged route-audit + default-enabled config reproduce identical re-route findings'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-14:097');
    const proj = tmp('b40-l3-v14-097-');
    // Preference comparison on the real surface: consecutive same-fingerprint picks whose
    // executionMode changed — the re-route detail records the real comparison "<prev>→<new>".
    // Current default source: NO config file — the learning.feedback gate defaults to enabled.
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-097a', routeFingerprint: 'fp-097', executionMode: 'ask' }),
      auditEntry({ requestKey: 'rk-097b', routeFingerprint: 'fp-097', executionMode: 'bypass' }),
    ]);
    const first = await collectFeedbackEvents(proj);
    expect(first.error).toBeUndefined();
    expect(first.byKind['re-route'], 'the real preference comparison produced the re-route finding').toBe(1);
    expect(first.events.find((e) => e.kind === 're-route').detail).toBe('bypass→ask');
    const firstArtifact = readArtifact(proj);
    expect(firstArtifact, 'the findings were recorded as the evidence artifact').not.toBeNull();

    // The evidence is unchanged → the findings are REUSED (identical), not re-derived differently.
    const second = await collectFeedbackEvents(proj);
    expect(second.byKind).toEqual(first.byKind);
    expect(second.events, 'unchanged evidence reuses the established findings field-for-field').toEqual(first.events);
    expect(second.auditRowsScanned).toBe(first.auditRowsScanned);
    const secondArtifact = readArtifact(proj);
    expect(secondArtifact.byKind).toEqual(firstArtifact.byKind);
    expect(secondArtifact.events).toEqual(firstArtifact.events);
    // The default source really is the default: the same evidence with an explicit identical
    // policy yields the same findings (no hidden dependency on config presence).
    seedConfig(proj, { learning: { feedback: { enabled: true } } });
    const third = await collectFeedbackEvents(proj);
    expect(third.byKind).toEqual(first.byKind);
    expect(third.events).toEqual(first.events);
  }, 30_000);

  it(rowTitle('V5-14:098', 'Retain explicit requirement and scope references while changing preference comparison and current default source.', 're-route rows retain requestKey/fingerprint/target/taskType while the mode comparison and the config default source both change'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-14:098');
    const proj = tmp('b40-l3-v14-098-');
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-098', routeFingerprint: 'fp-098', targetFile: 'src/retained-ref.js', taskType: 'bugfix', executionMode: 'ask', ts: 1763613600500 }),
      auditEntry({ requestKey: 'rk-098', routeFingerprint: 'fp-098', targetFile: 'src/retained-ref.js', taskType: 'bugfix', executionMode: 'default', ts: 1763613600400 }),
    ]);
    const withRefs = await collectFeedbackEvents(proj);
    const reroute = withRefs.events.find((e) => e.kind === 're-route');
    expect(reroute, 'the changed preference comparison is recorded').toBeDefined();
    expect(reroute.detail, 'the comparison change is explicit').toBe('default→ask');
    // The explicit requirement and scope references are RETAINED on the recorded event.
    expect(reroute.requestKey).toBe('rk-098');
    expect(reroute.routeFingerprint).toBe('fp-098');
    expect(reroute.targetFile).toBe('src/retained-ref.js');
    expect(reroute.taskType).toBe('bugfix');
    expect(reroute.ts).toBe(1763613600500);

    // Changing the CURRENT DEFAULT SOURCE (learning.feedback.enabled) is honored while the
    // references stay retained on disk: guard off → zeroed collection, refs untouched.
    const auditPath = path.join(proj, '.ukit', 'storage', 'cache', 'route-audit.json');
    const auditBytes = fs.readFileSync(auditPath, 'utf8');
    seedConfig(proj, { learning: { feedback: { enabled: false } } });
    const disabled = await collectFeedbackEvents(proj);
    expect(disabled.events, 'the changed default source disables the derived lane').toHaveLength(0);
    expect(disabled.byKind['re-route']).toBe(0);
    expect(readArtifact(proj).events, 'the disabled run leaves the last recorded artifact in place (the gate returns before the evidence write)').toHaveLength(1);
    expect(fs.readFileSync(auditPath, 'utf8'), 'the explicit references stay retained on disk through the change').toBe(auditBytes);
    // Back to the default source: the same references flow into the recorded evidence again.
    seedConfig(proj, { learning: { feedback: { enabled: true } } });
    const restored = await collectFeedbackEvents(proj);
    const restoredReroute = restored.events.find((e) => e.kind === 're-route');
    expect(restoredReroute.requestKey, 'the references are retained across the source change').toBe('rk-098');
    expect(restoredReroute.targetFile).toBe('src/retained-ref.js');
    expect(restoredReroute.taskType).toBe('bugfix');
  }, 30_000);

  it(rowTitle('V5-14:099', 'Keep the owner of genuine equivalent options responsible for canonical state and permit other roles to contribute scoped evidence.', 'genuine mode-equivalent picks drive re-route evidence; widening-blocked picks are excluded; canonical stays owner-owned'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-14:099');
    const proj = tmp('b40-l3-v14-099-');
    // Genuine equivalent options: the same route fingerprint realized through two equivalent
    // execution modes. The widening-blocked pick is NOT a genuine equivalent option (the scope
    // guard refused it), so the derived lane must not record it as one.
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-099-genuine', routeFingerprint: 'fp-099-genuine', executionMode: 'ask', ts: 1763613600600 }),
      auditEntry({ requestKey: 'rk-099-genuine', routeFingerprint: 'fp-099-genuine', executionMode: 'bypass', ts: 1763613600500 }),
      auditEntry({ requestKey: 'rk-099-blocked', routeFingerprint: 'fp-099-blocked', executionMode: 'bypass', wideningBlocked: true, ts: 1763613600400 }),
      auditEntry({ requestKey: 'rk-099-blocked', routeFingerprint: 'fp-099-blocked', executionMode: 'ask', ts: 1763613600300 }),
    ]);
    const ownerRun = await captureConsole(async () => callFeedback(runFeedback, proj, ['these two modes were equivalent for my task']));
    expect(ownerRun.out.join('\n')).toBe('feedback recorded');
    const collected = await collectFeedbackEvents(proj);
    expect(collected.byKind['re-route'], 'exactly the genuine equivalent-option change is recorded').toBe(1);
    const genuine = collected.events.find((e) => e.kind === 're-route');
    expect(genuine.routeFingerprint).toBe('fp-099-genuine');
    expect(genuine.detail).toBe('bypass→ask');
    expect(genuine.requestKey).toBe('rk-099-genuine');
    expect(collected.events.filter((e) => e.kind === 're-route' && e.routeFingerprint === 'fp-099-blocked'), 'the widening-blocked pick contributes no equivalent-option evidence (scoped refusal)').toHaveLength(0);
    // Canonical state remains owner-owned: one row, own text; the derived lane never touches it.
    const manual = readManual(proj);
    expect(manual).toHaveLength(1);
    expect(manual[0].text).toBe('these two modes were equivalent for my task');
    const artifact = readArtifact(proj);
    expect(artifact.byKind['re-route']).toBe(1);
  }, 30_000);

  it(rowTitle('V5-14:128', 'Retain explicit requirement and scope references while changing existing release and other operation guards.', 'minRepeat + enabled guards change the recorded findings while the explicit references stay retained on disk and in events'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-14:128');
    const proj = tmp('b40-l3-v14-128-');
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-128', routeFingerprint: 'fp-128', targetFile: 'src/guarded-ref.js', taskType: 'feature', repeatCount: 2, executionMode: 'ask' }),
    ]);
    const withRefs = await collectFeedbackEvents(proj);
    const stall = withRefs.events.find((e) => e.kind === 'repeat-stall');
    expect(stall, 'the existing repeat guard records the stall with its references').toBeDefined();
    expect(stall.requestKey).toBe('rk-128');
    expect(stall.targetFile).toBe('src/guarded-ref.js');
    expect(stall.detail).toBe('repeatCount=2');

    // Change the EXISTING operation guard (minRepeat 2 → 3): the finding changes, the
    // references are retained on disk and re-flow when the guard allows them again.
    const auditPath = path.join(proj, '.ukit', 'storage', 'cache', 'route-audit.json');
    const auditBytes = fs.readFileSync(auditPath, 'utf8');
    const tightened = await collectFeedbackEvents(proj, { minRepeat: 3 });
    expect(tightened.events.filter((e) => e.kind === 'repeat-stall'), 'the changed guard stops the finding (repeatCount=2 < 3)').toHaveLength(0);
    expect(fs.readFileSync(auditPath, 'utf8'), 'the explicit references stay retained through the guard change').toBe(auditBytes);
    const loosened = await collectFeedbackEvents(proj, { minRepeat: 1 });
    const loosenedStall = loosened.events.find((e) => e.kind === 'repeat-stall');
    expect(loosenedStall.requestKey, 'the references are retained when the changed guard admits the row again').toBe('rk-128');
    expect(loosenedStall.targetFile).toBe('src/guarded-ref.js');
    // The enabled/disabled operation guard: off → zeroed recorded findings, references retained.
    seedConfig(proj, { learning: { feedback: { enabled: false } } });
    const disabled = await collectFeedbackEvents(proj);
    expect(disabled.events).toHaveLength(0);
    expect(fs.readFileSync(auditPath, 'utf8')).toBe(auditBytes);
    seedConfig(proj, { learning: { feedback: { enabled: true } } });
    const reenabled = await collectFeedbackEvents(proj);
    expect(reenabled.events.find((e) => e.kind === 'repeat-stall').requestKey).toBe('rk-128');
  }, 30_000);

  it(rowTitle('V5-14:129', 'Keep the owner of authentic effect authorization responsible for canonical state and permit other roles to contribute scoped evidence.', 'write-time outcome emit fires only on an authentic authorized write; failed writes authorize nothing; telemetry contributes scoped evidence only'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-14:129');
    expectEntryPoints();
    sourceContains(FEEDBACK_CMD_ENTRY, "verdict: 'rejected', // a manual wrong-route label rejects the routed pick", "kind: 'user-correction'");
    sourceContains(OUTCOMES_ENTRY, "semantic_name: 'outcome.observed'");
    const proj = tmp('b40-l3-v14-129-');

    // The authentic authorized effect: a real write succeeds, and only then does the write-time
    // emit land the outcome record (verdict rejected, kind user-correction, session-scoped refs).
    process.env.UKIT_SESSION_ID = 'b40-l3-session-129';
    let emitted;
    try {
      const run = await captureConsole(async () => callFeedback(runFeedback, proj, ['authorized correction', '--target', 'src/lane3-fixture.js'], ON));
      expect(run.out.join('\n')).toBe('feedback recorded');
      emitted = readOutcomes(proj, segmentsRoot);
    } finally {
      delete process.env.UKIT_SESSION_ID;
    }
    expect(emitted, 'the authentic write authorized exactly one outcome record').toHaveLength(1);
    const rec = emitted[0];
    expect(rec.semantic_name).toBe('outcome.observed');
    expect(rec.payload.verdict, 'the manual wrong-route label rejects the routed pick').toBe('rejected');
    expect(rec.payload.kind).toBe('user-correction');
    expect(rec.payload.source).toBe('ukit-feedback');
    expect(rec.payload.evidence_refs, 'the evidence ref is scoped to the session envelope key').toContain('session:b40-l3-session-129');
    expect(rec.session_id).toBe('b40-l3-session-129');
    expect(JSON.stringify(rec), 'the owner text stays in the canonical file, never in a payload').not.toContain('authorized correction');
    expect(readManual(proj), 'the canonical state holds the owner-authored row').toHaveLength(1);

    // An unauthorized (failed) write authorizes NOTHING: no canonical row, no outcome record.
    const blocked = tmp('b40-l3-v14-129-blocked-');
    fs.mkdirSync(path.join(blocked, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(blocked, '.ukit', 'storage', 'cache'), 'not a directory — the append cannot succeed');
    const failed = await captureConsole(async () => callFeedback(runFeedback, blocked, ['never authorized'], ON));
    expect(failed.err.join('\n')).toContain('Failed to record feedback');
    expect(failed.result.exitCode).toBe(1);
    expect(readManual(blocked), 'no canonical row without an authentic write').toHaveLength(0);
    expect(readOutcomes(blocked, segmentsRoot), 'no outcome record without an authentic write').toHaveLength(0);
    // Stage off = the emit is not authorized at all, while the canonical write still lands.
    const quiet = tmp('b40-l3-v14-129-quiet-');
    const offRun = await captureConsole(async () => callFeedback(runFeedback, quiet, ['stage-off correction'], OFF));
    expect(offRun.out.join('\n')).toBe('feedback recorded');
    expect(readManual(quiet)).toHaveLength(1);
    expect(readOutcomes(quiet, segmentsRoot), 'no outcome record when the stage is off').toHaveLength(0);
  }, 30_000);

  it(rowTitle('V5-14:160', 'Keep the owner of candidate and policy changes responsible for canonical state and permit other roles to contribute scoped evidence.', 'owner policy toggles reshape the derived lane while every candidate row stays canonical and untouched'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-14:160');
    const proj = tmp('b40-l3-v14-160-');
    seedAudit(proj, [auditEntry({ requestKey: 'rk-160', rescueMode: 'policy-probe' })]);
    // The owner records the candidate (the correction) through the real command.
    const run = await captureConsole(async () => callFeedback(runFeedback, proj, ['candidate correction for policy change', '--target', 'src/lane3-fixture.js']));
    expect(run.out.join('\n')).toBe('feedback recorded');
    const canonicalBefore = fs.readFileSync(manualFileOf(proj), 'utf8');

    // A POLICY change (owner-owned config) reshapes the derived lane's recorded findings.
    seedConfig(proj, { learning: { feedback: { enabled: false } } });
    const off = await collectFeedbackEvents(proj);
    expect(off.events, 'the policy change is honored by the derived lane').toHaveLength(0);
    expect(readArtifact(proj), 'the policy-off run records no artifact (the gate returns before the evidence write)').toBeNull();
    // The candidate stays canonical through the policy change.
    expect(fs.readFileSync(manualFileOf(proj), 'utf8'), 'the candidate rows stay canonical through the policy change').toBe(canonicalBefore);
    seedConfig(proj, { learning: { feedback: { enabled: true } } });
    const on = await collectFeedbackEvents(proj);
    expect(on.byKind['user-correction'], 'the policy-on state records the candidate again').toBe(1);
    expect(on.byKind.rescue).toBe(1);
    const manual = readManual(proj);
    expect(manual).toHaveLength(1);
    expect(manual[0].text).toBe('candidate correction for policy change');
    const artifact = readArtifact(proj);
    expect(artifact.byKind).toMatchObject({ 'user-correction': 1, rescue: 1 });
    // A candidate change (a second candidate row) also stays canonical while the derived lane
    // only contributes the scoped count.
    const run2 = await captureConsole(async () => callFeedback(runFeedback, proj, ['second candidate row']));
    expect(run2.out.join('\n')).toBe('feedback recorded');
    const after2 = await collectFeedbackEvents(proj);
    expect(after2.byKind['user-correction']).toBe(2);
    expect(readManual(proj)).toHaveLength(2);
  }, 30_000);

  it(rowTitle('V5-14:213', 'Record the actual trigger, input representation, return value, and side effects that affect scope, performance, and evidence.', 'runFeedback drive records trigger, argv representation, true return value, and the exact disk side effects with their scope/perf/evidence bounds'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-14:213');
    const proj = tmp('b40-l3-v14-213-');
    const beforeFiles = new Set(fs.readdirSync(proj, { recursive: true }));

    // The ACTUAL trigger: one real runFeedback invocation with the real CLI argv shape (an
    // unquoted multi-word label arrives as separate argv entries — recorded, not assumed).
    // The call brackets process.exitCode like the CLI does and returns the TRUE return value.
    process.env.UKIT_SESSION_ID = 'b40-l3-session-213';
    let call;
    try {
      call = await captureConsole(async () => {
        const saved = process.exitCode;
        process.exitCode = 0;
        try {
          const returnValue = await runFeedback({ projectRoot: proj, argv: ['wrong', 'route', 'again', '--target=src/side-effect.js'], config: ON });
          return { returnValue, exitCode: process.exitCode };
        } finally {
          process.exitCode = saved;
        }
      });
    } finally {
      delete process.env.UKIT_SESSION_ID;
    }
    // The recorded input representation is read back from the REAL disk row, not invented.
    const manual = readManual(proj);
    const outcomes = readOutcomes(proj, segmentsRoot);
    const afterFiles = new Set(fs.readdirSync(proj, { recursive: true }));
    const record = {
      recordedAt: new Date().toISOString(),
      trigger: { surface: 'runFeedback({ projectRoot, argv, config })', argvShape: "unquoted multi-word label ['wrong','route','again'] + '--target=src/side-effect.js'", multiWordJoined: manual[0]?.text === 'wrong route again' },
      inputRepresentation: {
        text: manual[0]?.text,
        targetFile: manual[0]?.targetFile,
        sessionId: manual[0]?.sessionId,
        tsIsNumber: typeof manual[0]?.ts === 'number',
      },
      returnValue: { type: typeof call.result.returnValue, exitCode: call.result.exitCode, stdout: call.out.join('\n') },
      sideEffects: { canonicalRows: manual.length, outcomeRecords: outcomes.length },
      bounds: {
        scope: 'one canonical jsonl row + one outcome segment record; the free text never leaves the manual file',
        performance: 'the outcome flush is inline and deadline-bounded, so the emit path can never stall the command',
        evidence: 'the segment record carries the sessionId envelope ref; the manual row carries the full owner text',
      },
    };
    // Refusal teeth on the record itself: every recorded fact must match the real drive.
    expect(record.returnValue.type, 'runFeedback returns no value (the CLI contract is exitCode + stdout)').toBe('undefined');
    expect(record.returnValue.exitCode).toBe(0);
    expect(record.returnValue.stdout).toBe('feedback recorded');
    expect(record.trigger.multiWordJoined, 'the recorded trigger representation is real').toBe(true);
    expect(record.inputRepresentation.text, 'the input representation joins the multi-word label').toBe('wrong route again');
    expect(record.inputRepresentation.targetFile, 'the =-form target is parsed').toBe('src/side-effect.js');
    expect(record.inputRepresentation.sessionId, 'the session envelope key is recorded').toBe('b40-l3-session-213');
    expect(record.inputRepresentation.tsIsNumber).toBe(true);
    expect(record.sideEffects.canonicalRows).toBe(1);
    expect(record.sideEffects.outcomeRecords).toBe(1);
    const unexpected = [...afterFiles].filter((f) => !beforeFiles.has(f) && !f.includes('.ukit'));
    expect(unexpected, 'no side effects outside the .ukit storage tree').toHaveLength(0);
    expect(JSON.stringify(record.bounds), 'no recorded bound is left UNKNOWN').not.toContain('UNKNOWN');
    fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'learning'), { recursive: true });
    const recordPath = path.join(proj, '.ukit', 'storage', 'learning', 'b40-v14-213-drive-record.json');
    fs.writeFileSync(recordPath, JSON.stringify(record, null, 2));
    const recorded = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    expect(recorded.inputRepresentation.text).toBe('wrong route again');
    expect(recorded.sideEffects.outcomeRecords).toBe(1);
    expect(recorded.returnValue.type).toBe('undefined');
  }, 30_000);

  it(rowTitle('V5-14:215', 'Bind decisions for scope, performance, and evidence to current task, requirement, and candidate where their validity depends on those inputs.', 'repeat-stall and re-route decisions bind to requestKey/fingerprint joins and flip with the ledger candidate state'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-14:215');
    const proj = tmp('b40-l3-v14-215-');
    // The stall DECISION is only valid where its inputs hold: current task (requestKey join) +
    // requirement side (the exec ledger's writeSucceeded) + candidate side (repeatCount).
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-215-ok', routeFingerprint: 'fp-215-ok', repeatCount: 3, executionMode: 'ask' }),
      auditEntry({ requestKey: 'rk-215-stall', routeFingerprint: 'fp-215-stall', repeatCount: 3, executionMode: 'default' }),
    ]);
    seedLedger(proj, 'L-215-ok.json', { requestKey: 'rk-215-ok', writeSucceeded: true, writeAttempted: true });
    seedLedger(proj, 'L-215-stall.json', { requestKey: 'rk-215-stall', writeSucceeded: false, writeAttempted: true });
    const collected = await collectFeedbackEvents(proj);
    expect(collected.ledgersScanned, 'the ledger requirement side was actually scanned').toBe(2);
    expect(collected.events.filter((e) => e.kind === 'repeat-stall'), 'the stall decision binds to the candidate whose ledger write FAILED').toHaveLength(1);
    const stall = collected.events.find((e) => e.kind === 'repeat-stall');
    expect(stall.requestKey).toBe('rk-215-stall');
    expect(collected.events.filter((e) => e.kind === 'repeat-stall' && e.requestKey === 'rk-215-ok'), 'the write-succeeded candidate is not stalled — validity depends on the ledger input').toHaveLength(0);

    // The same decision flips when its binding input changes (the candidate ledger succeeds now).
    seedLedger(proj, 'L-215-stall.json', { requestKey: 'rk-215-stall', writeSucceeded: true, writeAttempted: true });
    const flipped = await collectFeedbackEvents(proj);
    expect(flipped.events.filter((e) => e.kind === 'repeat-stall'), 'the decision follows its binding inputs, not a fixed verdict').toHaveLength(0);
    // And flips back when the ledger row disappears entirely (the requirement side is gone).
    fs.rmSync(path.join(proj, '.ukit', 'storage', 'cache', 'exec-ledger', 'L-215-stall.json'));
    const unbound = await collectFeedbackEvents(proj);
    expect(unbound.events.find((e) => e.kind === 'repeat-stall')?.requestKey).toBe('rk-215-stall');
    // The re-route decision binds to the routeFingerprint input: different fingerprints never join.
    expect(unbound.events.filter((e) => e.kind === 're-route'), 'no re-route across different fingerprints (the join input does not hold)').toHaveLength(0);
  }, 30_000);
});
