// @test-size small
// Shared helpers for the batch-33 measured-comparison lane (Lane M, families 018 + 028). Mirrors the
// b32 proof-lane helper shape (tests/trace/b32/h-proof-step-helpers.mjs): ledger row lookup over
// docs/release/v5-trace/V5-xx.json, sha16 over the whitespace-normalized master sentence, mechanical
// ref resolution over the tracked tree, and the closeRow closure bar used by every per-row it().
// Read-only over the committed tree; the real drives live here as memoized helpers so the family
// driving test (m-measured-records.test.js) and the per-row closure cases share ONE real drive.
//
// Closure bar (batch 33, measured-comparison lane): a row closes ONLY if the committed batch
// evidence docs/release/evidence/v5-batch33-closures.json carries an entry for the row's item with
// (1) the row's ledger textSha, (2) lane 'measured-comparison', outcome 'accepted' and a non-empty
// audit basis, (3) a ref that resolves to a tracked repo path AND cites the row's own per-row case
// title in the lane's rows file (m-measured-rows-a/b.test.js) byte-exactly, with the family driving
// test named by the record's driving field, and (4) the committed record carries the real measured
// content of the drive (018: warm samples, totals, decision, verifier checks; 028: capture class,
// entry, env, result) — the numbers live in the committed evidence, not only in temp files.
// Never loosened to hit a count; evidence is never invented.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { computeImpact } from '../../../template_project/.claude/ukit/index/lib/impact.mjs';
import { runNativeOpV2 } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import {
  baselineRecord, compareRuns, chooseApproach, fairComparison, proofParity, speedClaim,
} from '../../../scripts/bench/speed-compare.mjs';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { setPlan, setCandidate, intendMutation, readPlan, nextStep, reconcile } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { setup } from '../../mission/_wp3-helpers.js';
import { seedGitRepo } from '../../helpers/gitSeed.js';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const CLOSURES = 'docs/release/evidence/v5-batch33-closures.json';
export const DRIVING = 'tests/trace/b33/m-measured-records.test.js';
export const ROWS_FILE = {
  '018': 'tests/trace/b33/m-measured-rows-a.test.js',
  '028': 'tests/trace/b33/m-measured-rows-b.test.js',
};

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The two measured-comparison family master sentences, identical in every pooled workstream's master
// capture; the 16-hex sha256 prefix is what the ledger records per row (the driving test sha-verifies
// this against every pooled row's recorded textSha).
export const MEASURED_SENTENCES = {
  '018': 'Prefer a measured fast path that meets the same correctness, compatibility, and verification criteria.',
  '028': 'Capture a representative failure or gap through the most direct supported baseline.',
};

