// @test-size medium
// Lane M (batch 33, measured-comparison lane) — the two family driving tests over REAL drives, one
// per master sentence (sha-verified against every pooled row's ledger textSha):
//
//   family 018 — "Prefer a measured fast path that meets the same correctness, compatibility, and
//   verification criteria." The test MEASURES a real fast path vs a baseline at the SAME workload:
//   both impact engines (the shipped native prebuild binary via the v2 protocol — the fast path —
//   and the JS twin computeImpact — the baseline) drive the same real repo workload (this repo's own
//   committed import graph + tests map from .cache/index, the exact payload the established
//   impact bench drives over the real repo). The comparison is recorded by the established
//   speed-compare.mjs harness, and each clause of the sentence gets its OWN assertion plus a
//   contrast case proving the criteria have teeth: same correctness (identical cold AND warm
//   classification on both engines; a candidate without accepted evidence on a selected check is
//   refused), same compatibility (fairComparison over workload/checks/authorizations/release
//   criteria/host/config/cache state; a perturbed host or configuration is refused), same
//   verification criteria (proof parity: no lost/regressed proof, the verifier bound to each real
//   artifact fingerprint with the same checks passing; a dropped check is named), and the PREFER
//   clause (chooseApproach picks on measured end-to-end totals; a faster-looking option without
//   end-to-end proof loses).
//
//   family 028 — "Capture a representative failure or gap through the most direct supported
//   baseline." Four real captures through supported entry points (installed harness), each with the
//   environment and the result recorded: (1) the release verifier (scripts/release/verify-release.mjs,
//   the w108 harness pattern) run against a disposable consumer with a failing core-lane tool — the
//   persisted run record carries the invocation environment, the failed phase and its log;
//   (2) the Sol advisor entry point with a fake codex quota failure (spawn + immediate completion,
//   no sleeps) — status 'unavailable', never a verdict, the failed call persisted in the advisor
//   ledger; (3) the mission plan runtime — an unreconciled mutation intent records the recovery
//   failure ('never replay blindly') through the supported caller; (4) the mission PreToolUse hook —
//   eight background agents admitted, the ninth denied with the recorded reason, exit 2 through the
//   hook chain runner. Representativeness: each pooled row's ledger gap is tied to its capture class
//   by an exact fragment of the row's own recorded gap text (TIE below); V5-11:028 and V5-17:028 are
//   honest keep-partial (their gaps name upgrade-graph / memory-baseline failure classes these
//   captures do not represent).
//
// Cases: 2. The per-row closure bar lives in m-measured-rows-a.test.js (family 018) and
// m-measured-rows-b.test.js (family 028, accepted rows); those files are RED by design until
// apply-b33 commits docs/release/evidence/v5-batch33-closures.json — the only allowed failure there
// is the helpers' missing-evidence error.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { computeImpact } from '../../../template_project/.claude/ukit/index/lib/impact.mjs';
import { runNativeOpV2, resetNativeBackendCache } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { baselineRecord, speedClaim, compareRuns, fairComparison, proofParity, chooseApproach } from '../../../scripts/bench/speed-compare.mjs';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { setPlan, setCandidate, intendMutation, readPlan, nextStep, reconcile } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { setup, cleanRoots } from '../../mission/_wp3-helpers.js';
import { seedGitRepo } from '../../helpers/gitSeed.js';
import {
  DRIVING, MEASURED_SENTENCES, FAMILIES, ACCEPTED_FAMILIES, sha16, ledgerRow,
} from './m-measured-helpers.mjs';

// The family driving it() titles are LITERAL single-quoted strings below (the lane never writes
// backtick titles) — they are byte-exact and cited by the lane map + closure records as
// test:tests/trace/b33/m-measured-records.test.js#<title>.

const REPO = path.resolve(import.meta.dirname, '../../..');

// median over real timing samples
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
// key-order-insensitive structural compare (the two engines serialize maps in different key order)
const canon = (v) => JSON.stringify((function sort(x) { return Array.isArray(x) ? x.map(sort) : (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort().map(([k, y]) => [k, sort(y)])) : x); })(v));
const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const bin = resolveHostBinary();
const d018 = bin ? describe : describe.skip;

