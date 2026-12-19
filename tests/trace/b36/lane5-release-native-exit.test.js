// @test-size large — honest resource profile: three real scripts/release/verify-release.mjs runs
// (pass / fail / spawn-error) driven as child processes against disposable committed consumers,
// plus the recorded S34 handoff record. The design (row 171: real schema + entry points for FINAL
// verification) forces real entry-point runs; nothing here is mocked at the phase level.
// Cases: 2.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { releaseSteps } from '../../../scripts/release/release-steps.mjs';
import { buildItems, openIdsOf, verdictFor } from '../../../scripts/e2e/v5-stop-installed.mjs';
import { expectRowIdentity, memoizedVerifierRun, sentenceOf } from './lane5-helpers.mjs';

describe('b36 lane 5 — release native-exit verification (V5-10:171) and closure handoff (V5-10:230)', () => {
  it('[V5-10:171] "Use the repository’s real schema and entry points for final native-exit verification where their semantics are sufficient." — the real verifier entry point records 15 official phases on the real release schema, pass = every phase native exit 0 on one candidate, and a failing or non-native phase can never pass', { timeout: 300_000 }, async () => {
    expectRowIdentity('171');
    expect(expect.getState().currentTestName, 'V5-10:171 the it() title carries the exact master sentence').toContain(sentenceOf('171'));

    // PASS: the real entry point runs all 15 phases of the REAL release schema and passes only
    // when every phase ended in a native exit 0 on one candidate.
    const pass = await memoizedVerifierRun('pass');
    const { run } = pass;
    expect(run.result, 'V5-10:171 the passing run records result passed').toBe('passed');
    expect(run.exitCode, 'V5-10:171 the passing run exits 0').toBe(0);
    expect(run.gate.decision, 'V5-10:171 the pass gate decision is pass').toBe('pass');
    expect(run.gate.reason, 'V5-10:171 the pass gate reason names the native-exit-0 phases and the candidate').toContain('ended in native exit 0 on candidate');
    expect(run.phases.length, 'V5-10:171 the run executed exactly the real schema phase count').toBe(releaseSteps.length);
    expect(run.expectedPhases, 'V5-10:171 the run declared the real schema phase count upfront').toBe(releaseSteps.length);
    expect(run.phases.map((p) => p.label), 'V5-10:171 the phase labels equal the real releaseSteps schema, in order').toEqual(releaseSteps.map((s) => s.label));
    for (const p of run.phases) {
      expect(p.terminationReason, `V5-10:171 phase "${p.label}" ended natively`).toBe('native-exit');
      expect(p.nativeExitCode, `V5-10:171 phase "${p.label}" exited 0`).toBe(0);
      expect(p.signal, `V5-10:171 phase "${p.label}" died to no signal`).toBeNull();
    }
    expect(run.candidate, 'V5-10:171 the run names one real candidate sha').toMatch(/^[0-9a-f]{64}$/);
    for (const p of run.phases) expect(p.candidate, `V5-10:171 phase "${p.label}" ran on the same candidate`).toBe(run.candidate);
    expect(run.invocation.platform, 'V5-10:171 the invocation records the real platform').toBe(process.platform);
    expect(run.invocation.node, 'V5-10:171 the invocation records the real node version').toBe(process.version);
    expect(run.invocation.cwd, 'V5-10:171 the invocation records the real consumer cwd (realpath of the fixture)').toBe(pass.consumerRoot);

    // FAIL: a native NON-ZERO exit is still a native exit — the run records it and refuses.
    const fail = await memoizedVerifierRun('fail');
    expect(fail.run.result, 'V5-10:171 the failing run records result failed').toBe('failed');
    expect(fail.run.gate.decision, 'V5-10:171 the fail gate decision is refuse').toBe('refuse');
    expect(fail.run.gate.reason, 'V5-10:171 the refuse reason names the failed phase').toContain(`phase failed: ${fail.failedPhase.label}`);
    expect(fail.failedPhase.terminationReason, 'V5-10:171 the failing phase still ended natively (exit code semantics are sufficient)').toBe('native-exit');
    expect(fail.failedPhase.nativeExitCode, 'V5-10:171 the failing phase carries its real non-zero exit code').toBe(1);
    expect(fail.run.phases.length, 'V5-10:171 under concurrency 1 the first failure aborts the sibling phases').toBeLessThan(releaseSteps.length);
    expect(fail.phaseLog, 'V5-10:171 the phase log keeps the real failing phase output').toContain('yarn stub boom: 3 failing');

    // SPAWN ERROR: a phase that never ran natively (spawn ENOENT) has null exit code and can never
    // be mistaken for a pass.
    const spawn = await memoizedVerifierRun('spawn-error');
    expect(spawn.failedPhase.terminationReason, 'V5-10:171 the spawn error is recorded as a non-native termination').toBe('spawn-error');
    expect(spawn.failedPhase.nativeExitCode, 'V5-10:171 a spawn error carries no exit code').toBeNull();
    expect(spawn.failedPhase.error, 'V5-10:171 the spawn error names the real cause').toBe('spawn yarn ENOENT');
    expect(spawn.run.result, 'V5-10:171 a spawn-error run can never pass').toBe('failed');
    expect(spawn.run.gate.decision, 'V5-10:171 the gate refuses a non-native termination').toBe('refuse');

    // MUTATION KILL: the pass criterion is EVERY phase native-exit 0 — the same check run against
    // the spawn-error run must fail (a non-native phase must not satisfy a native-exit gate).
    expect(() => {
      const everyNative = (r) => { for (const p of r.phases) { expect(p.terminationReason).toBe('native-exit'); expect(p.nativeExitCode).toBe(0); } };
      everyNative(pass.run);
      everyNative(spawn.run);
    }, 'V5-10:171 the native-exit pass criterion fires on the spawn-error run').toThrow();
  });

  it('[V5-10:230] "Specify how normal sol-review or task entry to closure hands off a verified result or precise outstanding prerequisite to the next real caller." — a verified result hands off as proved with its basis, an outstanding one as a precise why naming the check, and the shipped S34 record follows the same contract', { timeout: 60_000 }, async () => {
    expectRowIdentity('230');
    expect(expect.getState().currentTestName, 'V5-10:230 the it() title carries the exact master sentence').toContain(sentenceOf('230'));

    // The handoff helpers on a synthetic drive: a VERIFIED result hands off as proved...
    const checks = {
      'X.repro-pass': { id: 'X.repro-pass', ok: true, observed: { exit: 0, via: 'run' } },
      'X.gate-refuse': { id: 'X.gate-refuse', ok: true, observed: 'refuse' },
      'X.not-run': { id: 'X.not-run', ok: null, observed: '' },
      'X.failed': { id: 'X.failed', ok: false, observed: { exit: 1 } },
      'X.no-data': { id: 'X.no-data', ok: true, observed: {} },
    };
    const proved = verdictFor({ checks: ['X.repro-pass', 'X.gate-refuse'], basis: 'the repro passed and the gate refused on the same candidate' }, checks);
    expect(proved, 'V5-10:230 a verified result hands off as proved').toMatchObject({ verdict: 'proved', why: 'the repro passed and the gate refused on the same candidate', checks: ['X.repro-pass', 'X.gate-refuse'] });

    // ...while every outstanding prerequisite hands off a PRECISE why (which check, what is missing).
    expect(verdictFor({ checks: ['X.not-run'] }, checks).why, 'V5-10:230 a not-run check hands off exactly that as the prerequisite').toBe('check X.not-run was not run');
    expect(verdictFor({ checks: ['X.failed'] }, checks).why, 'V5-10:230 a failed check hands off exactly that as the prerequisite').toBe('check X.failed failed');
    expect(verdictFor({ checks: ['X.no-data'] }, checks).why, 'V5-10:230 a check without observed data hands off exactly that as the prerequisite').toBe('check X.no-data had no observed data');
    expect(verdictFor({ checks: [] }, {}), 'V5-10:230 an item no check covers hands off the no-coverage prerequisite').toMatchObject({ verdict: 'not-proved', why: 'no S34 check covers the specific subject of this item', checks: [] });
    expect(verdictFor({ checks: ['X.ghost'] }, checks).why, 'V5-10:230 a mapped-but-unknown check hands off as not run').toBe('check X.ghost was not run');

    // buildItems: the map decides per open id — proved entries keep checks+basis; others get the
    // matching reason or the default, so the next caller reads one precise line per item.
    const items = buildItems(['100', '200', '300', '400'], {
      proved: { 100: { checks: ['X.repro-pass', 'X.gate-refuse'], basis: 'verified: repro + gate on one candidate' } },
      reasons: [{ ids: ['200'], reason: 'the predecessor update path was not run by this harness' }],
      defaultReason: 'no check covers this subject on this harness',
    }, checks);
    expect(items, 'V5-10:230 the handoff list keeps one precise line per open item').toEqual([
      { item: 'V5-09:100', verdict: 'proved', why: 'verified: repro + gate on one candidate', checks: ['X.repro-pass', 'X.gate-refuse'] },
      { item: 'V5-09:200', verdict: 'not-proved', why: 'the predecessor update path was not run by this harness', checks: [] },
      { item: 'V5-09:300', verdict: 'not-proved', why: 'no check covers this subject on this harness', checks: [] },
      { item: 'V5-09:400', verdict: 'not-proved', why: 'no check covers this subject on this harness', checks: [] },
    ]);

    // The shipped S34 record is the real instance of this handoff contract: verified results are
    // proved with their basis and passing checks; everything else carries a precise prerequisite.
    const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
    const record = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-09-stop-installed-2026-12-16.json'), 'utf8'));
    const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace/V5-09.json'), 'utf8'));
    const byCheck = Object.fromEntries(record.checks.map((c) => [c.id, c]));
    const openIds = openIdsOf(ledger);
    const itemIds = record.items.map((i) => i.item.split(':')[1]);
    expect(new Set(itemIds).size, 'V5-10:230 the shipped record hands off every open ledger item exactly once').toBe(itemIds.length);
    for (const id of openIds) expect(itemIds, `V5-10:230 open ledger item ${id} is in the handoff`).toContain(id);
    const provedItems = record.items.filter((i) => i.verdict === 'proved');
    expect(provedItems.length, 'V5-10:230 the shipped record hands off its verified results as proved').toBe(record.totals.proved);
    for (const i of provedItems) {
      expect(i.why?.length, `${i.item} carries a real basis`).toBeGreaterThan(30);
      expect(i.checks.length, `${i.item} cites the checks that verified it`).toBeGreaterThan(0);
      for (const c of i.checks) expect(byCheck[c]?.ok, `${i.item} -> ${c} passed`).toBe(true);
    }
    for (const i of record.items.filter((x) => x.verdict === 'not-proved')) {
      expect(String(i.why).length, `${i.item} carries a precise prerequisite, never a placeholder`).toBeGreaterThan(20);
      expect(i.why.toLowerCase(), `${i.item} is not a placeholder`).not.toMatch(/\btodo\b|\btbd\b|\bplaceholder\b|\bnot proved\b$/);
    }
    expect(record.totals.proved + record.totals.notProved, 'V5-10:230 the totals partition the handoff exactly').toBe(record.items.length);
    expect(record.audit.rule, 'V5-10:230 the audit rule states the closure bar for the next caller').toContain('only items with verdict proved AND audit.verdict accepted close a ledger item');
  });
});