// The lane-M candidate set (37 rows, all partial at the b33 base): workstream x measured-comparison
// requirement. Family 018 pools all 20 workstreams; family 028 excludes V5-02/V5-04/V5-20 (their
// baseline-shaped gaps are the recurring live-artifact obstacle named in the plan).
export const FAMILIES = {
  '018': ['V5-01', 'V5-02', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19', 'V5-20'],
  '028': ['V5-01', 'V5-03', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19'],
};

// The rows the lane does NOT close after the independent audit (CHANGES-REQUESTED, 13/37 accepted on
// the first round). Honest keep-partial, each tied to its own recorded ledger gap text:
//  - 018 group (a) V5-06/11/13/14/15/16/17/18/19/20: the batch-25 gap says the ONLY comparator proof
//    is scripts/bench/speed-compare.mjs, which is not shipped and is called by no shipped code — the
//    drive records through that same unshipped harness, so the gap is unchanged by the test.
//  - 018 group (b) V5-02/03/07/08/12: the gap names a workstream-specific fast path (dispatch,
//    decision-driven work, sol-review, recovery, v5 vs v4) the impact-op drive does not measure.
//  - 028 V5-11 (upgrade graph via ukit update), V5-12 (delegated-task baseline), V5-13 (lean-pass
//    entry-point resolution), V5-17 (pre-change memory baseline): failure classes the four captures
//    do not represent.
export const KEEP_PARTIAL = [
  'V5-02:018', 'V5-03:018', 'V5-06:018', 'V5-07:018', 'V5-08:018', 'V5-11:018', 'V5-12:018', 'V5-13:018',
  'V5-14:018', 'V5-15:018', 'V5-16:018', 'V5-17:018', 'V5-18:018', 'V5-19:018', 'V5-20:018',
  'V5-11:028', 'V5-12:028', 'V5-13:028', 'V5-17:028',
];
// Round-2 audit REJECTED rows: emptied after the round-3 audit ACCEPTED the serial-capture
// determinism fix on the current fixed state (UKIT_VERIFY_CONCURRENCY=1, natively honored by the
// shipped verifier; the recorded CAPTURE_VERIFIER content proven byte-identical across 3 fresh
// capture drives, contrast teeth intact) and ruled the 9 CAPTURE_VERIFIER 028 rows accept-eligible
// with «no remaining gap beyond the mechanical restore pass» — so they carry per-row closure cases
// and CAPTURE_028 tie entries again. The export is kept (empty) so the accepted-set derivation and
// any later audit round keep a single place to carry a non-accepted list.
export const REJECTED = [];
export const ACCEPTED_FAMILIES = Object.fromEntries(Object.entries(FAMILIES).map(([id, wsList]) => [id, wsList.filter((w) => !KEEP_PARTIAL.includes(`${w}:${id}`) && !REJECTED.includes(`${w}:${id}`))]));

export const ROWS = Object.entries(FAMILIES).flatMap(([id, wsList]) => wsList.map((w) => ({ item: `${w}:${id}`, ws: w, id })));

// Flip-safety: a row this batch may flip is asserted only against its CURRENT ledger state. These
// fragments tie each row to the proof shape its own recorded gap asks for; the tie is asserted only
// while the row is still partial (pre-flip) — once the ledger flips the row (status 'done', gap
// cleared) the tie is carried by the committed closure record instead, never by stale gap text.
// Family 018 accepted rows: generic recorded-artifact gaps the measured drive satisfies.
export const FRAGMENT_018_ACCEPTED = {
  'V5-01': 'no recorded evidence artifact yet',
  'V5-04': 'no recorded evidence artifact yet',
  'V5-05': 'no recorded evidence artifact yet',
  'V5-09': 'no test or benchmark records a fast path meeting the same criteria',
  'V5-10': 'no measured fast-path comparison recorded',
};
// Family 018 keep-partial rows: the fragment of each row's own gap that names why it stays partial.
export const FRAGMENT_018_KEEP_PARTIAL = {
  'V5-02': 'fast-path vs baseline comparison exists for V5-02 dispatch',
  'V5-03': 'fast-path comparison for decision-driven work',
  'V5-07': 'fast-path comparison for sol-review',
  'V5-08': 'fast-path comparison for recovery',
  'V5-12': 'no measured fast path compared against v4',
  'V5-06': 'scripts/bench/speed-compare.mjs',
  'V5-11': 'scripts/bench/speed-compare.mjs',
  'V5-13': 'scripts/bench/speed-compare.mjs',
  'V5-14': 'scripts/bench/speed-compare.mjs',
  'V5-15': 'scripts/bench/speed-compare.mjs',
  'V5-16': 'scripts/bench/speed-compare.mjs',
  'V5-17': 'scripts/bench/speed-compare.mjs',
  'V5-18': 'scripts/bench/speed-compare.mjs',
  'V5-19': 'scripts/bench/speed-compare.mjs',
  'V5-20': 'scripts/bench/speed-compare.mjs',
};
// Family 028 accepted rows: per row, the capture class representing its material gap and the exact
// fragment of the row's own recorded ledger gap text that ties them (mechanical, not vibes). The 9
// CAPTURE_VERIFIER entries were restored after the round-3 audit accepted the serial-capture fix
// (see REJECTED above) — the family driving test enforces every tie at the CAPTURE_028 walk.
export const CAPTURE_028 = {
  'V5-01': ['CAPTURE_VERIFIER', 'no recorded evidence artifact yet'],
  'V5-03': ['CAPTURE_VERIFIER', 'no recorded evidence artifact yet'],
  'V5-05': ['CAPTURE_VERIFIER', 'no recorded evidence artifact yet'],
  'V5-06': ['CAPTURE_VERIFIER', 'Recorded baseline (failure reproduction or timing/resource measurement)'],
  'V5-07': ['CAPTURE_ADVISOR', 'Recorded baseline (failure reproduction or timing/resource measurement)'],
  'V5-08': ['CAPTURE_RECOVERY', 'recovery failure through a supported caller'],
  'V5-09': ['CAPTURE_DISPATCH', 'no product artifact proves it'],
  'V5-10': ['CAPTURE_VERIFIER', 'Recorded baseline (failure reproduction or timing/resource measurement)'],
  'V5-14': ['CAPTURE_VERIFIER', 'Recorded baseline (failure reproduction or timing/resource measurement)'],
  'V5-15': ['CAPTURE_VERIFIER', 'Recorded baseline (failure reproduction or timing/resource measurement)'],
  'V5-16': ['CAPTURE_DISPATCH', 'no product artifact proves it'],
  'V5-18': ['CAPTURE_VERIFIER', 'stored baseline output (failure/gap or timing) linked to the task record'],
  'V5-19': ['CAPTURE_VERIFIER', 'stored baseline output (failure/gap or timing) linked to the task record'],
};
// Family 028 keep-partial rows: the fragment of each row's own gap naming the failure class no
// capture represents (the honest basis, asserted flip-safely).
export const FRAGMENT_028_KEEP_PARTIAL = {
  'V5-11': 'upgrade graph from real v4 predecessor via ukit update',
  'V5-12': 'neither a delegated task nor a timing baseline',
  'V5-13': 'baseline/entry-point resolution for the lean pass not proven',
  'V5-17': 'pre-change memory failure capture through the memory runtime entry point',
};

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  expect(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`).toBeTruthy();
  return req;
};

// Flip-safe gap tie: assert the fragment against the row's own gap ONLY while the row is partial
// (pre-flip ledger state is then the current state); a flipped row ('done', gap cleared) carries its
// tie in the committed closure record, so no assertion reads stale gap text.
export const expectGapTie = (ws, id, fragment, label) => {
  const row = ledgerRow(ws, id);
  if (row.status === 'partial') expect(row.gap, label).toContain(fragment);
  else expect(row.status, `${label} — row already flipped, tie carried by the closure record`).toBe('done');
};

// Every cited ref must be a TRACKED repo path that exists (+#L<n> within EOF when the fragment is a
// line anchor; a title fragment is resolved by itTitleExists by the caller). Mirrors the b32 helper's
// mechanical resolution walk.
const trackedFiles = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
export const refResolves = (refStr) => {
  const p = String(refStr).replace(/^ref:/, '').replace(/^test:/, '');
  const hashIdx = p.indexOf('#');
  const filePart = hashIdx >= 0 ? p.slice(0, hashIdx) : p;
  if (!trackedFiles.has(filePart) || !fs.existsSync(path.join(ROOT, filePart))) return false;
  if (hashIdx >= 0) {
    const m = /^L(\d+)$/.exec(p.slice(hashIdx + 1));
    if (!m) return true; // title fragment — resolved mechanically by itTitleExists
    const lines = fs.readFileSync(path.join(ROOT, filePart), 'utf8').split('\n').length;
    if (Number(m[1]) > lines) return false;
  }
  return true;
};

// A cited it() title must exist in the cited file (single- or double-quoted title only; the lane
// never writes backtick titles, so a template-literal title in a cited file is cite-breaking drift).
export const itTitleExists = (file, title) => {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const esc = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\bit\\((['"])${esc}\\1`).test(src);
};

// Lazy loader for the batch-33 closure evidence. The file does NOT exist until apply-b33 commits it;
// loading it before then is the rows files' DESIGNED RED (a clear missing-file error, never a silent
// pass). The family driving test never calls this, so it stays green either way.
let closuresDoc;
export const closuresEvidence = () => {
  if (closuresDoc !== undefined) return closuresDoc;
  const abs = path.join(ROOT, CLOSURES);
  if (!fs.existsSync(abs)) {
    throw new Error(`${CLOSURES} is not committed yet — apply-b33 lands the batch-33 closure evidence; the lane-M per-row closure cases are RED by design until then (this is the only allowed failure)`);
  }
  closuresDoc = JSON.parse(fs.readFileSync(abs, 'utf8'));
  return closuresDoc;
};

// The family driving test + batch closure evidence every accepted row record must cite.
export const MEASURED_EVIDENCE = {
  '018': [DRIVING, CLOSURES],
  '028': [DRIVING, CLOSURES],
};

// The real native fast path (tracked prebuild for this host). null = not drivable here; the family
// 018 driving test and the rows-a closure cases skip, exactly like the native parity tests.
export const HOST_BINARY = resolveHostBinary();

// key-order-insensitive structural compare (used for flip-safe equality of deterministic content)
const canon = (v) => JSON.stringify((function sort(x) { return Array.isArray(x) ? x.map(sort) : (x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).sort().map(([k, y]) => [k, sort(y)])) : x); })(v));
const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// ---------------------------------------------------------------------------
// family 018: the real measured drive (memoized; shared by the driving test and rows-a).
// The workload is SELF-CONTAINED and deterministic: the real buildCodeIndex
// (template_project/.claude/ukit/index/lib/index-core.mjs) runs over the real tracked repo tree
// copied into a temp dir, generating imports.json + tests-map.json there — never the gitignored
// repo .cache/index (the audit defect: ENOENT on a fresh clone). Both engines (the shipped native
// prebuild impact op = fast path, and the JS twin computeImpact = baseline) drive that same
// generated workload; the comparison is recorded by the established speed-compare.mjs harness and
// the verification-criteria clause uses a REAL scripts/release/verify-release.mjs PASS run.
// ---------------------------------------------------------------------------
const WORKLOAD_COMMAND = 'ukit-native impact op vs computeImpact over the real repo graph generated in-test by the real buildCodeIndex';