// Condition-based wait is not needed here (every capture completes when its own process/hook call
// returns) — the lane never sleeps.

// family 028 capture classes: per accepted row, the capture representing its material gap and the
// exact fragment of the row's own recorded ledger gap text that ties them (representativeness is
// mechanical, not vibes). V5-11:028 / V5-17:028 are intentionally absent — honest keep-partial.
const TIE_028 = {
  'V5-01': ['CAPTURE_VERIFIER', 'no recorded evidence artifact yet'],
  'V5-03': ['CAPTURE_VERIFIER', 'no recorded evidence artifact yet'],
  'V5-05': ['CAPTURE_VERIFIER', 'no recorded evidence artifact yet'],
  'V5-06': ['CAPTURE_VERIFIER', 'Recorded baseline (failure reproduction or timing/resource measurement)'],
  'V5-07': ['CAPTURE_ADVISOR', 'Recorded baseline (failure reproduction or timing/resource measurement)'],
  'V5-08': ['CAPTURE_RECOVERY', 'recovery failure through a supported caller'],
  'V5-09': ['CAPTURE_DISPATCH', 'no product artifact proves it'],
  'V5-10': ['CAPTURE_VERIFIER', 'Recorded baseline (failure reproduction or timing/resource measurement)'],
  'V5-12': ['CAPTURE_VERIFIER', 'no recorded reproducible baseline'],
  'V5-13': ['CAPTURE_ADVISOR', 'No test asserts'],
  'V5-14': ['CAPTURE_VERIFIER', 'Recorded baseline (failure reproduction or timing/resource measurement)'],
  'V5-15': ['CAPTURE_VERIFIER', 'Recorded baseline (failure reproduction or timing/resource measurement)'],
  'V5-16': ['CAPTURE_DISPATCH', 'no product artifact proves it'],
  'V5-18': ['CAPTURE_VERIFIER', 'stored baseline output (failure/gap or timing) linked to the task record'],
  'V5-19': ['CAPTURE_VERIFIER', 'stored baseline output (failure/gap or timing) linked to the task record'],
};

afterEach(cleanRoots);
beforeEach(() => { resetNativeBackendCache(); });
afterEach(() => { resetNativeBackendCache(); });

