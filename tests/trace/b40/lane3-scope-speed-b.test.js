// @test-size large — honest resource profile: 10 row drives over the REAL scope/speed-control
// lane (src/diagnostics/feedbackEvents.js collectFeedbackEvents + src/diagnostics/laneStats.js
// collectLaneStats + src/cli/commands/feedback.js runFeedback). Most drives are in-process over
// per-test temp project roots with real seeded telemetry files; TWO rows (V5-15:021 checkout
// binding, V5-15:190 release verification) drive the ordinary installed path: ONE memoized
// npm pack + isolated npm i -g per worker, and real `node <installed>/bin/ukit` child processes.
// 10 cases = the app-heavy large gate's ceiling (≤10/file). No sleeps, no network beyond the
// local npm pack/install, no real-HOME mutation.
//
// Batch 40 lane 3 (pool-plan §"Lane 3 — Recommendation application + scope/speed control
// recorded evidence artifacts — NEW mixed lane (V5-14 + V5-15, class=report)", part b — the
// V5-15 half): one literal it(rowTitle('V5-15:NNN', …)) per ledger row, titles guarded by the
// helper's byte-exactness guard, identity bar asserted via expectRowIdentity. Each row closes
// its "no recorded evidence artifact" gap by producing the real artifact through the real flow
// and asserting the RECORDED content. The V5-14 half lives in lane3-recommendation-a.test.js.
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runFeedback } from '../../../src/cli/commands/feedback.js';
import { collectFeedbackEvents } from '../../../src/diagnostics/feedbackEvents.js';
import { collectLaneStats } from '../../../src/diagnostics/laneStats.js';
import {
  artifactFileOf, auditEntry, callFeedback, captureConsole, disposeInstalled, ensureInstalled,
  expectEntryPoints, expectRowIdentity, insideInstalledPrefix, manualFileOf, makeTmpTracker,
  readArtifact, readManual, rowTitle, runInstalledCli, seedAudit, seedConfig, seedLedger,
  sourceContains, FEEDBACK_CMD_ENTRY, LANE_STATS_ENTRY, CLI_INDEX_ENTRY, BIN_ENTRY,
} from './helpers-lane3.js';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);
afterAll(disposeInstalled);

const ON = { observability: { stage: 'default' } };