const measuredContentOf = ({ jsSamples, nativeSamples, jsFp, nativeFp, claim, realVerifier }) => ({
  kind: 'measured-fast-path-vs-baseline',
  workload: {
    command: WORKLOAD_COMMAND,
    testScope: 'template_project/.claude/ukit/index (real repo import graph, generated in-test over the tracked repo tree)',
    inputFixture: 'generated .cache/index imports.json + tests-map.json in a temp dir (self-contained, deterministic)',
    outputObligations: ['identical cold and warm classification on both engines', 'warm medians recorded from real samples'],
  },
  engines: { baseline: 'computeImpact (JS twin)', candidate: 'ukit-native impact op (v2 protocol, shipped prebuild)' },
  checks: ['impact-parity-cold', 'impact-parity-warm'],
  fingerprint: { baseline: jsFp, candidate: nativeFp },
  warmSamplesMs: { baseline: jsSamples, candidate: nativeSamples },
  totalsMs: { baseline: medianOf(jsSamples), candidate: medianOf(nativeSamples) },
  decision: claim.result.verdict,
  verifier: { verifier: 'release:verify', verdict: realVerifier.gate === 'pass' ? 'PASS' : realVerifier.gate, checks: realVerifier.checks },
});

let drivePromise = null;
export const measuredDrive = () => {
  if (!drivePromise) drivePromise = runMeasuredDrive().catch((e) => { drivePromise = null; throw e; });
  return drivePromise;
};
export const measuredComparisonContent = async () => {
  const { content } = await measuredDrive();
  if (process.env.UKIT_B33_RECORD) fs.writeFileSync(process.env.UKIT_B33_RECORD, JSON.stringify(content)); // .github/ci/native-records.mjs copies it into the evidence
  return content;
};