d018('b33 lane M, family 018 — measured fast path vs baseline at the same real workload', () => {
  it('family 018: the native impact fast path and the JS baseline drive the same real repo workload, and the measured comparison records the same correctness, the same compatibility and the same verification criteria with the preference chosen on the measured totals', async () => {
    // sentence identity: sha256(master sentence) prefix equals the ledger textSha of every pooled row
    for (const w of FAMILIES['018']) {
      expect(sha16(MEASURED_SENTENCES['018']), `${w}:018 textSha`).toBe(ledgerRow(w, '018').textSha);
    }

    // the REAL workload: this repo's own committed import graph + tests map (the same payload shape
    // the established impact bench drives over the real repo), driven by BOTH engines unchanged
    const edges = JSON.parse(fs.readFileSync(path.join(REPO, '.cache/index/imports.json'), 'utf8')).items;
    const testsMap = JSON.parse(fs.readFileSync(path.join(REPO, '.cache/index/tests-map.json'), 'utf8')).items;
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b33-m018-'));
    try {
      const payload = { root: REPO, stateDir: path.join(base, 'native-state'), edges, testsMap, files: [...new Set(edges.map((e) => e.from))] };
      const workload = {
        command: 'ukit-native impact op vs computeImpact over the real repo graph',
        testScope: 'template_project/.claude/ukit/index (real repo import graph selection)',
        inputFixture: '.cache/index/imports.json + .cache/index/tests-map.json',
        outputObligations: ['identical cold and warm classification on both engines', 'warm medians recorded from real samples'],
      };
      const host = { platform: process.platform, arch: process.arch, node: process.version, osRelease: os.release(), cpus: os.cpus().length };
      const config = { indexSchema: 2, workloadSource: 'committed repo index' };

      // native fast path: the shipped prebuild binary through the v2 protocol — seed cold, then 3
      // real warm samples
      const nativeRun = async () => {
        const r = await runNativeOpV2('impact', payload, { candidateId: 'cand', projectId: 'b33-m018', env: { UKIT_NATIVE_BIN: bin, UKIT_NATIVE: '' } });
        if (!r.ok) throw new Error(`native impact op failed: ${r.status}/${r.reason}/${r.detail}`);
        return r.payload;
      };
      const nCold = await nativeRun();
      let nWarm = null;
      const nativeSamples = [];
      for (let i = 0; i < 3; i++) { const t0 = performance.now(); nWarm = await nativeRun(); nativeSamples.push(performance.now() - t0); }

      // JS baseline (the twin the shipped code falls back to): same payload, its own state dir
      const jsState = path.join(base, 'js-state');
      const jsRun = () => computeImpact({ ...payload, stateDir: jsState, projectId: 'b33-m018' });
      const jCold = await jsRun();
      let jWarm = null;
      const jsSamples = [];
      for (let i = 0; i < 3; i++) { const t0 = performance.now(); jWarm = await jsRun(); jsSamples.push(performance.now() - t0); }

      // ---- clause 1: same correctness — both engines classify the real workload identically,
      // cold AND warm (the impactParity strip convention: the JS twin is conservative by design)
      const strip = (r) => ({
        cold: r.cold, changes: r.changes, affected: r.plan.affectedTests,
        uncertain: r.nativeUncertain ?? r.uncertain,
        reasons: (r.reasons ?? []).filter((x) => x !== 'js-fallback-no-authority'),
      });
      expect(canon(strip(nCold)), 'cold classification identical on both engines').toBe(canon(strip(jCold)));
      expect(canon(strip(nWarm)), 'warm classification identical on both engines').toBe(canon(strip(jWarm)));

      // the comparison records, built from the real samples by the established speed-compare harness
      const commit = execFileSync('git', ['-C', REPO, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      const jsFp = sha256File(path.join(REPO, 'template_project/.claude/ukit/index/lib/impact.mjs'));
      const nativeFp = sha256File(bin);
      const ev = [
        { check: 'impact-parity-cold', ref: `test:${DRIVING}` },
        { check: 'impact-parity-warm', ref: `test:${DRIVING}` },
      ];
      const rec = (samples, candidate, opRef, over = {}) => baselineRecord({
        workload, selectedChecks: ['impact-parity-cold', 'impact-parity-warm'], acceptedEvidence: ev,
        provenance: { commit, candidate }, cacheState: 'warm', host, config,
        samplesMs: samples, operationRef: opRef, ...over,
      });
      const jsRec = rec(jsSamples, jsFp, 'op:js-twin-impact-warm');
      const nativeRec = rec(nativeSamples, nativeFp, 'op:native-impact-warm');

      // ---- clause 2: same compatibility — the comparison is fair (same workload, selected checks,
      // authorizations, release criteria, host, configuration and cache state) and the verdict is a
      // real measured one from our own samples, never an assumption
      expect(fairComparison(jsRec, nativeRec), 'compatibility: workload/host/config all match').toEqual({ fair: true, reasons: [] });
      const { status, result } = speedClaim({ claim: 'faster via the native fast path', baseline: jsRec, candidate: nativeRec });
      expect(status, 'the comparison is measured, not open').toBe('measured');
      expect(result.verdict).toMatch(/^(faster|slower|equal)$/);
      expect(Number.isFinite(result.baselineMs) && result.baselineMs > 0, 'a real recorded baseline median').toBe(true);
      expect(Number.isFinite(result.candidateMs) && result.candidateMs > 0, 'a real recorded candidate median').toBe(true);
      // teeth: a side on a different host or configuration is not a comparable fast path
      expect(speedClaim({ claim: 'x', baseline: rec(jsSamples, jsFp, 'op:other-host', { host: { ...host, node: 'v20.0.0' } }), candidate: nativeRec }))
        .toMatchObject({ status: 'open', prerequisite: 'host differs' });
      expect(speedClaim({ claim: 'x', baseline: rec(jsSamples, jsFp, 'op:other-config', { config: { ...config, indexSchema: 3 } }), candidate: nativeRec }))
        .toMatchObject({ status: 'open', prerequisite: 'configuration differs' });

      // ---- clause 3: same verification criteria — proof parity across the comparison (same proof
      // inventory, verifier bound to each real artifact fingerprint with the same checks passing)
      const proofInventory = { 'b33-lane-m-018': { status: 'done', proof: [`test:${DRIVING}`] } };
      const verifierRun = (candidate) => ({ verifier: 'release:verify', candidate, checks: { 'impact-parity-cold': 'pass', 'impact-parity-warm': 'pass' }, verdict: 'PASS' });
      expect(proofParity({ inventories: { before: proofInventory, after: proofInventory }, verifierRuns: { before: verifierRun(jsFp), after: verifierRun(nativeFp) } }))
        .toEqual({ parity: true, reasons: [] });
      // teeth: a dropped check on the candidate breaks verification parity and is named
      expect(proofParity({
        inventories: { before: proofInventory, after: proofInventory },
        verifierRuns: { before: verifierRun(jsFp), after: { verifier: 'release:verify', candidate: nativeFp, checks: { 'impact-parity-cold': 'pass' }, verdict: 'PASS' } },
      }).reasons).toEqual(['checks not run on candidate: impact-parity-warm']);

      // ---- clause 1 teeth (correctness refusal): a candidate without accepted evidence on a
      // selected check is refused, named
      expect(compareRuns(jsRec, rec(nativeSamples, nativeFp, 'op:native-impact-warm', { acceptedEvidence: [ev[0]] })))
        .toMatchObject({ verdict: 'not-accepted', reasons: ['check impact-parity-warm has no accepted evidence on the candidate'] });

      // ---- the PREFER clause: the choice is made on measured end-to-end totals among proof-carrying
      // options, never on an isolated-stage speedup
      const pick = chooseApproach([
        { name: 'js-baseline', isolatedMs: Math.min(...jsSamples), totalMs: median(jsSamples), endToEndProof: 'pass' },
        { name: 'native-fast-path', isolatedMs: Math.min(...nativeSamples), totalMs: median(nativeSamples), endToEndProof: 'pass' },
      ]);
      const faster = median(nativeSamples) < median(jsSamples) ? 'native-fast-path' : 'js-baseline';
      expect(pick.chosen, `the measured winner (${faster}) is chosen on recorded totals`).toBe(faster);
      // teeth: a faster-looking option without end-to-end proof loses with the concrete reason
      const trap = chooseApproach([
        { name: 'looks-fast-no-proof', isolatedMs: 1, totalMs: median(jsSamples) * 3, endToEndProof: 'fail' },
        { name: 'measured', isolatedMs: median(jsSamples), totalMs: median(jsSamples), endToEndProof: 'pass' },
      ]);
      expect(trap.chosen).toBe('measured');
      expect(trap.looksFasterButLost).toEqual(['looks-fast-no-proof']);
    } finally {
      fs.rmSync(base, { recursive: true, force: true });
    }
  });
});

describe('b33 lane M, family 028 — representative failure capture through the most direct supported baseline', () => {
  it('family 028: representative failures are captured through the most direct supported baseline entry points with the environment and the result recorded', async () => {
    // sentence identity for every pooled row (including the two honest keep-partial rows)
    for (const w of FAMILIES['028']) {
      expect(sha16(MEASURED_SENTENCES['028']), `${w}:028 textSha`).toBe(ledgerRow(w, '028').textSha);
    }
    // representativeness tie: every accepted 028 row names exactly one capture class, and the tied
    // fragment is an exact substring of the row's own recorded ledger gap text
    const tied = new Set();
    for (const [w, [cls, fragment]] of Object.entries(TIE_028)) {
      const item = `${w}:028`;
      expect(ACCEPTED_FAMILIES['028'], `${item} is an accepted row`).toContain(w);
      expect(ledgerRow(w, '028').gap, `${item}: ledger gap names the ${cls} fragment`).toContain(fragment);
      expect(tied.has(item), `${item} tied to exactly one capture class`).toBe(false);
      tied.add(item);
    }
    const accepted = ACCEPTED_FAMILIES['028'].map((w) => `${w}:028`);
    expect([...tied].sort(), 'every accepted 028 row is tied to a capture class').toEqual([...accepted].sort());

    // ---- capture 1: the release verifier (the most direct supported baseline entry point) against a
    // disposable consumer with a failing core-lane tool. Env + result are recorded in the persisted
    // run record: invocation (node/platform/arch/osRelease/cpus/probe config), failed phase, gate.
    const verifierRoots = [];
    try {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b33-m028-ver-'));
      const binDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b33-m028-bin-'));
      verifierRoots.push(root, binDir);
      fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' })}\n`);
      spawnSync('git', ['init', '-q', root]);
      spawnSync('git', ['-C', root, 'add', 'package.json']);
      spawnSync('git', ['-C', root, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '-m', 'c1']);
      const tool = (name, body) => { fs.writeFileSync(path.join(binDir, name), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(binDir, name), 0o755); };
      tool('yarn', 'echo "core lane boom: 3 failing" >&2\nexit 1');
      tool('npm', 'exit 0');
      const r = spawnSync(process.execPath, [path.join(REPO, 'scripts/release/verify-release.mjs')], {
        cwd: root, encoding: 'utf8', timeout: 60_000,
        env: { ...process.env, PATH: `${binDir}:${process.env.PATH}`, UKIT_VERIFY_CONCURRENCY: '4', UKIT_VERIFY_PROBE: 'b33-m028' },
      });
      expect(r.status, 'the verifier run really failed').not.toBe(0);
      const evidenceDir = r.stdout.match(/run evidence ([^\n]+)/)?.[1].trim();
      expect(evidenceDir, 'the verifier recorded its run evidence directory').toBeTruthy();
      verifierRoots.push(evidenceDir);
      const run = JSON.parse(fs.readFileSync(path.join(evidenceDir, 'result.json'), 'utf8'));
      expect(run.result, 'the recorded result is a failure').toBe('failed');
      expect(run.gate).toMatchObject({ decision: 'refuse' });
      // the environment is recorded (probe config + toolchain of the executing runtime)
      expect(run.invocation.config).toMatchObject({ UKIT_VERIFY_PROBE: 'b33-m028', UKIT_VERIFY_CONCURRENCY: '4' });
      expect(run.invocation.platform).toBe(process.platform);
      expect(run.invocation.node).toBe(process.version);
      // the captured failure itself is recorded: the failed phase + its log carry the real output
      const failedIdx = run.phases.findIndex((p) => p && p.nativeExitCode !== 0);
      expect(failedIdx, 'a failed phase is recorded').toBeGreaterThan(-1);
      const phaseLog = path.join(evidenceDir, `phase-${failedIdx}.log`);
      expect(fs.existsSync(phaseLog) && fs.readFileSync(phaseLog, 'utf8').includes('core lane boom: 3 failing'),
        'the captured failure output is stored in the phase log').toBe(true);
    } finally {
      for (const p of verifierRoots) fs.rmSync(p, { recursive: true, force: true });
    }

    // ---- capture 2: reviewer unavailability through the Sol advisor entry point (the supported
    // advisor harness: fake codex on PATH over a temp git repo; the call completes when the spawned
    // process exits — no sleeps). Env (projectRoot, PATH override, captured call log) and result
    // (unavailable status, quota reason, persisted failed call) are recorded; never a verdict.
    const FAKE = [
      '#!/usr/bin/env node',
      "const fs = require('fs');",
      "let input = '';",
      "process.stdin.on('data', (d) => { input += d; });",
      "process.stdin.on('end', () => {",
      "  fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ input }) + '\\n');",
      "  if (process.env.FAKE_ADVISOR_QUOTA === '1') { console.error('429 rate limit: quota exceeded'); process.exit(1); }",
      "  const val = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : null; };",
      "  fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE);",
      '});',
    ].join('\n');
    const solUrl = (f) => pathToFileURL(path.join(REPO, 'template_project/.claude/ukit/runtime', f)).href;
    const adv = await import(solUrl('sol-advisor.mjs'));
    const sol = await import(solUrl('sol-review.mjs'));
    const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b33-m028-sol-')));
    const saved = { ...process.env };
    const SID = 'b33-m028';
    try {
      const fakeDir = path.join(tmp, 'fake');
      const fakeLog = path.join(tmp, 'fake-codex.jsonl');
      fs.mkdirSync(fakeDir);
      fs.mkdirSync(path.join(tmp, 'bin'));
      fs.mkdirSync(path.join(tmp, 'src'));
      fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
      fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
      fs.writeFileSync(path.join(tmp, '.gitignore'), 'fake/\nbin/\n.ukit/\n');
      seedGitRepo(tmp);
      process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
      process.env.FAKE_DIR = fakeDir;
      process.env.FAKE_CODEX_LOG = fakeLog;
      delete process.env.UKIT_SOL_ADVISOR;
      sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
      sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
      process.env.FAKE_ADVISOR_QUOTA = '1';
      const r = await adv.runAdvise({ projectRoot: tmp, sessionId: SID, stage: 'implementation', question: 'Is this right?', ownerStop: () => false });
      // the captured failure is recorded as unavailable-with-reason, never as a verdict or approval
      expect(r.status).toBe('unavailable');
      expect(r.unavailableReason).toBe('quota');
      expect(r.reason).toMatch(/quota/);
      expect(r.assessment ?? r.verdict ?? null, 'availability is never approval').toBeNull();
      const led = adv.readAdvisorLedger(tmp, SID, 'session');
      expect(led.calls[0], 'the failed advisor call is persisted').toMatchObject({ status: 'failed', reason: 'quota' });
      expect(fs.existsSync(fakeLog) && fs.readFileSync(fakeLog, 'utf8').trim().length > 0, 'the captured call is recorded in the env log').toBe(true);
    } finally {
      process.env = saved;
      fs.rmSync(tmp, { recursive: true, force: true });
    }

    // ---- capture 3: a representative recovery failure through the mission plan runtime (the
    // supported caller): a mutation intent without its receipt records the unreconciled state, the
    // next step is reconcile (never replay), and the reconcile action names the recovery rule.
    const ctx = await setup();
    expect((await setPlan({ ...ctx, objective: 'parent objective', milestones: [{ id: 'A', title: 'first' }] })).ok).toBe(true);
    await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
    expect((await intendMutation({ ...ctx, id: 'publish-1.0.0', action: 'npm publish', target: 'npm:pkg@1.0.0' })).ok).toBe(true);
    const st = readPlan(ctx.projectRoot, ctx.missionId);
    expect(nextStep(st).kind, 'the recorded gap is unreconciled: recover, never replay').toBe('reconcile-mutation');
    expect(reconcile(st, {}).actions.join(' ')).toMatch(/never replay/);

    // ---- capture 4: a representative denial through the mission PreToolUse hook (the supported
    // hook-chain caller): eight background agents admitted, the ninth denied with the recorded
    // reason, and the chain runner turns the deny into exit 2.
    const c = await setup();
    const pre = (id, input = {}, env) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env, payload: { session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', ...input } } });
    for (let i = 0; i < 8; i++) expect((await pre(`t${i}`, { run_in_background: true })).stdout).toBe('');
    const deny = JSON.parse((await pre('t8', { run_in_background: true })).stdout).hookSpecificOutput;
    expect(deny.permissionDecision, 'the captured gap is a real recorded denial').toBe('deny');
    expect(deny.permissionDecisionReason).toBe('8 subagents already running for this task; wait for one to finish or run it inline.');
    expect((await pre('t9', {}, { UKIT_HOOK_CHAIN_RUNNER: '1' })).code).toBe(2);
  });
});