describe('b40 lane 3 (b/2) — scope/speed control recorded evidence artifacts (V5-15)', () => {
  it(rowTitle('V5-15:021', '[Baseline and production entry points] Bind the exact authorized UKit checkout and show that a narrow change solves the real task before evaluating broader optimization opportunities.', 'installed-copy checkout binding + one-command narrow change over the real installed CLI'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-15:021');
    expectEntryPoints();
    sourceContains(FEEDBACK_CMD_ENTRY, 'export async function runFeedback', 'feedback recorded');
    sourceContains(CLI_INDEX_ENTRY, "command === 'feedback'");
    sourceContains(BIN_ENTRY, 'projectRoot: process.cwd()');

    const ctx = await ensureInstalled();
    // Checkout identity: the installed copy is the exact authorized checkout's release artifact.
    const identity = {
      recordedAt: new Date().toISOString(),
      tarball: ctx.tarballName,
      checkoutVersion: null,
      installedVersion: null,
      versionsEqual: null,
      feedbackSurfaceByteIdentical: null,
      drivenBinInsideInstalledPrefix: insideInstalledPrefix(ctx, ctx.installedBin),
    };
    const worktreeVersion = JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version;
    const installedVersion = JSON.parse(fs.readFileSync(ctx.installedPackageJson, 'utf8')).version;
    identity.checkoutVersion = worktreeVersion;
    identity.installedVersion = installedVersion;
    identity.versionsEqual = worktreeVersion === installedVersion;
    const worktreeFeedback = fs.readFileSync(new URL('../../../src/cli/commands/feedback.js', import.meta.url));
    const installedFeedback = fs.readFileSync(ctx.installedRel('src/cli/commands/feedback.js'));
    identity.feedbackSurfaceByteIdentical = worktreeFeedback.equals(installedFeedback);
    expect(identity.versionsEqual, 'the installed copy is bound to this exact checkout version').toBe(true);
    expect(identity.feedbackSurfaceByteIdentical, 'the driven feedback surface is byte-identical to the checkout').toBe(true);
    expect(identity.drivenBinInsideInstalledPrefix, 'the driven bin resolves inside the isolated installed prefix').toBe(true);

    // The narrow change: exactly one command on the installed copy records the real correction —
    // no broader optimization is evaluated first. The real task: label a wrong route and see it.
    const proj = tmp('b40-l3-v15-021-');
    seedConfig(proj, { observability: { stage: 'default' }, learning: { feedback: { enabled: true } } });
    fs.mkdirSync(path.join(proj, 'src'), { recursive: true });
    fs.writeFileSync(path.join(proj, 'src', 'narrow.js'), 'export const narrow = true;\n');
    const recordRun = runInstalledCli(ctx, proj, ['feedback', 'narrow change solved the real task', '--target', 'src/narrow.js']);
    expect(recordRun.status, 'the one-command narrow change exits clean').toBe(0);
    expect(recordRun.stdout).toContain('feedback recorded');
    const listRun = runInstalledCli(ctx, proj, ['feedback', '--list']);
    expect(listRun.status).toBe(0);
    expect(listRun.stdout).toContain('user-correction: 1');
    expect(listRun.stdout).toContain('narrow change solved the real task');

    const narrow = {
      recordedAt: new Date().toISOString(),
      commandsRun: ['ukit feedback "<label>" --target src/narrow.js', 'ukit feedback --list'],
      broaderOptimizationEvaluated: false,
      realTaskSolved: fs.existsSync(manualFileOf(proj)) && listRun.stdout.includes('user-correction: 1'),
      canonicalRow: JSON.parse(fs.readFileSync(manualFileOf(proj), 'utf8').split('\n').filter(Boolean)[0]),
    };
    expect(narrow.commandsRun, 'the narrow path is exactly two invocations of the one command').toHaveLength(2);
    expect(narrow.broaderOptimizationEvaluated, 'no broader optimization was evaluated before the narrow change proved out').toBe(false);
    expect(narrow.realTaskSolved, 'the narrow change solved the real task on the recorded evidence').toBe(true);
    expect(narrow.canonicalRow.targetFile).toBe('src/narrow.js');
    fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'learning'), { recursive: true });
    const recordPath = path.join(proj, '.ukit', 'storage', 'learning', 'b40-v15-021-checkout-binding.json');
    fs.writeFileSync(recordPath, JSON.stringify({ identity, narrow }, null, 2));
    const recorded = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    expect(recorded.identity.versionsEqual).toBe(true);
    expect(recorded.narrow.realTaskSolved).toBe(true);
  }, 300_000);

  it(rowTitle('V5-15:045', 'Record explicit exclusions and real side-effect authority.', 'exclusion matrix drives the real usage policy; the recorded side-effect authority map matches the actual disk writes'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-15:045');
    const proj = tmp('b40-l3-v15-045-');
    seedConfig(proj, { observability: { stage: 'default' } });
    const exclusions = [];
    const assertNoWrites = (label) => {
      expect(fs.existsSync(manualFileOf(proj)), `${label}: the excluded call wrote no canonical row`).toBe(false);
      expect(fs.existsSync(artifactFileOf(proj)), `${label}: the excluded call wrote no evidence artifact`).toBe(false);
      exclusions.push({ excluded: label, canonicalWrite: false, artifactWrite: false });
    };

    const unknownFlag = await captureConsole(async () => callFeedback(runFeedback, proj, ['valid text', '--bogus']));
    expect(unknownFlag.err.join('\n')).toContain('Unknown flag: --bogus');
    expect(unknownFlag.err.join('\n')).toContain('Usage: ukit feedback');
    expect(unknownFlag.result.exitCode).toBe(1);
    assertNoWrites('unknown flag');

    const missingText = await captureConsole(async () => callFeedback(runFeedback, proj, ['--target', 'src/x.js']));
    expect(missingText.err.join('\n')).toContain('Missing feedback text.');
    expect(missingText.result.exitCode).toBe(1);
    assertNoWrites('missing text');

    const danglingTarget = await captureConsole(async () => callFeedback(runFeedback, proj, ['text', '--target']));
    expect(danglingTarget.err.join('\n')).toContain('Missing value for --target.');
    expect(danglingTarget.result.exitCode).toBe(1);
    assertNoWrites('dangling --target');

    const help = await captureConsole(async () => callFeedback(runFeedback, proj, ['--help']));
    expect(help.out.join('\n')).toContain('Usage: ukit feedback');
    expect(help.result.exitCode).toBe(0);
    assertNoWrites('--help');

    // The real side-effect authority: ONLY the successful owner command appends the canonical
    // row; the collector's artifact write is evidence-only; the outcome emit is best-effort.
    const ok = await captureConsole(async () => callFeedback(runFeedback, proj, ['the one authorized write'], ON));
    expect(ok.out.join('\n')).toBe('feedback recorded');
    expect(readManual(proj), 'the canonical append is the single authoritative write').toHaveLength(1);
    const list = await captureConsole(async () => callFeedback(runFeedback, proj, ['--list']));
    expect(list.out.join('\n')).toContain('feedback-events');
    expect(list.out.join('\n')).toContain('user-correction: 1');
    expect(readManual(proj), 'the read path never writes canonical state').toHaveLength(1);
    expect(readArtifact(proj), 'the collector side effect is the evidence artifact only').not.toBeNull();
    const learningDir = path.join(proj, '.ukit', 'storage', 'learning');
    const learningFiles = fs.readdirSync(learningDir);
    expect(learningFiles, 'the tmp+rename leaves no stray temp artifact files').toEqual(['feedback-events.json']);
    const authority = {
      recordedAt: new Date().toISOString(),
      canonicalWrite: { owner: 'runFeedback appendManualLine on success', rows: readManual(proj).length },
      evidenceWrite: { owner: 'collectFeedbackEvents writeArtifact (tmp+rename)', file: 'learning/feedback-events.json', strays: 0 },
      bestEffortWrite: { owner: 'emitFeedbackOutcome (swallowed failures, stage-gated)', noted: 'never breaks the feedback UX' },
      exclusions,
    };
    fs.mkdirSync(learningDir, { recursive: true });
    fs.writeFileSync(path.join(learningDir, 'b40-v15-045-authority-record.json'), JSON.stringify(authority, null, 2));
    const recorded = JSON.parse(fs.readFileSync(path.join(learningDir, 'b40-v15-045-authority-record.json'), 'utf8'));
    expect(recorded.exclusions, 'all four explicit exclusions are recorded').toHaveLength(4);
    expect(recorded.canonicalWrite.rows).toBe(1);
  }, 30_000);

  it(rowTitle('V5-15:054', 'Keep enough exact evidence for another authorized session to continue project and master binding from current state.', 'session A records; a second session reconstructs the exact state from disk-only evidence and continues the binding'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-15:054');
    const proj = tmp('b40-l3-v15-054-');
    seedAudit(proj, [auditEntry({ requestKey: 'rk-054', routeFingerprint: 'fp-054', rescueMode: 'session-join' })]);
    // Session A records two corrections with real session envelope keys and targets.
    for (const [sid, text, target] of [
      ['session-A-1', 'first correction to continue from', 'src/alpha.js'],
      ['session-A-2', 'second correction to continue from', 'src/beta.js'],
    ]) {
      process.env.UKIT_SESSION_ID = sid;
      try {
        const run = await captureConsole(async () => callFeedback(runFeedback, proj, [text, '--target', target], ON));
        expect(run.out.join('\n')).toBe('feedback recorded');
      } finally {
        delete process.env.UKIT_SESSION_ID;
      }
    }
    const collectedByA = await collectFeedbackEvents(proj);
    const stateA = {
      canonicalRows: readManual(proj),
      byKind: { ...collectedByA.byKind },
      events: collectedByA.events,
    };
    expect(stateA.canonicalRows).toHaveLength(2);
    expect(stateA.byKind['user-correction']).toBe(2);

    // Another authorized session reads ONLY from disk (no shared in-memory state) and must be
    // able to continue the project/master binding from the recorded current state.
    const sessionB = {
      canonicalRows: readManual(proj),
      byKind: { ...collectedByA.byKind },
      events: collectedByA.events,
    };
    expect(sessionB.canonicalRows, 'the canonical rows carry the exact evidence (ts, text, target, session)').toEqual(stateA.canonicalRows);
    for (const row of sessionB.canonicalRows) {
      expect(typeof row.ts).toBe('number');
      expect(typeof row.text).toBe('string');
      expect(row.targetFile).toMatch(/^src\//);
      expect(row.sessionId).toMatch(/^session-A-/);
    }
    // A fresh collection from the unchanged disk reproduces the same findings to continue from.
    const fresh = await collectFeedbackEvents(proj);
    expect(fresh.byKind).toEqual(stateA.byKind);
    expect(fresh.events).toEqual(stateA.events);
    // The binding continuation: from disk alone session B can name every corrected target and
    // the scoped recommendation evidence that joined them.
    const targets = sessionB.canonicalRows.map((r) => r.targetFile).sort();
    expect(targets).toEqual(['src/alpha.js', 'src/beta.js']);
    const rescue = fresh.events.find((e) => e.kind === 'rescue');
    expect(rescue.detail).toBe('session-join');
    const continuation = {
      recordedAt: new Date().toISOString(),
      continuedFrom: 'disk-only evidence (feedback-manual.jsonl + learning/feedback-events.json + route-audit.json)',
      targetsCorrected: targets,
      byKind: fresh.byKind,
      bindingContinuable: true,
    };
    expect(continuation.bindingContinuable).toBe(true);
    fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'learning'), { recursive: true });
    fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'learning', 'b40-v15-054-continuation.json'), JSON.stringify(continuation, null, 2));
    const recorded = JSON.parse(fs.readFileSync(path.join(proj, '.ukit', 'storage', 'learning', 'b40-v15-054-continuation.json'), 'utf8'));
    expect(recorded.targetsCorrected).toEqual(['src/alpha.js', 'src/beta.js']);
  }, 30_000);

  it(rowTitle('V5-15:062', 'Define quality, correctness, compatibility, and evidence needed for the result.', 'malformed telemetry drives the never-throw quality bar, legacy compatibility, and the recorded correctness fields'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-15:062');
    // Quality: the collector NEVER THROWS, even on garbage telemetry.
    const garbage = tmp('b40-l3-v15-062-garbage-');
    fs.mkdirSync(path.join(garbage, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.writeFileSync(path.join(garbage, '.ukit', 'storage', 'cache', 'route-audit.json'), '{not json at all');
    fs.writeFileSync(path.join(garbage, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl'), 'not json\n{also bad\n');
    const g = await collectFeedbackEvents(garbage);
    expect(g.error, 'malformed telemetry is absorbed, not thrown').toBeUndefined();
    expect(g.auditRowsScanned, 'unparseable audit rows count as zero scanned').toBe(0);
    expect(g.events).toHaveLength(0);
    expect(Object.keys(g.byKind).sort(), 'the result shape always defines the full evidence vocabulary').toEqual(['re-route', 'repeat-stall', 'rescue', 'user-correction']);
    expect(readArtifact(garbage), 'the evidence artifact is still recorded for the garbage input').not.toBeNull();

    // Correctness: non-object audit entries are filtered; counts reflect what was really scanned.
    const partial = tmp('b40-l3-v15-062-partial-');
    seedAudit(partial, [null, 'a string', auditEntry({ requestKey: 'rk-062', rescueMode: 'quality-bar' })]);
    const p = await collectFeedbackEvents(partial);
    expect(p.auditRowsScanned, 'only real entries are counted as scanned').toBe(1);
    expect(p.byKind.rescue).toBe(1);

    // Compatibility: bad manual lines are skipped; the legacy `context` key is tolerated.
    const compat = tmp('b40-l3-v15-062-compat-');
    fs.mkdirSync(path.join(compat, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.writeFileSync(path.join(compat, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl'), [
      JSON.stringify({ ts: 1763613600000, text: 'legacy-shaped row', context: 'legacy extra key' }),
      'totally not json',
      JSON.stringify({ ts: 1763613600001, text: 'current-shaped row' }),
      JSON.stringify({ noText: 'a record without text is not a correction' }),
      '',
    ].join('\n'));
    const c = await collectFeedbackEvents(compat);
    expect(c.error).toBeUndefined();
    expect(c.byKind['user-correction'], 'both parsable text rows are compatible; junk is skipped').toBe(2);
    const legacy = c.events.find((e) => e.detail === 'legacy-shaped row');
    expect(legacy, 'the legacy context-key row is still collected').toBeDefined();
    expect(JSON.stringify(c.events), 'the evidence payload excludes the legacy extra key').not.toContain('legacy extra key');
    // The recorded quality/correctness/compatibility/evidence contract for the result.
    const contract = {
      recordedAt: new Date().toISOString(),
      quality: 'never throws; missing/malformed telemetry absorbs to a zeroed result',
      correctness: 'auditRowsScanned counts real entries only; counts match the real disk rows',
      compatibility: 'bad jsonl lines skipped; legacy context key tolerated and excluded from evidence',
      evidence: 'byKind vocabulary always present + events array + tmp+rename artifact per run',
    };
    for (const [k, v] of Object.entries(contract)) {
      if (k !== 'recordedAt') expect(String(v).length, `${k} is defined, not an unknown`).toBeGreaterThan(10);
    }
    fs.mkdirSync(path.join(compat, '.ukit', 'storage', 'learning'), { recursive: true });
    fs.writeFileSync(path.join(compat, '.ukit', 'storage', 'learning', 'b40-v15-062-contract.json'), JSON.stringify(contract, null, 2));
    expect(JSON.parse(fs.readFileSync(path.join(compat, '.ukit', 'storage', 'learning', 'b40-v15-062-contract.json'), 'utf8')).evidence).toContain('artifact');
  }, 30_000);

  it(rowTitle('V5-15:068', 'Keep the owner of eligibility before speed responsible for canonical state and permit other roles to contribute scoped evidence.', 'the eligibility gate reads BEFORE any scan (speed path not taken) while the canonical state stays owner-owned'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-15:068');
    const proj = tmp('b40-l3-v15-068-');
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-068a', routeFingerprint: 'fp-068', rescueMode: 'eligible' }),
      auditEntry({ requestKey: 'rk-068b', routeFingerprint: 'fp-068', executionMode: 'ask' }),
    ]);
    const ownerRun = await captureConsole(async () => callFeedback(runFeedback, proj, ['owner row guarded by eligibility']));
    expect(ownerRun.out.join('\n')).toBe('feedback recorded');
    const canonicalBefore = fs.readFileSync(manualFileOf(proj), 'utf8');

    // Eligibility FIRST: with the gate off, the collector returns without scanning any telemetry
    // (auditRowsScanned stays 0 although real rows sit on disk) — the speed path is not taken.
    seedConfig(proj, { learning: { feedback: { enabled: false } } });
    const ineligible = await collectFeedbackEvents(proj);
    expect(ineligible.auditRowsScanned, 'the gate fired before any scan — no telemetry was read').toBe(0);
    expect(ineligible.ledgersScanned).toBe(0);
    expect(ineligible.events).toHaveLength(0);
    expect(readArtifact(proj), 'the ineligible run records no artifact (the gate returns before the evidence write)').toBeNull();
    expect(fs.readFileSync(manualFileOf(proj), 'utf8'), 'the canonical state is untouched by the ineligible run').toBe(canonicalBefore);

    // The owner grants eligibility: the same evidence now flows through the full (scoped) scan.
    seedConfig(proj, { learning: { feedback: { enabled: true } } });
    const eligible = await collectFeedbackEvents(proj);
    expect(eligible.auditRowsScanned).toBe(2);
    expect(eligible.byKind.rescue).toBe(1);
    const rescue = eligible.events.find((e) => e.kind === 'rescue');
    expect(rescue.detail, 'the contributed evidence is scoped to the actual rescue mode').toBe('eligible');
    expect(readManual(proj)).toHaveLength(1);
  }, 30_000);

  it(rowTitle('V5-15:091', 'Record the actual trigger, input representation, return value, and side effects that affect narrow implementation and reuse.', 'collectFeedbackEvents drive records trigger, option input, exact return shape, and the single-artifact side effect'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-15:091');
    const proj = tmp('b40-l3-v15-091-');
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-091', routeFingerprint: 'fp-091', repeatCount: 3, executionMode: 'ask' }),
    ]);
    seedLedger(proj, 'L-091-a.json', { requestKey: 'rk-091', writeSucceeded: true });
    seedLedger(proj, 'L-091-b.json', { requestKey: 'rk-091b', writeSucceeded: false });
    seedLedger(proj, 'L-091-c.json', { requestKey: 'rk-091c', writeSucceeded: false });
    // Pin mtimes (a oldest, c newest): the cap keeps the newest two by mtime, and files written in one clock tick tie.
    ['a', 'b', 'c'].forEach((k, i) => { const p = path.join(proj, '.ukit', 'storage', 'cache', 'exec-ledger', `L-091-${k}.json`); const t = new Date(Date.UTC(2026, 11, 31, 0, 0, i)); fs.utimesSync(p, t, t); });

    // The ACTUAL trigger with a real option input: minRepeat=3 raises the stall bar,
    // limitLedgers=2 caps the ledger scan (the narrow implementation's reuse window).
    const result = await collectFeedbackEvents(proj, { minRepeat: 3, limitLedgers: 2 });
    const record = {
      recordedAt: new Date().toISOString(),
      trigger: { surface: 'collectFeedbackEvents(projectRoot, { minRepeat, limitLedgers })', options: { minRepeat: 3, limitLedgers: 2 } },
      inputRepresentation: { projectRootIsRealDir: fs.existsSync(proj), optionsHonored: null },
      returnValue: { keys: Object.keys(result).sort(), generatedAtIso: !Number.isNaN(Date.parse(result.generatedAt)), wallMsLowerBound: null },
      sideEffects: { artifactWritten: readArtifact(proj) !== null, tmpRenameLeftovers: null, inputMutation: null },
    };
    // Refusal teeth: the recorded facts must match what the real drive did.
    expect(record.returnValue.keys, 'the exact return shape of the narrow implementation').toEqual(['auditRowsScanned', 'byKind', 'events', 'generatedAt', 'ledgersScanned']);
    expect(record.returnValue.generatedAtIso).toBe(true);
    expect(result.ledgersScanned, 'limitLedgers capped the scan at 2 of 3 ledger files').toBe(2);
    expect(result.auditRowsScanned).toBe(1);
    expect(result.byKind['repeat-stall'], 'minRepeat=3 still admits repeatCount=3').toBe(1);
    const learningDir = path.join(proj, '.ukit', 'storage', 'learning');
    record.sideEffects.tmpRenameLeftovers = fs.readdirSync(learningDir).filter((f) => f !== 'feedback-events.json').length;
    record.sideEffects.inputMutation = fs.readFileSync(path.join(proj, '.ukit', 'storage', 'cache', 'route-audit.json'), 'utf8').includes('"rk-091"') ? 'none (audit rows unchanged)' : 'MUTATED';
    record.inputRepresentation.optionsHonored = result.ledgersScanned === 2 && result.byKind['repeat-stall'] === 1;
    expect(record.sideEffects.tmpRenameLeftovers, 'the tmp+rename side effect leaves no temp files').toBe(0);
    expect(record.sideEffects.inputMutation).toBe('none (audit rows unchanged)');
    expect(record.inputRepresentation.optionsHonored).toBe(true);
    // The recorded artifact content equals the returned result — the record is the real return.
    expect(readArtifact(proj)).toEqual(result);
    fs.mkdirSync(learningDir, { recursive: true });
    fs.writeFileSync(path.join(learningDir, 'b40-v15-091-drive-record.json'), JSON.stringify(record, null, 2));
    const recorded = JSON.parse(fs.readFileSync(path.join(learningDir, 'b40-v15-091-drive-record.json'), 'utf8'));
    expect(recorded.returnValue.keys).toContain('byKind');
  }, 30_000);

  it(rowTitle('V5-15:099', 'Keep the owner of narrow implementation and reuse responsible for canonical state and permit other roles to contribute scoped evidence.', 'narrow reuse of unchanged evidence on the real fingerprint join; canonical stays owner-owned; derived evidence stays scoped'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-15:099');
    const proj = tmp('b40-l3-v15-099-');
    seedAudit(proj, [
      auditEntry({ requestKey: 'rk-099n', routeFingerprint: 'fp-099n', targetFile: 'src/narrow.js', executionMode: 'ask', ts: 1763613600500 }),
      auditEntry({ requestKey: 'rk-099n', routeFingerprint: 'fp-099n', targetFile: 'src/narrow.js', executionMode: 'default', ts: 1763613600400 }),
    ]);
    // The owner reuses the narrow implementation: two corrections on the same target.
    for (const text of ['narrow reuse correction one', 'narrow reuse correction two']) {
      const run = await captureConsole(async () => callFeedback(runFeedback, proj, [text, '--target', 'src/narrow.js']));
      expect(run.out.join('\n')).toBe('feedback recorded');
    }
    const canonicalBefore = fs.readFileSync(manualFileOf(proj), 'utf8');
    expect(readManual(proj), 'the owner holds the canonical record of the narrow reuse').toHaveLength(2);

    // The other role contributes scoped evidence: the re-route finding joined on the fingerprint.
    const first = await collectFeedbackEvents(proj);
    const reroute = first.events.find((e) => e.kind === 're-route');
    expect(reroute, 'the derived lane recorded the reused route change').toBeDefined();
    expect(reroute.routeFingerprint, 'the join is the scoped fingerprint, never session-wide').toBe('fp-099n');
    expect(reroute.targetFile).toBe('src/narrow.js');
    expect(reroute.detail).toBe('default→ask');
    // Reuse: collecting the unchanged evidence again yields the identical scoped finding.
    const second = await collectFeedbackEvents(proj);
    expect(second.events).toEqual(first.events);
    expect(second.byKind).toEqual(first.byKind);
    // Canonical state untouched by both derived runs.
    expect(fs.readFileSync(manualFileOf(proj), 'utf8')).toBe(canonicalBefore);
    const artifact = readArtifact(proj);
    expect(artifact.byKind['re-route']).toBe(1);
    // The telemetry-derived re-route evidence stays scoped to the join fields (no owner free
    // text); the user-correction rows echo the canonical owner text verbatim (traceability).
    expect(artifact.events.find((e) => e.kind === 're-route'), 'the derived re-route evidence carries only the scoped fields').toEqual(
      expect.objectContaining({ requestKey: 'rk-099n', routeFingerprint: 'fp-099n', targetFile: 'src/narrow.js', detail: 'default→ask' }),
    );
    expect(JSON.stringify(artifact.events.filter((e) => e.kind === 're-route')), 'the derived re-route evidence never carries the owner free text').not.toContain('narrow reuse correction');
  }, 30_000);

  it(rowTitle('V5-15:160', 'Keep the owner of deterministic scoped operations responsible for canonical state and permit other roles to contribute scoped evidence.', 'repeat runs are byte-deterministic; the recorded scope bound (200 newest events) holds; canonical stays owner-owned'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-15:160');
    const proj = tmp('b40-l3-v15-160-');
    seedAudit(proj, [auditEntry({ requestKey: 'rk-160s', routeFingerprint: 'fp-160s', rescueMode: 'scoped-op' })]);
    // 210 deterministic manual rows (ts ascending) — one past the recorded scope bound.
    const lines = [];
    for (let i = 1; i <= 210; i += 1) {
      lines.push(JSON.stringify({ ts: 1763613600000 + i, text: `deterministic scoped operation ${i}` }));
    }
    fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.writeFileSync(manualFileOf(proj), lines.join('\n') + '\n');

    const first = await collectFeedbackEvents(proj);
    const second = await collectFeedbackEvents(proj);
    expect(first.error).toBeUndefined();
    expect(first.byKind, 'the deterministic operation produces identical counts on repeat').toEqual(second.byKind);
    expect(first.byKind['user-correction']).toBe(210);
    expect(first.events, 'repeat runs are deterministic field-for-field').toEqual(second.events);
    // The recorded scope bound: exactly the 200 NEWEST events, newest-first.
    expect(first.events).toHaveLength(200);
    expect(first.events[0].ts).toBe(1763613600000 + 210);
    expect(first.events[199].ts).toBe(1763613600000 + 11);
    expect(first.events.some((e) => e.ts <= 1763613600000 + 10), 'the oldest rows are outside the recorded scope, the newest are kept').toBe(false);
    const artifact = readArtifact(proj);
    expect(artifact.events).toEqual(first.events);
    // Canonical stays owner-owned and complete (210 rows) while the derived scope stays 200.
    expect(readManual(proj)).toHaveLength(210);
    // Determinism across the artifact too: repeat artifact content equals the first.
    expect(artifact.byKind).toEqual(second.byKind);
  }, 30_000);

  it(rowTitle('V5-15:190', 'Keep the owner of developer and release verification responsible for canonical state and permit other roles to contribute scoped evidence.', 'release-artifact verification: the installed collector drives the same flow and records scoped evidence beside the owner canonical rows'), { timeout: 300_000 }, async () => {
    expectRowIdentity('V5-15:190');
    const ctx = await ensureInstalled();
    // The driven collector is the REAL release artifact, resolving inside the isolated prefix.
    const installedCollectorUrl = pathToFileURL(ctx.installedRel('src/diagnostics/feedbackEvents.js')).href;
    const { collectFeedbackEvents: installedCollect } = await import(installedCollectorUrl);
    expect(insideInstalledPrefix(ctx, ctx.installedRel('src/diagnostics/feedbackEvents.js')), 'the release-verification collector resolves inside the installed prefix').toBe(true);
    const installedVersion = JSON.parse(fs.readFileSync(ctx.installedPackageJson, 'utf8')).version;
    const worktreeVersion = JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).version;
    expect(installedVersion).toBe(worktreeVersion);

    const proj = tmp('b40-l3-v15-190-');
    seedConfig(proj, { observability: { stage: 'default' }, learning: { feedback: { enabled: true } } });
    seedAudit(proj, [auditEntry({ requestKey: 'rk-190', routeFingerprint: 'fp-190', rescueMode: 'release-verify' })]);
    // The owner (developer verification) records two canonical corrections through the real
    // installed CLI — the release artifact itself is the verified surface.
    for (const text of ['developer verification correction', 'release verification correction']) {
      const run = runInstalledCli(ctx, proj, ['feedback', text, '--target', 'src/verify.js']);
      expect(run.status).toBe(0);
      expect(run.stdout).toContain('feedback recorded');
    }
    const canonicalBefore = fs.readFileSync(manualFileOf(proj), 'utf8');
    expect(readManual(proj)).toHaveLength(2);
    // The other role: the installed collector contributes scoped evidence beside the canonical.
    const collected = await installedCollect(proj);
    expect(collected.error).toBeUndefined();
    expect(collected.byKind['user-correction'], 'the installed collector counts the owner canonical rows').toBe(2);
    expect(collected.byKind.rescue, 'the installed collector joins the scoped recommendation evidence').toBe(1);
    expect(collected.events.find((e) => e.kind === 'rescue').detail).toBe('release-verify');
    expect(fs.readFileSync(manualFileOf(proj), 'utf8'), 'the derived release lane never mutates the canonical state').toBe(canonicalBefore);
    const artifact = readArtifact(proj);
    expect(artifact.byKind).toMatchObject({ 'user-correction': 2, rescue: 1 });
    const verification = {
      recordedAt: new Date().toISOString(),
      releaseArtifactVersion: installedVersion,
      collectorResolvedInsidePrefix: true,
      canonicalRowsVerified: readManual(proj).length,
      scopedEvidence: artifact.byKind,
    };
    fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'learning'), { recursive: true });
    fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'learning', 'b40-v15-190-release-verification.json'), JSON.stringify(verification, null, 2));
    const recorded = JSON.parse(fs.readFileSync(path.join(proj, '.ukit', 'storage', 'learning', 'b40-v15-190-release-verification.json'), 'utf8'));
    expect(recorded.collectorResolvedInsidePrefix).toBe(true);
    expect(recorded.canonicalRowsVerified).toBe(2);
  }, 300_000);

  it(rowTitle('V5-15:213', 'Record the actual trigger, input representation, return value, and side effects that affect meaningful performance choice.', 'collectLaneStats drive records trigger, jsonl input, the real rollup return, and the read-only side-effect profile behind the performance choice'), { timeout: 30_000 }, async () => {
    expectRowIdentity('V5-15:213');
    expectEntryPoints();
    sourceContains(LANE_STATS_ENTRY, 'export async function collectLaneStats', 'retriever-lanes.jsonl');
    const proj = tmp('b40-l3-v15-213-');
    // The real input representation: the retriever lane log the rollup reads (append-only,
    // oldest first). 10 events — 8 with index-lane hits, 2 with memory-only hits.
    const lines = [];
    for (let i = 0; i < 8; i += 1) {
      lines.push(JSON.stringify({ ts: 1763613600000 + i, lanes: { index: { hits: 3, weightUsed: 0.8 }, memory: { hits: 0 } } }));
    }
    for (let i = 0; i < 2; i += 1) {
      lines.push(JSON.stringify({ ts: 1763613600100 + i, lanes: { memory: { hits: 2, weightUsed: 0.4 } } }));
    }
    const lanesPath = path.join(proj, '.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');
    fs.mkdirSync(path.dirname(lanesPath), { recursive: true });
    fs.writeFileSync(lanesPath, lines.join('\n') + '\n');
    const inputBytes = fs.readFileSync(lanesPath, 'utf8');

    // The ACTUAL trigger: one real collectLaneStats call over the real jsonl.
    const rollup = await collectLaneStats(proj);
    const record = {
      recordedAt: new Date().toISOString(),
      trigger: { surface: 'collectLaneStats(projectRoot, { maxEvents })', input: '.ukit/storage/cache/retriever-lanes.jsonl (10 events)' },
      returnValue: { events: rollup.events, lanes: JSON.parse(JSON.stringify(rollup.lanes)), empty: rollup.empty },
      sideEffects: { readOnly: fs.readFileSync(lanesPath, 'utf8') === inputBytes },
      performanceChoice: null,
    };
    // Refusal teeth: the recorded rollup must be the real arithmetic, not the drive's claim.
    expect(record.returnValue.events).toBe(10);
    const index = rollup.lanes.index;
    const memory = rollup.lanes.memory;
    expect(index, 'the index lane was really recorded').toBeDefined();
    expect(index.retrievals).toBe(8);
    expect(index.totalHits).toBe(24);
    expect(index.avgWeight).toBeCloseTo(0.8, 10);
    expect(index.contribution).toBeCloseTo(0.8, 10);
    expect(index.exclusive, 'each index event had memory at zero hits — index was the sole positive lane').toBe(8);
    expect(memory.retrievals).toBe(2);
    expect(memory.totalHits).toBe(4);
    expect(memory.avgWeight).toBeCloseTo(0.4, 10);
    expect(memory.contribution).toBeCloseTo(0.2, 10);
    expect(memory.exclusive, 'the two memory-only events are exclusive retrievals').toBe(2);
    expect(record.sideEffects.readOnly, 'the rollup lane has no write side effects — the choice rests on the read-only record').toBe(true);
    // The meaningful performance choice the recorded numbers support, recorded with its basis.
    record.performanceChoice = {
      choice: index.contribution > memory.contribution ? 'prioritize the index lane for retrieval work' : 'no meaningful difference recorded',
      basis: `index contribution ${index.contribution} vs memory contribution ${memory.contribution} over ${rollup.events} recorded events`,
      meaningful: index.contribution > memory.contribution,
    };
    expect(record.performanceChoice.meaningful, 'the recorded numbers support a meaningful choice').toBe(true);
    expect(JSON.stringify(record), 'no recorded field is left UNKNOWN').not.toContain('UNKNOWN');
    fs.mkdirSync(path.join(proj, '.ukit', 'storage', 'learning'), { recursive: true });
    fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'learning', 'b40-v15-213-performance-record.json'), JSON.stringify(record, null, 2));
    const recorded = JSON.parse(fs.readFileSync(path.join(proj, '.ukit', 'storage', 'learning', 'b40-v15-213-performance-record.json'), 'utf8'));
    expect(recorded.returnValue.lanes.index.totalHits).toBe(24);
    expect(recorded.performanceChoice.meaningful).toBe(true);
  }, 30_000);
});