async function runMeasuredDrive() {
  if (!HOST_BINARY) throw new Error('no host native binary — the measured fast path is not drivable on this host');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b33-m018-idx-'));
  try {
    // copy the tracked repo tree (existence-filtered: concurrent lanes may add/remove files) and
    // build the index there with the REAL builder — the workload exists on a fresh clone too
    for (const rel of execFileSync('git', ['ls-files', '-z'], { cwd: ROOT }).toString().split('\0').filter(Boolean)) {
      const src = path.join(ROOT, rel);
      const dst = path.join(root, rel);
      if (!fs.existsSync(src)) continue;
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
    }
    const { buildCodeIndex } = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/index/lib/index-core.mjs')).href);
    await buildCodeIndex({ rootDir: root, deadlineMs: 180_000 });
    const edges = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/imports.json'), 'utf8')).items;
    const testsMap = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/tests-map.json'), 'utf8')).items;
    if (!edges.length || !testsMap.length) throw new Error('the generated index workload is empty');

    const payload = { root, stateDir: path.join(root, 'native-state'), edges, testsMap, files: [...new Set(edges.map((e) => e.from))] };
    const nativeRun = async () => {
      const r = await runNativeOpV2('impact', payload, { candidateId: 'cand', projectId: 'b33-m018', env: { UKIT_NATIVE_BIN: HOST_BINARY, UKIT_NATIVE: '' } });
      if (!r.ok) throw new Error(`native impact op failed: ${r.status}/${r.reason}/${r.detail}`);
      return r.payload;
    };
    const jsRun = () => computeImpact({ ...payload, stateDir: path.join(root, 'js-state'), projectId: 'b33-m018' });

    const nCold = await nativeRun();
    const nativeSamples = [];
    let nWarm = null;
    for (let i = 0; i < 3; i++) { const t0 = performance.now(); nWarm = await nativeRun(); nativeSamples.push(performance.now() - t0); }
    const jCold = await jsRun();
    const jsSamples = [];
    let jWarm = null;
    for (let i = 0; i < 3; i++) { const t0 = performance.now(); jWarm = await jsRun(); jsSamples.push(performance.now() - t0); }

    // same correctness: identical cold AND warm classification on both engines (the impactParity
    // strip convention: the JS twin is conservative by design) — the drive refuses to record a
    // comparison whose sides do not classify the same workload identically
    const strip = (r) => ({
      cold: r.cold, changes: r.changes, affected: r.plan.affectedTests,
      uncertain: r.nativeUncertain ?? r.uncertain,
      reasons: (r.reasons ?? []).filter((x) => x !== 'js-fallback-no-authority'),
    });
    const coldCanon = canon(strip(nCold));
    const warmCanon = canon(strip(nWarm));
    if (coldCanon !== canon(strip(jCold))) throw new Error('cold classification differs between the engines — no comparison recorded');
    if (warmCanon !== canon(strip(jWarm))) throw new Error('warm classification differs between the engines — no comparison recorded');

    // the comparison records, built from the real samples by the established speed-compare harness
    const commit = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    const jsFp = sha256File(path.join(ROOT, 'template_project/.claude/ukit/index/lib/impact.mjs'));
    const nativeFp = sha256File(HOST_BINARY);
    const ev = [
      { check: 'impact-parity-cold', ref: `test:${DRIVING}` },
      { check: 'impact-parity-warm', ref: `test:${DRIVING}` },
    ];
    const rec = (samples, candidate, opRef, over = {}) => baselineRecord({
      workload: { command: WORKLOAD_COMMAND, testScope: 'template_project/.claude/ukit/index (real repo import graph selection)', inputFixture: 'generated .cache/index imports.json + tests-map.json (temp dir)', outputObligations: ['identical cold and warm classification on both engines', 'warm medians recorded from real samples'] },
      selectedChecks: ['impact-parity-cold', 'impact-parity-warm'], acceptedEvidence: ev,
      provenance: { commit, candidate }, cacheState: 'warm',
      host: { platform: process.platform, arch: process.arch, node: process.version, osRelease: os.release(), cpus: os.cpus().length },
      config: { indexSchema: 2, workloadSource: 'generated-in-test repo index' },
      samplesMs: samples, operationRef: opRef, ...over,
    });
    const jsRec = rec(jsSamples, jsFp, 'op:js-twin-impact-warm');
    const nativeRec = rec(nativeSamples, nativeFp, 'op:native-impact-warm');
    const fair = fairComparison(jsRec, nativeRec);
    const claim = speedClaim({ claim: 'faster via the native fast path', baseline: jsRec, candidate: nativeRec });
    if (!fair.fair) throw new Error(`comparison not fair: ${fair.reasons.join('; ')}`);
    if (claim.status !== 'measured') throw new Error(`comparison not measured: ${claim.prerequisite}`);

    // verification criteria over a REAL verifier run: scripts/release/verify-release.mjs driven once
    // to PASS over a disposable consumer; the proof-parity verifier runs carry that run's recorded
    // checks (never hand-built literals)
    const realVerifier = await passingVerifierRun();
    const verifierRun = (candidate) => ({ verifier: 'release:verify', candidate, checks: realVerifier.checks, verdict: 'PASS' });
    const parity = proofParity({ inventories: { before: { 'b33-lane-m-018': { status: 'done', proof: [`test:${DRIVING}`] } }, after: { 'b33-lane-m-018': { status: 'done', proof: [`test:${DRIVING}`] } } }, verifierRuns: { before: verifierRun(jsFp), after: verifierRun(nativeFp) } });
    if (!parity.parity) throw new Error(`proof parity failed: ${parity.reasons.join('; ')}`);

    // the PREFER clause on measured end-to-end totals
    const pick = chooseApproach([
      { name: 'js-baseline', isolatedMs: Math.min(...jsSamples), totalMs: medianOf(jsSamples), endToEndProof: 'pass' },
      { name: 'native-fast-path', isolatedMs: Math.min(...nativeSamples), totalMs: medianOf(nativeSamples), endToEndProof: 'pass' },
    ]);
    const trap = chooseApproach([
      { name: 'looks-fast-no-proof', isolatedMs: 1, totalMs: medianOf(jsSamples) * 3, endToEndProof: 'fail' },
      { name: 'measured', isolatedMs: medianOf(jsSamples), totalMs: medianOf(jsSamples), endToEndProof: 'pass' },
    ]);

    // teeth over the SAME real records: a candidate without accepted evidence on a selected check is
    // refused; a side on a perturbed host or configuration is not comparable
    const noEvidenceTooth = compareRuns(jsRec, rec(nativeSamples, nativeFp, 'op:native-impact-warm', { acceptedEvidence: [ev[0]] }));
    const hostTooth = speedClaim({ claim: 'x', baseline: rec(jsSamples, jsFp, 'op:other-host', { host: { platform: process.platform, arch: process.arch, node: 'v20.0.0', osRelease: os.release(), cpus: os.cpus().length } }), candidate: nativeRec });
    const configTooth = speedClaim({ claim: 'x', baseline: rec(jsSamples, jsFp, 'op:other-config', { config: { indexSchema: 3, workloadSource: 'generated-in-test repo index' } }), candidate: nativeRec });
    // verification teeth: a dropped check (one real recorded check missing on the candidate), and
    // the REAL failing verifier run as the candidate side
    const droppedKey = Object.keys(realVerifier.checks).find((k) => k.includes('Local package dry-run'));
    const droppedChecks = { ...realVerifier.checks };
    delete droppedChecks[droppedKey];
    const droppedTooth = proofParity({
      inventories: { before: { 'b33-lane-m-018': { status: 'done', proof: [`test:${DRIVING}`] } }, after: { 'b33-lane-m-018': { status: 'done', proof: [`test:${DRIVING}`] } } },
      verifierRuns: { before: verifierRun(jsFp), after: { verifier: 'release:verify', candidate: nativeFp, checks: droppedChecks, verdict: 'PASS' } },
    });
    const failingRun = await failingVerifierCapture();
    const failingChecks = failingRun.checks;
    const failRunTooth = proofParity({
      inventories: { before: { 'b33-lane-m-018': { status: 'done', proof: [`test:${DRIVING}`] } }, after: { 'b33-lane-m-018': { status: 'done', proof: [`test:${DRIVING}`] } } },
      verifierRuns: { before: verifierRun(jsFp), after: { verifier: 'release:verify', candidate: nativeFp, checks: failingChecks, verdict: 'PASS' } },
    });

    return {
      content: measuredContentOf({ jsSamples, nativeSamples, jsFp, nativeFp, claim, realVerifier }),
      workload: { edges: edges.length, testsMap: testsMap.length, files: payload.files.length, generatedInTemp: root.startsWith(os.tmpdir()) },
      samples: { nativeCold: nCold, jsCold: jCold, nativeWarm: nWarm, jsWarm: jWarm, nativeSamples, jsSamples },
      canon: { cold: coldCanon, warm: warmCanon },
      fair, claim, parity, realVerifier, pick, trap,
      teeth: { noEvidenceTooth, hostTooth, configTooth, droppedKey, droppedTooth, failRunTooth },
      contentMeta: { jsFp, nativeFp, commit },
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// The REAL verifier runs (memoized). scripts/release/verify-release.mjs is the shipped release
// verifier entry point; the disposable consumer with stubbed yarn/npm on PATH is the established
// w108 harness pattern (fault injectors behind a real entry point). The PASS run backs the 018
// verification-criteria clause; the failing run is the 028 recorded-baseline capture AND the 018
// newly-failing tooth. Every temp dir is cleaned in finally.
// ---------------------------------------------------------------------------
// Determinism (round-2 audit defect, fixed): UKIT_VERIFY_CONCURRENCY=1 is natively honored by the
// shipped verifier (scripts/release/release-dag.mjs defaultConcurrency — explicit override, 1 =
// serial), so the first-failure-aborts-siblings semantics become order-deterministic: the recorded
// failedPhase is the FIRST yarn-invoking phase in the canonical phase order, and run.phases carries
// exactly phases 1..k. Under the previous concurrency 4, whichever yarn-invoking phase finished
// first was the sole recorded phase — three different values across five fresh audit runs. The
// capture content below must be reproducible byte-for-byte across fresh runs.
const VERIFIER_ENV = { UKIT_VERIFY_CONCURRENCY: '1', UKIT_VERIFY_PROBE: 'b33-m028' };
const PASSING_YARN = [
  '#!/bin/sh',
  'if [ -n "$UKIT_CORE_QUEUE_DIR" ]; then',
  '  mkdir -p "$UKIT_CORE_QUEUE_DIR"',
  '  [ -f "$UKIT_CORE_QUEUE_DIR/queue.json" ] || printf \'[["fixture.test.js"]]\' > "$UKIT_CORE_QUEUE_DIR/queue.json"',
  '  : > "$UKIT_CORE_QUEUE_DIR/done-0"',
  'fi',
  'exit 0',
].join('\n');

async function verifierRunCapture(outcome) {
  const roots = [];
  try {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b33-m028-ver-${outcome}-`));
    const binDir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b33-m028-bin-${outcome}-`));
    roots.push(root, binDir);
    fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' })}\n`);
    spawnSync('git', ['init', '-q', root]);
    spawnSync('git', ['-C', root, 'add', 'package.json']);
    spawnSync('git', ['-C', root, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '-m', 'c1']);
    const tool = (name, body) => { fs.writeFileSync(path.join(binDir, name), `#!/bin/sh\n${body}\n`); fs.chmodSync(path.join(binDir, name), 0o755); };
    // the failing toolchain is a yarn stub (a yarn-invoking phase is what fails and aborts first —
    // a core lane is never the recorded failure; relabelled per the round-2 audit)
    tool('yarn', outcome === 'pass' ? PASSING_YARN : 'echo "yarn stub boom: 3 failing" >&2\nexit 1');
    tool('npm', 'exit 0');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/verify-release.mjs')], {
      cwd: root, encoding: 'utf8', timeout: 120_000,
      env: { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH}`, ...VERIFIER_ENV },
    });
    const evidenceDir = r.stdout.match(/run evidence ([^\n]+)/)?.[1].trim();
    if (!evidenceDir) throw new Error(`the verifier recorded no run evidence directory (exit ${r.status})\nstdout: ${r.stdout?.slice(-800)}\nstderr: ${r.stderr?.slice(-800)}`);
    roots.push(evidenceDir);
    const run = JSON.parse(fs.readFileSync(path.join(evidenceDir, 'result.json'), 'utf8'));
    const checks = Object.fromEntries(run.phases.map((p, i) => [`phase ${i + 1}: ${p.label}`, p.nativeExitCode === 0 ? 'pass' : 'fail']));
    const failedIdx = run.phases.findIndex((p) => p.nativeExitCode !== 0);
    const failedPhase = failedIdx >= 0 ? run.phases[failedIdx].label : null;
    const phaseLog = failedIdx >= 0 ? fs.readFileSync(path.join(evidenceDir, `phase-${failedIdx}.log`), 'utf8') : null;
    const invocation = run.invocation;
    return {
      run, evidenceDir, phaseLog, invocation, checks, failedIdx, failedPhase,
      config: { UKIT_VERIFY_PROBE: invocation.config.UKIT_VERIFY_PROBE, UKIT_VERIFY_CONCURRENCY: invocation.config.UKIT_VERIFY_CONCURRENCY },
    };
  } finally {
    for (const p of roots) fs.rmSync(p, { recursive: true, force: true });
  }
}

let passRunPromise = null;
export const passingVerifierRun = () => {
  if (!passRunPromise) passRunPromise = (async () => {
    const cap = await verifierRunCapture('pass');
    if (cap.run.result !== 'passed' || cap.run.gate?.decision !== 'pass') {
      throw new Error(`the passing verifier capture did not PASS: result=${cap.run.result} gate=${JSON.stringify(cap.run.gate)}`);
    }
    return { result: cap.run.result, gate: cap.run.gate.decision, candidate: cap.run.candidate, checks: cap.checks };
  })().catch((e) => { passRunPromise = null; throw e; });
  return passRunPromise;
};

let failRunMemo = null;
export const failingVerifierCapture = () => {
  if (!failRunMemo) failRunMemo = (async () => {
    const cap = await verifierRunCapture('fail');
    if (cap.run.result !== 'failed') throw new Error(`the failing verifier capture did not fail: result=${cap.run.result}`);
    return {
      ...cap,
      content: {
        kind: 'supported-baseline-capture',
        class: 'CAPTURE_VERIFIER',
        entry: 'scripts/release/verify-release.mjs (the release verifier, the most direct supported baseline entry point)',
        env: { consumer: 'disposable committed git consumer (temp dir)', toolchain: 'failing yarn stub (the first yarn-invoking verifier phase fails and aborts siblings — a core lane is never the recorded failure) + passing npm stub on PATH', config: cap.config },
        result: { status: 'failed', gateDecision: cap.run.gate.decision, failedPhase: cap.failedPhase, capturedFailure: 'yarn stub boom: 3 failing' },
      },
    };
  })().catch((e) => { failRunMemo = null; throw e; });
  return failRunMemo;
};

// ---------------------------------------------------------------------------
// The other three 028 captures (memoized, each through a supported entry point, env + result
// recorded). Detail objects are returned for the driving test's assertions; `content` is the
// deterministic capture record persisted into the per-row closure record content.
// ---------------------------------------------------------------------------
const CAPTURE_ENTRY = {
  CAPTURE_ADVISOR: 'template_project/.claude/ukit/runtime/sol-advisor.mjs (runAdvise, the supported advisor entry point)',
  CAPTURE_RECOVERY: 'template_project/.claude/ukit/runtime/mission/plan.mjs (mission plan runtime, the supported caller)',
  CAPTURE_DISPATCH: 'template_project/.claude/hooks/mission-capture.mjs (PreToolUse hook, the supported hook-chain caller)',
};

let advisorMemo = null;
export const advisorCapture = () => {
  if (!advisorMemo) advisorMemo = runAdvisorCapture().catch((e) => { advisorMemo = null; throw e; });
  return advisorMemo;
};
async function runAdvisorCapture() {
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
  const solUrl = (f) => pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime', f)).href;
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
    const led = adv.readAdvisorLedger(tmp, SID, 'session');
    const fakeLogText = fs.readFileSync(fakeLog, 'utf8');
    return {
      result: r, ledgerCall: led.calls[0], fakeLogText,
      content: {
        kind: 'supported-baseline-capture',
        class: 'CAPTURE_ADVISOR',
        entry: CAPTURE_ENTRY.CAPTURE_ADVISOR,
        env: { projectRoot: 'temp git repo (disposable)', reviewer: 'fake codex stub on PATH with the quota failure injected', callLog: 'recorded (fake-codex.jsonl)' },
        result: { status: r.status, unavailableReason: r.unavailableReason, verdictRecorded: false, ledgerCall: `${led.calls[0].status}:${led.calls[0].reason}` },
      },
    };
  } finally {
    process.env = saved;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

let recoveryMemo = null;
export const recoveryCapture = () => {
  if (!recoveryMemo) recoveryMemo = runRecoveryCapture().catch((e) => { recoveryMemo = null; throw e; });
  return recoveryMemo;
};
async function runRecoveryCapture() {
  const ctx = await setup();
  const plan = await setPlan({ ...ctx, objective: 'parent objective', milestones: [{ id: 'A', title: 'first' }] });
  if (!plan.ok) throw new Error(`mission plan setup failed: ${JSON.stringify(plan)}`);
  await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' });
  const intent = await intendMutation({ ...ctx, id: 'publish-1.0.0', action: 'npm publish', target: 'npm:pkg@1.0.0' });
  if (!intent.ok) throw new Error(`mutation intent setup failed: ${JSON.stringify(intent)}`);
  const st = readPlan(ctx.projectRoot, ctx.missionId);
  const kind = nextStep(st).kind;
  const actions = reconcile(st, {}).actions.join(' ');
  return {
    ctx, nextKind: kind, actions,
    content: {
      kind: 'supported-baseline-capture',
      class: 'CAPTURE_RECOVERY',
      entry: CAPTURE_ENTRY.CAPTURE_RECOVERY,
      env: { mission: 'temp project root with a plan, a candidate and one unreceipted mutation intent', caller: 'mission plan runtime (setPlan/setCandidate/intendMutation/readPlan)' },
      result: { status: kind, nextStep: kind, rule: /never replay/.test(actions) ? 'never replay' : actions },
    },
  };
}

let dispatchMemo = null;
export const dispatchCapture = () => {
  if (!dispatchMemo) dispatchMemo = runDispatchCapture().catch((e) => { dispatchMemo = null; throw e; });
  return dispatchMemo;
};
async function runDispatchCapture() {
  const c = await setup();
  const DENY_REASON = '8 subagents already running for this task; wait for one to finish or run it inline.';
  const pre = (id, input = {}, env) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env, payload: { session_id: c.sessionKey, hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { description: `work ${id}`, subagent_type: 'general', ...input } } });
  const admitted = [];
  for (let i = 0; i < 8; i++) {
    const r = await pre(`t${i}`, { run_in_background: true });
    if (r.stdout !== '') throw new Error(`background agent ${i} was not admitted: ${r.stdout}`);
    admitted.push(`t${i}`);
  }
  const denyRaw = (await pre('t8', { run_in_background: true })).stdout;
  const deny = JSON.parse(denyRaw).hookSpecificOutput;
  const chain = await pre('t9', {}, { UKIT_HOOK_CHAIN_RUNNER: '1' });
  return {
    admitted, deny, chainCode: chain.code,
    content: {
      kind: 'supported-baseline-capture',
      class: 'CAPTURE_DISPATCH',
      entry: CAPTURE_ENTRY.CAPTURE_DISPATCH,
      env: { tool: 'Agent', run_in_background: true, admittedBeforeDeny: admitted.length, mission: 'temp project root (disposable)' },
      result: { status: deny.permissionDecision, decision: deny.permissionDecision, exitCode: chain.code, reason: deny.permissionDecisionReason },
    },
  };
}

const CAPTURE_RUNNERS = {
  CAPTURE_VERIFIER: failingVerifierCapture,
  CAPTURE_ADVISOR: advisorCapture,
  CAPTURE_RECOVERY: recoveryCapture,
  CAPTURE_DISPATCH: dispatchCapture,
};
export const captureContent = async (cls) => (await CAPTURE_RUNNERS[cls]()).content;

// ---------------------------------------------------------------------------
// Measured-content validation (closure-bar clause 4): the committed closure record must CARRY the
// real measured content — for 018 the deterministic fields must equal the live drive's (workload,
// engines, checks, fingerprints, verifier checks) and the timings/decision must be well-formed real
// records; for 028 the whole deterministic capture record must equal the live capture's.
// ---------------------------------------------------------------------------
const finiteSamples = (xs) => Array.isArray(xs) && xs.length >= 2 && xs.every((x) => Number.isFinite(x) && x >= 0);

export const validateMeasuredContent = (recorded, live, label) => {
  expect(recorded && typeof recorded === 'object', `${label}: the committed record carries the measured content (clause 4)`).toBe(true);
  expect(recorded.kind, `${label}: measured content kind`).toBe(live.kind);
  if (live.kind === 'measured-fast-path-vs-baseline') {
    for (const k of ['workload', 'engines', 'checks', 'fingerprint', 'verifier']) {
      expect(canon(recorded[k]), `${label}: measured.${k} matches the live drive (deterministic fields)`).toBe(canon(live[k]));
    }
    expect(recorded.verifier.verifier, `${label}: the verifier clause comes from the real release verifier`).toBe('release:verify');
    for (const side of ['baseline', 'candidate']) {
      expect(finiteSamples(recorded.warmSamplesMs?.[side]), `${label}: measured.warmSamplesMs.${side} carries >= 2 finite recorded samples`).toBe(true);
      expect(Number.isFinite(recorded.totalsMs?.[side]) && recorded.totalsMs[side] >= 0, `${label}: measured.totalsMs.${side} is a recorded total`).toBe(true);
    }
    expect(['faster', 'slower', 'equal'], `${label}: measured.decision is a real measured verdict`).toContain(recorded.decision);
  } else {
    expect(canon(recorded), `${label}: the committed capture record matches the live capture (deterministic env + result)`).toBe(canon(live));
  }
};

// The full closure bar for one candidate row. Used by every per-row it() in
// m-measured-rows-a/b.test.js; `measured` is the row's live measured/capture content produced by the
// shared real drive (measuredComparisonContent / captureContent).
export const closeRow = (ws, id, measured) => {
  const item = `${ws}:${id}`;
  const file = ROWS_FILE[id];
  expect(measured, `${item}: closeRow requires the live measured content of the shared real drive`).toBeTruthy();
  expect(ACCEPTED_FAMILIES[id], `${item}: per-row closure cases exist only for accepted rows`).toContain(ws);
  const row = ledgerRow(ws, id);
  const doc = closuresEvidence();
  expect(doc.batch, `${CLOSURES} is the batch-33 closure evidence`).toBe('b33');
  const rec = doc.entries?.find((e) => e.item === item);
  expect(rec, `${item}: committed closure record exists in ${CLOSURES} (closure-bar clause 1)`).toBeTruthy();
  expect(rec.textSha, `${item}: record textSha === ledger textSha (clause 3)`).toBe(row.textSha);
  expect(rec.lane, `${item}: lane is measured-comparison`).toBe('measured-comparison');
  expect(rec.outcome, `${item}: outcome accepted`).toBe('accepted');
  expect(typeof rec.basis === 'string' && rec.basis.trim().length > 0, `${item}: carries its audit basis`).toBe(true);
  expect(refResolves(rec.ref), `${item}: ref ${rec.ref} is a tracked repo path that resolves (clause 2)`).toBe(true);
  expect(rec.ref.startsWith(`test:${file}#`), `${item}: ref cites this row's own case in ${file} (clause 4)`).toBe(true);
  const title = rec.ref.slice(rec.ref.indexOf('#') + 1);
  expect(itTitleExists(file, title), `${item}: the cited per-row title exists in ${file} (clause 4)`).toBe(true);
  expect(rec.driving, `${item}: the record names the family driving test ${DRIVING} (clause 4)`).toBe(DRIVING);
  validateMeasuredContent(rec.measured, measured, item);
};
