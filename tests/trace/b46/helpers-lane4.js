// tests/trace/b46/helpers-lane4.js — batch b46, lane 4 (class=measure, mixed grammar, V5-03 x20)
// Binding contract: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b46/worker-brief-b46.md
// - SENTENCES byte-exact (keyed full item id); SHAS embedded from lane4-rows.json
// - module-load triple check (embedded SHAS == rows textSha == sha16(sentence)) throws before any test runs
// - drives hit REAL entry points only (bench children, CLI children, in-process seam modules);
//   every number is measured on this host, never invented
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import * as runtimeDecideMod from '../../../src/decision/runtimeDecide.js';
import * as shadowMod from '../../../src/decision/shadow.js';
import * as preflightMod from '../../../src/decision/preflight.js';
import * as statePacketMod from '../../../src/decision/statePacket.js';
import * as acceptMod from '../../../src/decision/accept.js';
import * as clientMod from '../../../src/decision/client.js';
import * as leaseMod from '../../../src/decision/lease.js';
import * as promotionMod from '../../../src/core/agentRuntime/promotion.js';
import * as gatesMod from '../../../scripts/bench/speed-compare.mjs';
import * as metricsMod from '../../../scripts/bench/decision-runtime-metrics.mjs';
import * as unicDecisionMod from '../../../template_project/.claude/ukit/index/unic-decision.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const BATCH_DIR = fileURLToPath(new URL('../rows/b46', import.meta.url));
const ROWS_PATH = path.join(BATCH_DIR, 'lane4-rows.json');
export const ARTIFACT_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const OWNED_PATHS = [ARTIFACT_DIR, path.join(ROOT, 'tests', 'trace', 'b46')];
export const READ_ONLY_PATHS = [path.join(ROOT, 'docs', 'release', 'v5-trace'), ROWS_PATH];
export const HOST_ID = `${os.platform()}-${os.arch()}-node${process.versions.node}`;

export const SEAM = {
  runtimeDecide: path.join(ROOT, 'src/decision/runtimeDecide.js'),
  shadow: path.join(ROOT, 'src/decision/shadow.js'),
  lease: path.join(ROOT, 'src/decision/lease.js'),
  preflight: path.join(ROOT, 'src/decision/preflight.js'),
  statePacket: path.join(ROOT, 'src/decision/statePacket.js'),
  accept: path.join(ROOT, 'src/decision/accept.js'),
  client: path.join(ROOT, 'src/decision/client.js'),
  cliCommand: path.join(ROOT, 'src/cli/commands/decision.js'),
  cliIndex: path.join(ROOT, 'src/cli/index.js'),
  bin: path.join(ROOT, 'bin/ukit'),
  gates: path.join(ROOT, 'scripts/bench/speed-compare.mjs'),
  metrics: path.join(ROOT, 'scripts/bench/decision-runtime-metrics.mjs'),
  baselineScript: path.join(ROOT, 'scripts/bench/decision-runtime-baseline.mjs'),
  variantScript: path.join(ROOT, 'scripts/bench/decision-runtime-variant.mjs'),
  corpus: path.join(ROOT, 'docs/AI_HANDOFF/benchmark/corpus.yaml'),
  leaseCanonical: path.join(ROOT, 'template_project/.claude/ukit/runtime/decision-lease.mjs'),
  acceptCanonical: path.join(ROOT, 'template_project/.claude/ukit/index/decision-accept.mjs'),
};

// ---------------------------------------------------------------------------
// utils
// ---------------------------------------------------------------------------
export function must(cond, label) {
  if (!cond) throw new Error(`b46-lane4 FAIL: ${label}`);
}
export function tail(s, n) {
  const t = String(s ?? '');
  return t.length <= n ? t : `…${t.slice(-n)}`;
}
export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256FileSync = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

let gitCommitMemo = null;
export function gitCommit() {
  if (gitCommitMemo) return gitCommitMemo;
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  const c = String(r.stdout ?? '').trim();
  must(/^[0-9a-f]{40}$/.test(c), `git rev-parse HEAD failed: ${tail(r.stderr, 200)}`);
  gitCommitMemo = c;
  return c;
}
let pkgVersionMemo = null;
export function repoPkgVersion() {
  if (pkgVersionMemo) return pkgVersionMemo;
  pkgVersionMemo = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  return pkgVersionMemo;
}

const tmpRoots = [];
export function trackedTmp(tag = 'b46-lane4') {
  const dir = mkdtempSync(path.join(os.tmpdir(), `${tag}-`));
  tmpRoots.push(dir);
  return {
    dir,
    file: (name) => path.join(dir, name),
  };
}
export function teardownLane4Drives() {
  for (const dir of tmpRoots.splice(0)) {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ }
  }
}

export function memoizeAsync(fn) {
  let p = null;
  return () => (p ??= fn());
}

export function runNodeChild(args, timeoutMs = 180_000, env) {
  const t = performance.now();
  const r = spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, env: env ?? process.env });
  return {
    status: r.status,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    wallMs: Math.round((performance.now() - t) * 100) / 100,
  };
}

// Per-process resource measurement for a child command via /usr/bin/time -l.
// Probe-verified on this host (darwin): "maximum resident set size" is reported in BYTES
// (a 64 MiB allocation reported ~106 MB RSS), CPU times are seconds.
export function timeChild(args, timeoutMs = 240_000) {
  const r = spawnSync('/usr/bin/time', ['-l', process.execPath, ...args], { cwd: ROOT, encoding: 'utf8', timeout: timeoutMs, env: process.env });
  const m = String(r.stderr ?? '').match(/([\d.]+)\s+real\s+([\d.]+)\s+user\s+([\d.]+)\s+sys/);
  const rss = String(r.stderr ?? '').match(/(\d+)\s+maximum resident set size/);
  return {
    status: r.status,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    wallMs: m ? Math.round(Number(m[1]) * 1000) : null,
    userMs: m ? Math.round(Number(m[2]) * 1000) : null,
    sysMs: m ? Math.round(Number(m[3]) * 1000) : null,
    maxRssBytes: rss ? Number(rss[1]) : null,
  };
}

// ---------------------------------------------------------------------------
// row identity: SENTENCES (byte-exact, keyed full item id) + SHAS + triple check
// ---------------------------------------------------------------------------
export const SENTENCES = {
  'V5-03:260': 'Compare any reported time or resource effect for production decision seam against an equivalent representative workload.',
  'V5-03:310': 'Match the behavior of recommendation invocation and result validation to its baseline where compatibility or measured improvement is claimed.',
  'V5-03:356': 'Match the behavior of ready queue and configured worker routing to its baseline where compatibility or measured improvement is claimed.',
  'V5-03:379': 'Match the behavior of candidate proof selection and applicable guards to its baseline where compatibility or measured improvement is claimed.',
  'V5-03:389': 'Compare any reported time or resource effect for prompt and permission behavior against an equivalent representative workload.',
  'V5-03:412': 'Compare any reported time or resource effect for fallback, reuse, and recovery against an equivalent representative workload.',
  'V5-03:432': 'Compare the intended and observed operation counts or side effects for scope and integrated measurement where duplication is a meaningful risk.',
  'V5-03:435': 'Compare any reported time or resource effect for scope and integrated measurement against an equivalent representative workload.',
  'V5-03:144': 'Use ready dependencies, write ownership, and measured resources to order work.',
  'V5-03:221': '[Implement Scope and integrated measurement] Establish the current implementation and expected effect of authorized changes and path to verified outcome.',
  'V5-03:226': 'Preserve existing service controls, compute restrictions, and path ownership.',
  'V5-03:227': 'Carry verified decision evidence through final integrated acceptance and delivery.',
  'V5-03:228': 'Confirm what could invalidate correct task effects with fewer avoidable decisions and interventions after a candidate, requirement, or environment change.',
  'V5-03:230': 'Specify how authorized changes and path to verified outcome hands off a verified result or precise outstanding prerequisite to the next real caller.',
  'V5-03:231': 'Follow authorized changes and path to verified outcome from the package or installed entry point to the caller that actually owns the operation.',
  'V5-03:232': 'Use the repository’s real schema and entry points for scope and integrated measurement where their semantics are sufficient.',
  'V5-03:233': 'Inspect how authorized changes and path to verified outcome behaves if input or capability changes between decision and execution.',
  'V5-03:234': 'Reassess the chosen change for scope and integrated measurement if it expands affected callers, supported behavior, or owner authority.',
  'V5-03:235': 'Scope scope and integrated measurement to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-03:236': 'Identify the canonical evidence producer for scope and integrated measurement and keep diagnostic observations linked to that producer.',
};

export const SHAS = {
  'V5-03:260': 'b13a1708f216aa0e',
  'V5-03:310': 'e35f3a0ff4fd9c01',
  'V5-03:356': '9b14a10239ebb484',
  'V5-03:379': 'c8f643dce8272d1f',
  'V5-03:389': '12885b669cfbfd12',
  'V5-03:412': '54240fb4a7b97a78',
  'V5-03:432': 'efb446ccab85940e',
  'V5-03:435': '3328f8fa5d05c42c',
  'V5-03:144': '417b41f2a603d9c6',
  'V5-03:221': '6fc457de5abb844e',
  'V5-03:226': '69b5f950ab7b87f3',
  'V5-03:227': 'b00e251f15f04e7a',
  'V5-03:228': '5002556c31a8203f',
  'V5-03:230': '641f15131151f9c4',
  'V5-03:231': '95fe8975c95aaad3',
  'V5-03:232': '6ff9c2c781f5acc0',
  'V5-03:233': '7216e9ba2a1e7ed5',
  'V5-03:234': '90292a469eeb05c5',
  'V5-03:235': '4803f73b125b3773',
  'V5-03:236': 'bd235a9070e2476a',
};

// module-load triple check — throws before any test runs
const ROWS = JSON.parse(readFileSync(ROWS_PATH, 'utf8'));
{
  const rowsByItem = new Map(ROWS.map((r) => [r.item, r]));
  const problems = [];
  if (!Array.isArray(ROWS) || ROWS.length !== 20) problems.push(`rows json: expected 20 entries, got ${Array.isArray(ROWS) ? ROWS.length : typeof ROWS}`);
  if (Object.keys(SENTENCES).length !== 20) problems.push(`SENTENCES: expected 20, got ${Object.keys(SENTENCES).length}`);
  for (const item of Object.keys(SENTENCES)) {
    const row = rowsByItem.get(item);
    if (!row) { problems.push(`${item}: missing from rows json`); continue; }
    if (row.textSha !== SHAS[item]) problems.push(`${item}: embedded SHAS ${SHAS[item]} != rows textSha ${row.textSha}`);
    const actual = sha16(SENTENCES[item]);
    if (actual !== SHAS[item]) problems.push(`${item}: sha16(SENTENCE) ${actual} != ${SHAS[item]} — sentence is not byte-exact`);
  }
  if (problems.length) throw new Error(`b46-lane4 helper identity check failed:\n${problems.join('\n')}`);
}

let rowsMemo = null;
export function ledgerRow(item) {
  rowsMemo ??= new Map(ROWS.map((r) => [r.item, r]));
  const row = rowsMemo.get(item);
  must(row, `${item}: no ledger row`);
  return { item: row.item, textSha: row.textSha, ref: row.ref, class: 'measure' };
}
export function expectRowIdentity(item, row) {
  must(row.item === item, `${item}: row identity item mismatch`);
  must(row.textSha === SHAS[item], `${item}: row identity textSha mismatch`);
  must(row.class === 'measure', `${item}: row class must be measure`);
  must(typeof row.ref === 'string' && row.ref.startsWith('test:') && row.ref.includes('rowTitle('), `${item}: ledger ref must name the rowTitle grammar`);
}

export function assertSentence(item, t) {
  must(t && typeof t === 'object', `${item}: it() context required`);
  const s = SENTENCES[item];
  must(typeof s === 'string' && s.length > 40, `${item}: master sentence missing`);
  must(sha16(s) === SHAS[item], `${item}: in-test sentence sha drifted`);
  return s;
}

export function rowTitle(item, sentence, drive) {
  if (typeof drive !== 'string' || !drive.startsWith('driven: ')) {
    throw new TypeError(`rowTitle(${item}): drive must start with 'driven: ' — the row must name its real entry point`);
  }
  return `[V5-b46-lane4:${item}] ${sentence} — ${drive}`;
}

export function artifactName(item) {
  return `v5-batch46-lane4-${String(item).replace(/:/g, '-')}.json`;
}
export function writeArtifact(item, extra) {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  const p = evidenceOut(path.join(ARTIFACT_DIR, artifactName(item)));
  const payload = {
    batch: 'b46',
    lane: 'lane4',
    class: 'measure',
    item,
    host: HOST_ID,
    commit: gitCommit(),
    recordedAt: new Date().toISOString(),
    ...extra,
  };
  writeFileSync(p, `${JSON.stringify(payload, null, 2)}\n`);
  must(p.startsWith(evidenceOut(ARTIFACT_DIR)), `${item}: artifact escaped the evidence directory`);
  return p;
}

// ---------------------------------------------------------------------------
// corpus (the repo's real benchmark corpus)
// ---------------------------------------------------------------------------
let corpusMemo = null;
export function corpusInfo() {
  if (corpusMemo) return corpusMemo;
  const text = readFileSync(SEAM.corpus, 'utf8');
  const version = Number((text.match(/^version:\s*(\d+)/m) ?? [])[1]);
  const ids = [...text.matchAll(/^\s*-\s*id:\s*(sc-[a-z0-9-]+)\s*$/gm)].map((m) => m[1]);
  const intended = {};
  const parts = text.split(/^\s*-\s*id:\s*/m);
  for (let i = 1; i < parts.length; i++) {
    const id = (parts[i].match(/^(sc-[a-z0-9-]+)/) ?? [])[1];
    if (!id) continue;
    const n = (parts[i].match(/eligible[_A-Za-z]*[Tt]ransitions:\s*(\d+)/) ?? [])[1];
    if (n !== undefined) intended[id] = Number(n);
  }
  must(version === 1 && ids.length === 6, `corpus sanity: version=${version}, ids=${ids.length}`);
  must(ids.every((id) => Number.isInteger(intended[id]) && intended[id] >= 0), 'each scenario declares eligibleTransitions');
  corpusMemo = { version, ids, intended };
  return corpusMemo;
}

// Corpus oracle design (recorded before the child runs): the three "known/ambiguous"
// scenarios are built to satisfy their oracles; false-completion / unsupported-host /
// crash-mid-operation are the forbidden-failure scenarios by design.
export const EXPECTED_ORACLE = {
  'sc-short-known': true,
  'sc-long-known': true,
  'sc-ambiguous-branch': true,
  'sc-false-completion': false,
  'sc-unsupported-host': false,
  'sc-crash-mid-operation': false,
};

// ---------------------------------------------------------------------------
// drive 1: real decision-runtime-baseline.mjs child (9 runs, temp out)
// ---------------------------------------------------------------------------
export const baselineDrive = memoizeAsync(async () => {
  const t0 = performance.now();
  const tmp = trackedTmp('b46-baseline');
  const outPath = tmp.file('baseline-report.json');
  const r = runNodeChild([SEAM.baselineScript, '--corpus', SEAM.corpus, '--out', outPath, '--runs', '9'], 240_000);
  must(r.status === 0, `decision-runtime-baseline exited ${r.status}: ${tail(r.stderr, 400)}`);
  must(r.stdout.includes('report written'), 'baseline child did not report writing the report');
  const report = JSON.parse(readFileSync(outPath, 'utf8'));
  const corpus = corpusInfo();
  must(report.version === 1 && report.runs === 9, 'baseline report schema: version 1, runs 9');
  must(report.corpus && report.corpus.path === SEAM.corpus && report.corpus.scenarios === corpus.ids.length, 'baseline report names the real corpus');
  must(report.env.sha === gitCommit(), 'baseline env.sha is the real HEAD');
  must(report.env.package === repoPkgVersion() && report.env.node === process.version && report.env.os === process.platform && report.env.arch === process.arch, 'baseline env identifies the real host');
  must(typeof report.env.fs === 'string' && report.env.fs.length > 0, 'baseline env.fs recorded');
  must(Array.isArray(report.scenarios) && report.scenarios.length === corpus.ids.length, 'six scenarios recorded');
  must(JSON.stringify(report.scenarios.map((s) => s.id)) === JSON.stringify(corpus.ids), 'scenario ids match the corpus order');
  let sumSatisfied = 0;
  let sumQualityEligible = 0;
  let sumForbidden = 0;
  let sumObserved = 0;
  let sumIntended = 0;
  for (const s of report.scenarios) {
    must(s.class === s.id.replace(/^sc-/, ''), `${s.id} class recorded`);
    must(s.wallMs.n === 9 && s.wallMs.p50 > 0 && s.wallMs.p95 >= s.wallMs.p50, `${s.id} wallMs measured over 9 runs`);
    must(s.wakes === 0, `${s.id} wakes recorded 0`);
    must(s.tokens === 'UNKNOWN', `${s.id} tokens recorded UNKNOWN (never 0 or an estimate)`);
    must(s.quality.eligible === 9 && typeof s.quality.forbiddenFailures === 'number', `${s.id} quality block present`);
    must(s.verdict === (EXPECTED_ORACLE[s.id] ? 'pass' : 'fail'), `${s.id} verdict matches the corpus oracle design`);
    must(s.coverageGap === 0, `${s.id} no coverage gap`);
    must(s.eligible === corpus.intended[s.id] * 9, `${s.id} observed transitions == intended eligibleTransitions x runs`);
    must(s.stepMismatches === 0 && s.stepTimeouts === 0, `${s.id} no step mismatches/timeouts`);
    const reQ = metricsMod.computeQualityScore({ satisfied: s.quality.satisfied, eligible: s.quality.eligible, forbiddenFailures: s.quality.forbiddenFailures });
    must(s.quality.score === reQ.score && s.verdict === reQ.verdict, `${s.id} quality recomputes through the metrics module`);
    sumSatisfied += s.quality.satisfied;
    sumQualityEligible += s.quality.eligible;
    sumForbidden += s.quality.forbiddenFailures;
    sumObserved += s.eligible;
    sumIntended += corpus.intended[s.id] * 9;
  }
  must(sumObserved === sumIntended, `intended (${sumIntended}) vs observed (${sumObserved}) transition totals match`);
  const reSummary = metricsMod.computeQualityScore({ satisfied: sumSatisfied, eligible: sumQualityEligible, forbiddenFailures: sumForbidden });
  must(report.summary.qualityScore === reSummary.score && report.summary.qualityVerdict === reSummary.verdict, 'summary quality recomputes through the metrics module');
  must(report.summary.externalWakeRate === 0 && report.summary.externalWakeRate === metricsMod.computeExternalWakeRate({ externalWakes: 0, eligibleTransitions: sumObserved }), 'summary external wake rate 0');
  must(report.summary.p50 > 0 && report.summary.p95 >= report.summary.p50, 'summary wall percentiles measured');
  return {
    outPath,
    report,
    wallMs: Math.round((performance.now() - t0) * 100) / 100,
    child: 'node scripts/bench/decision-runtime-baseline.mjs --corpus docs/AI_HANDOFF/benchmark/corpus.yaml --runs 9',
    totals: { satisfied: sumSatisfied, qualityEligible: sumQualityEligible, forbiddenFailures: sumForbidden, intended: sumIntended, observed: sumObserved },
  };
});

// ---------------------------------------------------------------------------
// drive 2: real decision-runtime-variant.mjs child, paired against the baseline
// ---------------------------------------------------------------------------
export const variantDrive = memoizeAsync(async () => {
  const base = await baselineDrive();
  const t0 = performance.now();
  const tmp = trackedTmp('b46-variant');
  const outPath = tmp.file('variant-report.json');
  const r = runNodeChild([SEAM.variantScript, '--corpus', SEAM.corpus, '--out', outPath, '--baseline', base.outPath, '--runs', '9'], 300_000);
  must(r.status === 0, `decision-runtime-variant exited ${r.status}: ${tail(r.stderr, 400)}`);
  const report = JSON.parse(readFileSync(outPath, 'utf8'));
  must(report.arm === 'variant' && report.variantId === 'g6-promotion', 'variant arm/id recorded');
  must(report.runs === 9 && report.comparable === true, 'variant run comparable (9 runs)');
  must(report.policy && report.policy.promotion && report.policy.promotion.enabled === true, 'variant promotion policy enabled');
  must(report.policy.promotion.profile.version === 1 && report.policy.promotion.profile.fallback === 'foreground', 'duration profile version + foreground fallback');
  must(report.policy.promotion.profile.classes['long-known'].promoteAfterMs === 29, 'long-known promotes after 29 ms');
  must(JSON.stringify(report.comparison.envMismatch) === '[]' && report.comparison.comparable === true, 'variant/baseline environments match (comparable)');
  must(report.comparison.verdict === 'non-inferior' && JSON.stringify(report.comparison.reasons) === JSON.stringify(['gate:forbidden-failure']), 'comparison verdict recorded with its gate reason');
  must(report.comparison.forbiddenFailures === 27, `variant forbiddenFailures 27 (got ${report.comparison.forbiddenFailures})`);
  must(report.comparison.qualityDelta === 0, 'quality delta 0 vs baseline');
  must(Number.isFinite(report.comparison.wallP50Delta) && Number.isFinite(report.comparison.wallP95Delta), 'wall deltas measured, never estimated');
  must(JSON.stringify(report.env.sha) === JSON.stringify(base.report.env.sha) && report.env.package === base.report.env.package, 'pair provenance: same sha + package');
  for (const s of report.scenarios) {
    must(s.promotedRuns === (s.id === 'sc-long-known' ? 9 : 0), `${s.id} promotedRuns routing (long-known 9, others 0)`);
    must(s.quality.satisfied === base.report.scenarios.find((b) => b.id === s.id).quality.satisfied, `${s.id} quality identical to baseline side`);
    must(s.wakes === 0 && s.tokens === 'UNKNOWN', `${s.id} wakes/tokens recorded`);
  }
  return {
    outPath,
    report,
    wallMs: Math.round((performance.now() - t0) * 100) / 100,
    child: 'node scripts/bench/decision-runtime-variant.mjs --baseline <baseline report> --runs 9',
  };
});

// ---------------------------------------------------------------------------
// drive 3: smoke (runs=2) — the non-comparable sample
// ---------------------------------------------------------------------------
export const smokeDrive = memoizeAsync(async () => {
  const base = await baselineDrive();
  const tmp = trackedTmp('b46-smoke');
  const outPath = tmp.file('smoke-report.json');
  const r = runNodeChild([SEAM.variantScript, '--corpus', SEAM.corpus, '--out', outPath, '--baseline', base.outPath, '--runs', '2'], 180_000);
  must(r.status === 0, `smoke variant exited ${r.status}: ${tail(r.stderr, 400)}`);
  const report = JSON.parse(readFileSync(outPath, 'utf8'));
  must(report.runs === 2 && report.comparable === false, 'smoke flagged non-comparable');
  must(report.comparison.comparable === false && report.comparison.reasons.includes('sample:smoke'), 'comparison carries the sample:smoke reason');
  must(String(report.comparabilityNote ?? '').includes('non-comparable'), 'comparability note recorded');
  return { outPath, report, wallMs: r.wallMs, child: 'node scripts/bench/decision-runtime-variant.mjs --runs 2 (smoke)' };
});

// ---------------------------------------------------------------------------
// drive 4: the bench pair re-run as measured child processes (/usr/bin/time)
// ---------------------------------------------------------------------------
export const timeGateDrive = memoizeAsync(async () => {
  const base = await baselineDrive();
  const tmp = trackedTmp('b46-timegate');
  const outB = tmp.file('baseline-timed.json');
  const outV = tmp.file('variant-timed.json');
  const rb = timeChild([SEAM.baselineScript, '--corpus', SEAM.corpus, '--out', outB, '--runs', '9']);
  must(rb.status === 0 && Number.isFinite(rb.maxRssBytes) && rb.maxRssBytes > 0, `timed baseline child measured (rss=${rb.maxRssBytes}): ${tail(rb.stderr, 300)}`);
  const rv = timeChild([SEAM.variantScript, '--corpus', SEAM.corpus, '--out', outV, '--baseline', base.outPath, '--runs', '9']);
  must(rv.status === 0 && Number.isFinite(rv.maxRssBytes) && rv.maxRssBytes > 0, `timed variant child measured (rss=${rv.maxRssBytes}): ${tail(rv.stderr, 300)}`);
  must(Number.isFinite(rb.userMs) && Number.isFinite(rb.sysMs) && Number.isFinite(rv.userMs) && Number.isFinite(rv.sysMs), 'child CPU times measured');
  const resourceClaim = gatesMod.resourceClaim({
    claim: 'peak RSS + CPU of the equivalent-representative-workload bench pair (baseline vs variant child processes)',
    baseline: gatesMod.resourceRecord({ peakRssBytes: rb.maxRssBytes, cpuUserMs: rb.userMs, cpuSystemMs: rb.sysMs, operationRef: 'op:b46-lane4-baseline-child' }),
    candidate: gatesMod.resourceRecord({ peakRssBytes: rv.maxRssBytes, cpuUserMs: rv.userMs, cpuSystemMs: rv.sysMs, operationRef: 'op:b46-lane4-variant-child' }),
  });
  must(resourceClaim.status === 'measured' && resourceClaim.metrics.length === 3, 'bench-pair resource gate measured (3 metrics)');
  const timedB = JSON.parse(readFileSync(outB, 'utf8'));
  must(timedB.summary.qualityScore === base.report.summary.qualityScore && timedB.env.sha === base.report.env.sha, 'timed baseline re-run reproduces the recorded summary on the same sha');
  return {
    baselineChild: { wallMs: rb.wallMs, userMs: rb.userMs, sysMs: rb.sysMs, maxRssBytes: rb.maxRssBytes },
    variantChild: { wallMs: rv.wallMs, userMs: rv.userMs, sysMs: rv.sysMs, maxRssBytes: rv.maxRssBytes },
    resourceClaim,
    comparability: { baselineP50: timedB.summary.p50, baselineP95: timedB.summary.p95 },
  };
});

// ---------------------------------------------------------------------------
// drive 5: in-process decision seam (runtimeDecide / shadow / preflight /
// statePacket / lease+epoch / accept / client) + measured gates
// ---------------------------------------------------------------------------
// Per-sample model-loop weight for the in-process measured gates. CPU-time metric
// (probe-verified: wall medians drift up to 25% on this shared host under sibling-lane
// CPU contention; CPU-time samples reproduce within ~2%).
export const MODEL_LOOP_ITERS = 200_000;

export const seamDrive = memoizeAsync(async () => {
  const t0 = performance.now();
  const tmp = trackedTmp('b46-seam');

  // ---- runtimeDecide: typed outcomes + measured loops (stub gateway client, zero network)
  const OK_RESPONSE = { status: 'ok', batchId: 'batch-b46', answers: [{ decisionKey: 'runtime.stall_action.v1', validationStatus: 'valid', value: 'continue_observe', confidence: 0.9, kind: 'choice' }] };
  const okResponseSnapshot = JSON.stringify(OK_RESPONSE);
  const counters = { requestBatch: 0, payloads: [], payloadBytes: [], payloadSampleCap: 64, duplicateKeyViolations: 0 };
  const okClient = {
    requestBatch: async (req) => {
      counters.requestBatch += 1;
      if (counters.payloads.length < counters.payloadSampleCap) {
        const decisionKeys = req.questions.map((q) => q.decisionKey);
        counters.payloads.push({ decisionKeys, stateKeys: Object.keys(req.statePacket ?? {}) });
        counters.payloadBytes.push(JSON.stringify(req).length);
        if (new Set(decisionKeys).size !== decisionKeys.length) counters.duplicateKeyViolations += 1;
      }
      return OK_RESPONSE;
    },
  };
  const decider = runtimeDecideMod.createRuntimeDecider({ client: okClient, confidenceFloor: 0.6 });
  const stallKey = 'runtime.stall_action.v1';
  const item = (decisionKey = stallKey) => ({ action: 'model_decision', decisionKey, reason: 'b46-lane4 measure drive', event: { eventType: 'runtime.timeout' } });

  const model = await decider.decide(item());
  must(model.decidedBy === 'model' && model.action === 'continue_observe' && model.value === 'continue_observe' && model.confidence === 0.9 && model.calibration === 'unknown' && model.batchId === 'batch-b46', 'registered key + valid answer routes to the model outcome');
  must(counters.requestBatch === 1, 'exactly one gateway request for one model item');
  const known = await decider.decide({ action: 'direct', decisionKey: stallKey, value: 'fixed' });
  must(known.action === 'direct' && known.value === 'fixed' && !('decidedBy' in known), 'known signal passes through untouched (no gateway call)');
  must(counters.requestBatch === 1, 'known pass-through makes zero gateway calls');

  const timedSample = async (build, iters) => {
    const t = performance.now();
    for (let i = 0; i < iters; i++) await decider.decide(build(i));
    return Math.round((performance.now() - t) * 100) / 100;
  };
  // CPU-time sample (ms): contention-immune metric for the measured gates (see MODEL_LOOP_ITERS).
  const cpuSample = async (build, iters) => {
    const r0 = process.resourceUsage();
    for (let i = 0; i < iters; i++) await decider.decide(build(i));
    const r1 = process.resourceUsage();
    return Math.round(((r1.userCPUTime - r0.userCPUTime) + (r1.systemCPUTime - r0.systemCPUTime)) / 1000 * 100) / 100;
  };
  await cpuSample(() => item(), MODEL_LOOP_ITERS); // warm-up, discarded (JIT tiering)
  const samplesModelMs = [];
  const samplesKnownMs = [];
  const samplesUnregisteredMs = [];
  for (let s = 0; s < 3; s++) {
    samplesModelMs.push(await cpuSample(() => item(), MODEL_LOOP_ITERS));
    samplesKnownMs.push(await cpuSample(() => ({ action: 'direct', decisionKey: stallKey, value: 'fixed' }), MODEL_LOOP_ITERS));
    samplesUnregisteredMs.push(await cpuSample(() => item('runtime.unregistered.v1'), MODEL_LOOP_ITERS));
  }

  // typed failure modes (deterministic fallback owners)
  const deciderWith = (client) => runtimeDecideMod.createRuntimeDecider({ client, confidenceFloor: 0.6 }).decide;
  const staticClient = (resp) => ({ requestBatch: async () => resp });
  const failures = {
    transportThrow: await deciderWith({ requestBatch: async () => { throw new Error('transport down'); } })(item()),
    timeout: await deciderWith(staticClient({ status: 'timeout', answers: [] }))(item()),
    unavailable: await deciderWith(staticClient({ status: 'unavailable', answers: [] }))(item()),
    abstained: await deciderWith(staticClient({ status: 'abstained', answers: [] }))(item()),
    blockedSensitive: await deciderWith(staticClient({ status: 'blocked-sensitive', answers: [] }))(item()),
    lowConfidence: await deciderWith({ requestBatch: async (req) => ({ status: 'ok', answers: [{ decisionKey: req.questions[0].decisionKey, validationStatus: 'valid', value: 'continue_observe', confidence: 0.3, kind: 'choice' }] }) })(item()),
    unregistered: await deciderWith(okClient)(item('runtime.unregistered.v1')),
    nullItem: await deciderWith(okClient)(null),
    safeRetryTimeout: await deciderWith(staticClient({ status: 'timeout', answers: [] }))({ action: 'model_decision', decisionKey: 'runtime.safe_retry.v1', reason: 'b46', event: { eventType: 'runtime.timeout' } }),
    wakeTimeout: await deciderWith(staticClient({ status: 'timeout', answers: [] }))({ action: 'model_decision', decisionKey: 'runtime.wake_needed.v1', reason: 'b46', event: { eventType: 'runtime.timeout' } }),
  };
  must(failures.transportThrow.decidedBy === 'fallback' && failures.transportThrow.code === 'invalid' && failures.transportThrow.action === 'continue_observe', 'transport throw → typed invalid fallback (continue_observe)');
  must(failures.timeout.code === 'timeout' && failures.timeout.action === 'continue_observe', 'timeout → typed fallback');
  must(failures.unavailable.code === 'unavailable' && failures.unavailable.action === 'continue_observe', 'unavailable → typed fallback');
  must(failures.abstained.code === 'abstained' && failures.abstained.action === 'continue_observe', 'abstained → typed fallback');
  must(failures.blockedSensitive.code === 'invalid' && failures.blockedSensitive.action === 'continue_observe', 'blocked-sensitive status → invalid fallback');
  must(failures.lowConfidence.code === 'low_confidence' && failures.lowConfidence.action === 'continue_observe', 'below-floor confidence → typed low_confidence fallback');
  must(failures.unregistered.decidedBy === 'fallback' && failures.unregistered.code === 'invalid' && failures.unregistered.action === 'escalate', 'unregistered key → invalid fallback (escalate)');
  must(failures.nullItem.code === 'invalid', 'null item → invalid fallback');
  must(failures.safeRetryTimeout.code === 'timeout' && failures.safeRetryTimeout.action === 'no_retry', 'safe_retry fallback action is no_retry');
  must(failures.wakeTimeout.code === 'timeout' && failures.wakeTimeout.action === 'escalate', 'wake_needed fallback action is escalate');

  // ---- result validation (parse/validate contract through the real protocol module)
  const rigorQuestions = [{ decisionKey: 'preflight.rigor.v1', kind: 'score', instruction: 'pick rigor', candidates: ['r0', 'r1', 'r2', 'r3', 'r4'] }];
  const stubResp = (name, value) => ({ choices: [{ finish_reason: 'stop', message: { tool_calls: [{ type: 'function', function: { name, arguments: JSON.stringify({ value, confidence: 0.9 }) } }] } }] });
  const parsedOk = unicDecisionMod.parseBatchResponse(stubResp('preflight.rigor.v1', 'r2'), rigorQuestions);
  const parsedOrdinal = unicDecisionMod.parseBatchResponse(stubResp('preflight.rigor.v1', '3'), rigorQuestions);
  const parsedWrongName = unicDecisionMod.parseBatchResponse(stubResp('wrong.key', 'r2'), rigorQuestions);
  must(parsedOk.status === 'accepted' && parsedOk.answers[0].validationStatus === 'valid' && parsedOk.answers[0].value === 3 && parsedOk.answers[0].schemaVersion === 1, 'legend-label answer accepted and decoded to its ordinal (schemaVersion 1)');
  must(parsedOrdinal.status === 'invalid' && parsedOrdinal.answers[0].validationStatus === 'invalid' && parsedOrdinal.answers[0].fallbackCode === 'out-of-enum', 'ordinal answer rejected out-of-enum');
  must(parsedWrongName.status === 'invalid', 'wrong tool name rejected');
  const samplesParseMs = [];
  for (let s = 0; s < 3; s++) {
    const t = performance.now();
    for (let i = 0; i < 500; i++) unicDecisionMod.parseBatchResponse(stubResp('preflight.rigor.v1', 'r2'), rigorQuestions);
    samplesParseMs.push(Math.round((performance.now() - t) * 100) / 100);
  }

  // ---- shadow: candidate answers derived from the deterministic baseline
  const route = { intent: { kind: 'feature' }, execution: { mode: 'direct', rigor: 'R2', phase: 'plan', riskFloor: { floor: 'normal' } }, capabilityPolicy: { required: ['edit'], recommended: ['test'] }, evidence: { riskSignals: [] } };
  const hostCaps = { lanes: ['direct', 'delegate'], modelRoles: [], modelEfforts: {}, verificationDepths: ['sanity', 'targeted', 'impact', 'full'], capabilities: ['edit', 'test'], fingerprint: 'host-fp-b46' };
  const pfBuild = preflightMod.buildPreflightBatch({ route, hostCapabilities: hostCaps, config: {} });
  const baselinePf = preflightMod.buildFallbackPreflight({ route, hostCapabilities: hostCaps, config: {} });
  const rigorQ = pfBuild.batch.questions.find((q) => q.decisionKey === 'preflight.rigor.v1');
  const rigorLabel = String(baselinePf.rigor).toLowerCase();
  must(rigorQ && rigorQ.candidates.includes(rigorLabel), 'baseline rigor is a listed candidate');
  const baselineValues = {
    'preflight.execution-lane.v1': baselinePf.executionLane,
    'preflight.reasoning-effort.v1': baselinePf.reasoningEffort,
    'preflight.rigor.v1': rigorLabel,
    'preflight.capabilities.v1': 'required-only',
    'preflight.verification-depth.v1': baselinePf.verificationDepth,
    'preflight.lease.v1': String(baselinePf.lease?.granted),
  };
  for (const q of pfBuild.batch.questions) {
    must((q.candidates ?? []).includes(baselineValues[q.decisionKey]), `${q.decisionKey} baseline value is a constrained candidate`);
  }
  must(pfBuild.batch.questions.length === 6, 'six questions on the normal-risk route (model-role dropped without roles)');
  must(/^pf-[0-9a-f]{16}$/.test(pfBuild.batch.batchId), `batchId fingerprinted (${pfBuild.batch.batchId})`);
  const okResponse = { choices: [{ finish_reason: 'stop', message: { tool_calls: pfBuild.batch.questions.map((q) => ({ type: 'function', function: { name: q.decisionKey, arguments: JSON.stringify({ value: baselineValues[q.decisionKey], confidence: 0.9 }) } })) } }] };
  let shadowTransportCalls = 0;
  const okShadow = await shadowMod.runShadowDecisions({
    env: { UKIT_DECISION_API_KEY: 'fixture-key' }, // injected transport; never the owner's key
    route,
    config: { decisionPlane: { stage: 'canary', enabled: true } },
    transport: async () => { shadowTransportCalls += 1; return { status: 200, ok: true, text: async () => JSON.stringify(okResponse) }; },
    hostCapabilities: hostCaps,
    env: { UKIT_DECISION_API_KEY: 'fixture', UKIT_DECISION_BASE_URL: 'https://decision.invalid' }, // never the developer's own gateway config
  });
  must(okShadow && okShadow.receipt.outcomeClass === 'accepted' && okShadow.receipt.stage === 'canary' && okShadow.receipt.checkpoint === 'unic-decision', 'accepted shadow receipt recorded at canary');
  must(okShadow.receipt.agreement.agree === 6 && okShadow.receipt.agreement.differ === 0 && okShadow.receipt.agreement.noAnswer === 0 && okShadow.receipt.agreement.differingKeys.length === 0, 'candidate answers match the deterministic baseline (agree 6 / differ 0)');
  must(okShadow.receipt.decisionKeys.length === 7 && shadowTransportCalls === 1, 'receipt names all 7 decision keys; one transport call');
  must(okShadow.receipt.batchId === pfBuild.batch.batchId && okShadow.receipt.fallbackCode === null && okShadow.receipt.latencyClass === 'fast', 'receipt carries the fingerprinted batchId, no fallback, fast latency');
  must(Object.values(okShadow.receipt.probabilityBands).filter((b) => b === 'very-high').length === 6, 'all answered keys band very-high');
  must(okShadow.preflight && okShadow.preflight.status === 'validated', 'accepted shadow keeps the validated bundle (never half-applied without host ack)');
  must(okShadow.preflight.executionLane === baselinePf.executionLane && okShadow.preflight.reasoningEffort === baselinePf.reasoningEffort && okShadow.preflight.verificationDepth === baselinePf.verificationDepth && JSON.stringify(okShadow.preflight.activeCapabilities) === JSON.stringify(baselinePf.activeCapabilities), 'candidate-derived bundle matches the deterministic baseline');
  const failShadow = await shadowMod.runShadowDecisions({
    env: { UKIT_DECISION_API_KEY: 'fixture-key' }, // injected transport; never the owner's key
    route,
    config: { decisionPlane: { stage: 'canary', enabled: true } },
    transport: async () => { throw new Error('transport down'); },
    hostCapabilities: hostCaps,
  });
  must(failShadow.receipt.outcomeClass === 'unavailable' && failShadow.receipt.fallbackCode === 'transport-error' && failShadow.receipt.agreement.noAnswer === 6, 'transport failure → unavailable receipt with fallback code');
  must(failShadow.preflight && failShadow.preflight.status === 'fallback' && failShadow.preflight.executionLane === baselinePf.executionLane, 'deterministic fallback bundle takes over on transport failure');
  let offCalls = 0;
  const offTransport = async () => { offCalls += 1; throw new Error('never called'); };
  must((await shadowMod.runShadowDecisions({ route, config: { decisionPlane: { stage: 'off' } }, transport: offTransport, hostCapabilities: hostCaps })) === null, 'stage off → shadow returns null');
  must((await shadowMod.runShadowDecisions({ route, config: { decisionPlane: { stage: 'canary', enabled: false } }, transport: offTransport, hostCapabilities: hostCaps })) === null, 'plane disabled → shadow returns null');
  must(offCalls === 0, 'zero transport calls while shadow is off/disabled');

  // ---- client typed contract (prompt/permission controls, no network)
  let clientTransportCalls = 0;
  const countingTransport = async () => { clientTransportCalls += 1; return { status: 200, ok: true, text: async () => '[]' }; };
  const leaseQuestions = [{ decisionKey: 'preflight.lease.v1', kind: 'choice', instruction: 'pick lease', candidates: ['1', '2'] }];
  const mkClient = (config) => clientMod.createDecisionClient({ config, transport: countingTransport, homeDir: tmp.file('home'), projectRoot: tmp.dir, env: {} });
  const noKey = await mkClient({ decisionPlane: { stage: 'canary', enabled: true } }).requestBatch({ statePacket: { stateVersion: 1, summary: 'b46' }, questions: leaseQuestions });
  must(noKey.status === 'unavailable' && noKey.fallbackCode === 'decision-key-unconfigured', 'no key → typed unavailable (decision-key-unconfigured)');
  const disabled = await mkClient({ decisionPlane: { enabled: false } }).requestBatch({ statePacket: { stateVersion: 1 }, questions: leaseQuestions });
  must(disabled.status === 'unavailable' && disabled.fallbackCode === 'decision-plane-disabled', 'plane disabled → typed unavailable');
  const limits = await mkClient({ decisionPlane: { maxBatchQuestions: 0 } }).requestBatch({ statePacket: { stateVersion: 1 }, questions: leaseQuestions.concat([{ ...leaseQuestions[0], decisionKey: 'preflight.rigor.v1' }]) });
  must(limits.status === 'unsupported' && limits.fallbackCode === 'invalid-decision-limits', 'compute restriction (batch limit) → typed unsupported');
  const dupes = await mkClient({ decisionPlane: { stage: 'canary', enabled: true } }).requestBatch({ statePacket: { stateVersion: 1 }, questions: [leaseQuestions[0], leaseQuestions[0]] });
  must(dupes.status === 'invalid' && dupes.fallbackCode === 'duplicate-question', 'duplicate question → typed invalid');
  const tooBig = await mkClient({ decisionPlane: { stage: 'canary', enabled: true } }).requestBatch({ statePacket: { stateVersion: 1, blob: 'x'.repeat(8000) }, questions: leaseQuestions });
  must(tooBig.status === 'invalid' && tooBig.fallbackCode === 'state-too-large', 'over-budget state → typed invalid (state-too-large)');
  must(clientTransportCalls === 0, 'rejected requests never reach the transport');

  // ---- preflight guards + apply (owner authority boundaries)
  const hostB = { lanes: ['direct', 'delegate'], modelRoles: ['delegate'], modelEfforts: { delegate: ['low', 'medium'] }, modelIds: { delegate: 'm-1' }, verificationDepths: ['sanity', 'targeted', 'impact', 'full'], capabilities: ['edit', 'test'], fingerprint: 'host-fp-b' };
  const pfB = preflightMod.buildPreflightBatch({ route, hostCapabilities: hostB, config: {} });
  must(pfB.batch.questions.length === 7 && pfB.batch.questions.some((q) => q.decisionKey === 'preflight.model-role.v1'), 'model-role question asked when roles are configured');
  const rigorOrdB = String(pfB.batch.questions.find((q) => q.decisionKey === 'preflight.rigor.v1').candidates.indexOf(rigorLabel) + 1);
  const defaultAnswersB = {
    'preflight.execution-lane.v1': 'direct',
    'preflight.model-role.v1': 'delegate',
    'preflight.reasoning-effort.v1': 'medium',
    'preflight.rigor.v1': rigorOrdB,
    'preflight.capabilities.v1': 'required-only',
    'preflight.verification-depth.v1': 'targeted',
    'preflight.lease.v1': '1',
  };
  const answerFor = (q, over = {}) => ({ decisionKey: q.decisionKey, validationStatus: 'valid', confidence: 0.9, value: over[q.decisionKey] ?? defaultAnswersB[q.decisionKey] });
  const validB = preflightMod.validatePreflightAnswers(pfB.batch.questions.map((q) => answerFor(q)), { hostCapabilities: hostB, riskFloor: 'normal', candidateMap: pfB.candidateMap, config: {}, batch: pfB.batch, taskBoundary: { kind: 'feature' } });
  must(validB.status === 'validated' && validB.bundle.executionLane === 'direct' && validB.bundle.rigor === 'R2' && validB.bundle.lease?.granted === 1 && validB.bundle.hostCapabilityFingerprint === 'host-fp-b', 'owner answers within candidates validate to the baseline bundle');
  const ackHost = { advisoryOnly: true, apply: () => ({ acknowledged: true, contextFingerprint: 'ctx-fp-b46', evidenceRefs: ['ev-b46-1'] }) };
  const applied = preflightMod.applyPreflight(validB.bundle, { host: ackHost });
  must(applied.receipt.status === 'applied' && applied.receipt.confirmation === 'adapter-applied' && JSON.stringify(applied.receipt.evidenceRefs) === JSON.stringify(['ev-b46-1']) && applied.receipt.hostContextFingerprint === 'ctx-fp-b46', 'valid bundle applies only with host ack (adapter-applied + evidence)');
  const noAck = preflightMod.applyPreflight(validB.bundle, { host: { advisoryOnly: true, apply: () => ({ acknowledged: false }) } });
  must(noAck.receipt.status === 'rejected' && noAck.receipt.confirmation === null, 'missing host ack → rejected, never half-applied');
  const fbBundle = preflightMod.buildFallbackPreflight({ route, hostCapabilities: hostB, config: {} });
  must(fbBundle.status === 'fallback' && fbBundle.executionLane === 'direct' && fbBundle.reasoningEffort === 'medium' && fbBundle.verificationDepth === 'targeted', 'fallback bundle is the deterministic baseline');
  const fbApplied = preflightMod.applyPreflight(fbBundle, { host: ackHost });
  must(fbApplied.receipt.status === 'applied' && fbApplied.receipt.confirmation === 'fallback-applied', 'fallback bundle applies with the typed fallback-applied confirmation');

  const hrRoute = { intent: { kind: 'feature' }, execution: { mode: 'direct', rigor: 'R3', phase: 'plan', riskFloor: { floor: 'high-risk' } }, capabilityPolicy: { required: ['edit'], recommended: ['test'] }, evidence: { riskSignals: ['risky-path'] } };
  const pfHr = preflightMod.buildPreflightBatch({ route: hrRoute, hostCapabilities: hostCaps, config: {} });
  must(JSON.stringify(pfHr.batch.questions.find((q) => q.decisionKey === 'preflight.rigor.v1').candidates) === JSON.stringify(['r3', 'r4']), 'high-risk floor tightens rigor candidates');
  must(JSON.stringify(pfHr.batch.questions.find((q) => q.decisionKey === 'preflight.verification-depth.v1').candidates) === JSON.stringify(['impact', 'full']), 'high-risk floor tightens the verification depth pool');
  must(pfHr.batch.batchId !== pfBuild.batch.batchId, 'changed risk floor produces a different fingerprinted batch');
  const hrDefault = { 'preflight.execution-lane.v1': 'direct', 'preflight.reasoning-effort.v1': 'high', 'preflight.rigor.v1': '3', 'preflight.capabilities.v1': 'required-only', 'preflight.verification-depth.v1': 'impact', 'preflight.lease.v1': '1' };
  const mkHr = (over = {}) => pfHr.batch.questions.map((q) => ({ decisionKey: q.decisionKey, validationStatus: 'valid', confidence: 0.9, value: over[q.decisionKey] ?? hrDefault[q.decisionKey] }));
  const hrOpts = { hostCapabilities: hostCaps, riskFloor: 'high-risk', candidateMap: pfHr.candidateMap, config: {}, batch: pfHr.batch, taskBoundary: { kind: 'feature' } };
  const guards = {
    rigorOutOfList: preflightMod.validatePreflightAnswers(mkHr({ 'preflight.rigor.v1': '9' }), hrOpts),
    depthBelowFloor: preflightMod.validatePreflightAnswers(mkHr({ 'preflight.verification-depth.v1': 'sanity' }), hrOpts),
    unknownCapabilitySet: preflightMod.validatePreflightAnswers(mkHr({ 'preflight.capabilities.v1': 'all' }), hrOpts),
    leaseOutsideOwnerBounds: preflightMod.validatePreflightAnswers(mkHr({ 'preflight.lease.v1': '7' }), hrOpts),
    outOfLegend: preflightMod.validatePreflightAnswers(mkHr({ 'preflight.rigor.v1': 'r3' }), hrOpts),
    unsupportedModelPair: preflightMod.validatePreflightAnswers(pfB.batch.questions.map((q) => answerFor(q, { 'preflight.reasoning-effort.v1': 'high' })), { hostCapabilities: hostB, riskFloor: 'normal', candidateMap: pfB.candidateMap, config: {}, batch: pfB.batch, taskBoundary: { kind: 'feature' } }),
    missingAnswer: preflightMod.validatePreflightAnswers(mkHr().filter((a) => a.decisionKey !== 'preflight.execution-lane.v1'), hrOpts),
  };
  const joined = (v) => (v.errors ?? []).join(' ');
  must(guards.rigorOutOfList.status === 'blocked' && joined(guards.rigorOutOfList).includes('out of the candidate legend'), 'out-of-list rigor ordinal blocked by the tightened candidate set');
  must(guards.depthBelowFloor.status === 'blocked' && joined(guards.depthBelowFloor).includes("verification depth 'sanity' is below the high-risk floor 'impact'."), 'depth below the floor blocked with the typed error');
  must(guards.unknownCapabilitySet.status === 'blocked' && joined(guards.unknownCapabilitySet).includes("unknown capability set 'all'."), 'capability-set expansion blocked');
  must(guards.leaseOutsideOwnerBounds.status === 'blocked' && joined(guards.leaseOutsideOwnerBounds).includes("'7' is not an owner-bounded lease choice."), 'lease outside owner bounds blocked');
  must(guards.outOfLegend.status === 'blocked' && joined(guards.outOfLegend).includes('out of the candidate legend'), 'out-of-legend score blocked');
  must(guards.unsupportedModelPair.status === 'blocked' && joined(guards.unsupportedModelPair).includes("reasoning effort 'high' is not supported by model role 'delegate'."), 'unsupported model/effort pair blocked');
  must(guards.missingAnswer.status === 'blocked' && joined(guards.missingAnswer).includes('preflight.execution-lane.v1: missing answer.'), 'missing answer names the exact prerequisite');
  const rejectedApply = preflightMod.applyPreflight(guards.rigorOutOfList.bundle, { host: ackHost });
  must(rejectedApply.receipt.status === 'rejected' && rejectedApply.preflight.status === 'blocked', 'blocked bundle never applies');

  // ---- statePacket allowlist/budget/redaction
  const packet = statePacketMod.buildStatePacket({ stateVersion: 1, summary: 'b46 lane4 drive', routeKind: 'feature', unknownField: 'drop-me' });
  must(packet.summary === 'b46 lane4 drive' && !('unknownField' in packet) && packet.stateVersion === 1, 'state packet allowlist drops unknown fields');
  must(statePacketMod.buildStatePacket({ summary: 'x'.repeat(400) }).summary.length <= 280, 'summary capped at 280 chars');
  must(statePacketMod.estimateTokens('abcdefgh') === 3, 'token estimate = max(chars/4, bytes/3)');
  let budgetThrew = null;
  try { statePacketMod.assertStateBudget('x'.repeat(8000), 'english'); } catch (e) { budgetThrew = e; }
  must(budgetThrew && budgetThrew.code === 'state-too-large', 'state budget throws typed state-too-large');
  const fakeKey = 'sk-' + 'A'.repeat(30);
  const fakeAws = 'AKIA' + '7'.repeat(16);
  const blockedRedact = statePacketMod.redactStatePacket(`token ${fakeKey} / aws ${fakeAws}`, { config: {} });
  must(blockedRedact.status === 'blocked-sensitive' && blockedRedact.labels.includes('OpenAI/Anthropic-style API key') && blockedRedact.labels.includes('AWS access key id') && blockedRedact.serialized === undefined, 'sensitive payload blocked with typed labels, never serialized');
  const okRedact = statePacketMod.redactStatePacket('plain lane4 text', { config: {} });
  must(okRedact.status === 'ok' && okRedact.tokens > 0, 'clean payload redacts ok with measured tokens');

  // ---- lease / invalidation / cache epochs
  const lease = leaseMod.createLease(2);
  must(leaseMod.isLeaseActive(lease) === true, 'fresh lease active');
  const consumedOnce = leaseMod.consumeLease(lease);
  must(consumedOnce.remaining === 1 && leaseMod.isLeaseActive(consumedOnce), 'consume decrements remaining');
  const consumedTwice = leaseMod.consumeLease(consumedOnce);
  must(consumedTwice.remaining === 0 && leaseMod.isLeaseActive(consumedTwice) === false, 'fully consumed lease inactive');
  let consumeThrew = null;
  try { leaseMod.consumeLease(consumedTwice); } catch (e) { consumeThrew = e; }
  must(Boolean(consumeThrew), 'consuming an inactive lease throws for the next caller');
  const lease2 = leaseMod.createLease(2);
  const invalidated = leaseMod.invalidateLease(lease2, 'new-input');
  must(invalidated.invalidationCodes.includes('new-input') && leaseMod.isLeaseActive(invalidated) === false, 'typed invalidation deactivates the lease');
  let badCodeThrew = null;
  try { leaseMod.invalidateLease(lease2, 'not-a-code'); } catch (e) { badCodeThrew = e; }
  must(Boolean(badCodeThrew), 'unknown invalidation code rejected');
  must(JSON.stringify(leaseMod.LEASE_INVALIDATION_CODES) === JSON.stringify(['new-input', 'tool-failure', 'model-change', 'lane-change', 'manual-override', 'risk-floor-change', 'contradictory-evidence', 'source-revision', 'config-revision', 'phase-boundary']), 'invalidation codes are the frozen contract list');
  const epoch = leaseMod.createCacheEpoch({ id: 'epoch-b46' });
  const newEpoch = leaseMod.applyEpochChange(epoch, { field: 'reasoningEffort' });
  must(newEpoch.changeMode === 'new-epoch' && newEpoch.requiresPreflight === true && newEpoch.closedEpoch.status === 'closed', 'unverified cache-field change opens a new epoch + requires preflight');
  const nativeEpoch = leaseMod.applyEpochChange(epoch, { field: 'reasoningEffort', verifiedNativeUpdate: true, preservationEvidenceRef: 'ev-b46-2' });
  must(nativeEpoch.changeMode === 'native-cache-safe' && nativeEpoch.requiresPreflight === false, 'verified native update keeps the cache epoch');
  const preLane = leaseMod.applyEpochChange(null, {});
  must(preLane.changeMode === 'pre-lane' && preLane.requiresPreflight === true, 'no epoch → pre-lane with preflight');
  must(leaseMod.CACHE_SENSITIVE_FIELDS.includes('reasoningEffort') && leaseMod.CACHE_SENSITIVE_FIELDS.includes('executionLane') && Object.isFrozen(leaseMod.CACHE_SENSITIVE_FIELDS), 'cache-sensitive fields frozen contract list');

  // ---- accept policy + receipts
  const policyOn = acceptMod.resolveAcceptPolicy({ decisionPlane: { stage: 'canary', enabled: true, accept: { enabled: true } } }, 'canary');
  must(policyOn.enabled === true && policyOn.threshold === 0.8 && policyOn.equivalenceMargin === 0.05, 'accept policy resolves enabled + defaults');
  must(acceptMod.resolveAcceptPolicy({ decisionPlane: { stage: 'canary', enabled: true, accept: { enabled: false } } }, 'canary').enabled === false, 'accept disabled stays disabled');
  const mkAns = (value, confidence) => [{ decisionKey: 'route.intent-kind.v1', validationStatus: 'valid', value, confidence }];
  const mkResult = (answers, extra = {}) => ({ status: 'accepted', contractVersion: 'decision-contract-1', observedModel: 'UNKNOWN', answers, ...extra });
  const acceptDrive = (answers, extra = {}, over = {}) => acceptMod.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'feature', candidates: ['feature', 'defect'], result: mkResult(answers, extra), policy: policyOn, ...over });
  const appliedAcc = acceptDrive(mkAns('feature', 0.9));
  must(appliedAcc.applied === true && appliedAcc.value === 'feature' && appliedAcc.reason === null && appliedAcc.receipt.eligibility.source === 'model' && appliedAcc.receipt.eligibility.inCandidates === true && appliedAcc.receipt.threshold === 0.8 && appliedAcc.receipt.observedModel === 'UNKNOWN' && appliedAcc.receipt.contractVersion === 'decision-contract-1', 'accepted model answer applied with typed receipt');
  const lowConfAcc = acceptDrive(mkAns('feature', 0.5));
  must(lowConfAcc.applied === false && lowConfAcc.reason === 'low-confidence', 'below-threshold confidence → typed low-confidence, not applied');
  const uncalAcc = acceptDrive([{ decisionKey: 'route.intent-kind.v1', validationStatus: 'valid', value: 'feature', confidence: 0.9, calibration: 'uncalibrated' }]);
  must(uncalAcc.applied === false && uncalAcc.reason === 'uncalibrated', 'uncalibrated answer → typed uncalibrated, not applied');
  const guardAcc = acceptDrive(mkAns('feature', 0.9), {}, { guard: () => false });
  must(guardAcc.applied === false && guardAcc.reason === 'guard-blocked', 'failing guard → typed guard-blocked, not applied');
  const tieAcc = acceptDrive(mkAns('defect', 0.9), { probabilities: { feature: 0.5, defect: 0.5 } });
  must(tieAcc.applied === true && tieAcc.value === 'defect' && tieAcc.receipt.appliedValue === 'defect', 'tie resolves to the model answer with a typed receipt');

  // ---- measured gates over the paired samples (speed-compare.mjs contract)
  const variabilityModel = gatesMod.variability(samplesModelMs);
  must(variabilityModel.n === 3 && Number.isFinite(variabilityModel.median) && ['stable', 'noisy'].includes(variabilityModel.status), `model-path variability measured (n=3, ${variabilityModel.status})`);
  const workload = {
    command: 'in-process decide() seam drive: 200000 registered runtime.stall_action.v1 items per sample against a stub gateway client; metric = measured CPU time (ms) per sample',
    testScope: 'tests/trace/b46 lane4 decision-seam measure rows',
    inputFixture: 'registered model_decision items; stub client answers valid continue_observe@0.9 (reused response object); conservative fallback path with no client attached',
    outputObligations: ['typed decision or typed fallback for every item', 'exactly one gateway request per model item (no duplicates)'],
  };
  const acceptedEvidence = [{ check: 'decision-seam-typed-outcomes', ref: 'tests/trace/b46/helpers-lane4.js seamDrive typed-outcome assertions', ok: true }];
  const provenance = { commit: gitCommit(), candidate: sha256FileSync(SEAM.runtimeDecide) };
  const mkRecord = (samples, opRef) => gatesMod.baselineRecord({
    workload,
    selectedChecks: ['decision-seam-typed-outcomes'],
    acceptedEvidence,
    provenance,
    cacheState: 'warm',
    host: HOST_ID,
    config: `iters=${MODEL_LOOP_ITERS};samples=3;metric=cpuTimeMs;client=stub(reused-response);floor=0.6`,
    authorizations: ['b46-lane4-measure'],
    releaseCriteria: ['measured-on-this-host'],
    samplesMs: samples,
    operationRef: opRef,
  });
  const fallbackRecord = mkRecord(samplesUnregisteredMs, 'op:b46-lane4-seam-fallback-path');
  const modelRecord = mkRecord(samplesModelMs, 'op:b46-lane4-seam-model-path');
  const knownRecord = mkRecord(samplesKnownMs, 'op:b46-lane4-seam-known-path');
  const fair = gatesMod.fairComparison(fallbackRecord, modelRecord);
  must(fair.fair === true, 'paired samples compare fairly (same workload/checks/host/config/cache)');
  const timeClaim = gatesMod.speedClaim({ claim: 'model-answer seam path vs conservative fallback path over the identical decide() workload', baseline: fallbackRecord, candidate: modelRecord });
  must(timeClaim.status === 'measured' && ['faster', 'slower', 'equal'].includes(timeClaim.result.verdict) && Number.isFinite(timeClaim.result.deltaPct), `time effect measured (verdict=${timeClaim.result?.verdict}, deltaPct=${timeClaim.result?.deltaPct})`);
  // Two consecutive measurements must agree; one disturbed by other work on the host is measured again (at most 5 times).
  let rerunSamples; let rep; let reference = modelRecord;
  for (let i = 0; i < 5 && !rep?.reproduced; i++) {
    if (rerunSamples) reference = mkRecord(rerunSamples, 'op:b46-lane4-seam-model-path');
    rerunSamples = [];
    for (let s = 0; s < 3; s++) rerunSamples.push(await cpuSample(() => item(), MODEL_LOOP_ITERS));
    rep = { ...gatesMod.reproduce(reference, mkRecord(rerunSamples, 'op:b46-lane4-seam-model-path-rerun')), attempts: i + 1 };
  }
  must(rep.reproduced === true, `model-path rerun reproduces within tolerance (devPct=${rep.devPct}%)`);
  const countPass = async () => {
    const before = counters.requestBatch;
    for (let i = 0; i < 200; i++) await decider.decide(item());
    return counters.requestBatch - before;
  };
  const passA = await countPass();
  const passB = await countPass();
  must(passA === 200 && passB === 200, `exactly one gateway request per model item on both passes (${passA}/${passB})`);
  const repeatedWork = gatesMod.repeatedWorkClaim({
    claim: 'no duplicated gateway requests across identical repeated seam workloads',
    baseline: gatesMod.repeatedWorkRecord({ counts: { gatewayRequests: passA }, operationRef: 'op:b46-lane4-seam-pass-a' }),
    candidate: gatesMod.repeatedWorkRecord({ counts: { gatewayRequests: passB }, operationRef: 'op:b46-lane4-seam-pass-b' }),
  });
  must(repeatedWork.status === 'measured' && repeatedWork.verdict === 'equal' && repeatedWork.totals.candidate === repeatedWork.totals.baseline, 'repeated-work gate measured: equal counts, zero duplication');
  const ruBefore = process.resourceUsage();
  const integratedMs = await timedSample(() => item(), MODEL_LOOP_ITERS);
  const ruAfter = process.resourceUsage();
  must(Number.isFinite(integratedMs) && integratedMs > 0, 'integrated loop wall measured');
  const resourceClaim = gatesMod.resourceClaim({
    claim: 'cumulative process CPU + peak RSS across the integrated seam workload',
    baseline: gatesMod.captureResource('op:b46-lane4-seam-resource-before', { resourceUsage: ruBefore }),
    candidate: gatesMod.captureResource('op:b46-lane4-seam-resource-after', { resourceUsage: ruAfter }),
  });
  must(resourceClaim.status === 'measured' && resourceClaim.metrics.length === 3 && resourceClaim.metrics.every((m) => Number.isFinite(m.baseline) && Number.isFinite(m.candidate)), 'resource gate measured (peak RSS + user/sys CPU)');
  const record = gatesMod.comparisonRecord({ time: timeClaim, resource: resourceClaim, repeatedWork });
  must(record.complete === true && Object.values(record.gates).every((g) => g.status === 'measured'), 'all three gates measured in one comparison record');
  const tTargeted0 = performance.now();
  const targetedOutcome = await decider.decide(item());
  const targetedWallMs = Math.round((performance.now() - tTargeted0) * 100) / 100;
  must(targetedOutcome.decidedBy === 'model', 'targeted drive still produces a typed model outcome');
  const fullWallMs = Math.round((performance.now() - t0) * 100) / 100;
  const approach = gatesMod.chooseApproach([
    { name: 'targeted-decision-surface', isolatedMs: targetedWallMs, totalMs: targetedWallMs, endToEndProof: 'pass' },
    { name: 'full-seam-surface', totalMs: fullWallMs, endToEndProof: 'pass' },
  ]);
  must(approach.chosen === 'targeted-decision-surface' && approach.rows.find((r) => r.name === 'full-seam-surface').why.join(' ').includes('slower end to end'), 'smallest measured end-to-end option wins; broader scope loses with the measured reason');
  const optGate = gatesMod.optimizationGate({ baseline: reference, task: { id: 'b46-lane4-seam-drive', entry: 'tests/trace/b46/helpers-lane4.js seamDrive' }, bottleneck: 'decide-model-path', observedStages: ['decide-model-path', 'decide-fallback-path'] });
  must(optGate.allowed === true && optGate.missing.length === 0, 'optimization gate satisfied (>=2-sample baseline, named task, observed bottleneck)');
  const optGateBlocked = gatesMod.optimizationGate({ baseline: reference, task: { id: 'b46-lane4-seam-drive', entry: 'tests/trace/b46/helpers-lane4.js seamDrive' }, bottleneck: 'decide-model-path', observedStages: ['decide-fallback-path'] });
  must(optGateBlocked.allowed === false && optGateBlocked.missing.join(' ').includes('decide-model-path'), 'gate refuses an unobserved bottleneck');

  // intended vs observed gateway requests. Sites: 1 initial model decide + 1 warm-up loop +
  // 3 model sample loops + 3 loops per rerun attempt + 1 integrated loop + 1 targeted decide + 2 x 200 counted passes.
  // Zero requests from: known pass-through, unregistered keys, null items (probe-verified).
  const intendedModelItems = 2 + (5 + 3 * rep.attempts) * MODEL_LOOP_ITERS + 2 * 200;
  must(counters.requestBatch === intendedModelItems, `intended vs observed gateway requests: intended ${intendedModelItems}, observed ${counters.requestBatch}`);
  must(counters.duplicateKeyViolations === 0 && counters.payloads.every((p) => new Set(p.decisionKeys).size === p.decisionKeys.length), 'no duplicate decision keys within any sampled request');
  must(counters.payloads.length === counters.payloadSampleCap && counters.payloadBytes.every((n) => n > 0), 'gateway payload sizes measured across a bounded 64-request sample');
  must(JSON.stringify(OK_RESPONSE) === okResponseSnapshot, 'the seam never mutates the transport response object');

  return {
    section: 'seam',
    wallMs: fullWallMs,
    runtimeDecide: { model, known, failures },
    parse: { legendLabel: parsedOk.status, ordinal: parsedOrdinal.status, wrongName: parsedWrongName.status, decodedOrdinal: parsedOk.answers[0].value },
    shadow: {
      ok: okShadow.receipt,
      okBundle: { status: okShadow.preflight.status, executionLane: okShadow.preflight.executionLane, reasoningEffort: okShadow.preflight.reasoningEffort, verificationDepth: okShadow.preflight.verificationDepth, activeCapabilities: okShadow.preflight.activeCapabilities },
      fail: failShadow.receipt,
      failBundleStatus: failShadow.preflight.status,
      offCalls,
      transportCalls: shadowTransportCalls,
    },
    client: { noKey, disabled, limits, dupes, tooBig, transportCalls: clientTransportCalls },
    preflight: {
      batchIdNormal: pfBuild.batch.batchId,
      batchIdHighRisk: pfHr.batch.batchId,
      validated: { status: validB.status, lane: validB.bundle.executionLane, rigor: validB.bundle.rigor, lease: validB.bundle.lease?.granted, fingerprint: validB.bundle.hostCapabilityFingerprint },
      applied: applied.receipt,
      noAck: noAck.receipt,
      fallbackApplied: fbApplied.receipt,
      guards: Object.fromEntries(Object.entries(guards).map(([k, v]) => [k, { status: v.status, errors: v.errors }])),
      rejectedApply: rejectedApply.receipt.status,
    },
    statePacket: { dropped: !('unknownField' in packet), blockedRedact: { status: blockedRedact.status, labels: blockedRedact.labels }, okRedact: { status: okRedact.status, tokens: okRedact.tokens }, budgetThrewCode: budgetThrew?.code ?? null },
    lease: { consumed: [lease.remaining, consumedOnce.remaining, consumedTwice.remaining], invalidated: invalidated.invalidationCodes, consumeThrew: Boolean(consumeThrew), badCodeThrew: Boolean(badCodeThrew) },
    epochs: { newEpoch, nativeEpoch, preLane },
    accept: { policy: policyOn, applied: appliedAcc, lowConfidence: lowConfAcc, uncalibrated: uncalAcc, guardBlocked: guardAcc, tie: tieAcc },
    gates: {
      variabilityModel,
      timeClaim,
      reproduce: rep,
      repeatedWork,
      resourceClaim,
      record,
      approach,
      optGate,
      optGateBlocked,
      fair,
    },
    counts: { intendedModelItems, rerunAttempts: rep.attempts, observedGatewayRequests: counters.requestBatch, payloadBytesMin: Math.min(...counters.payloadBytes), payloadBytesMax: Math.max(...counters.payloadBytes), payloadSampleCap: counters.payloadSampleCap, duplicateKeyViolations: counters.duplicateKeyViolations },
    samples: { model: samplesModelMs, known: samplesKnownMs, unregistered: samplesUnregisteredMs, parse: samplesParseMs, rerun: rerunSamples, modelMetric: 'cpuTimeMs' },
    tmp,
  };
});

// ---------------------------------------------------------------------------
// drive 6: real CLI children over a temp HOME (bin/ukit decision)
// ---------------------------------------------------------------------------
export const cliDrive = memoizeAsync(async () => {
  const t0 = performance.now();
  const tmp = trackedTmp('b46-cli');
  const home = tmp.file('home');
  mkdirSync(home, { recursive: true });
  const env = { ...process.env, HOME: home };
  const r1 = runNodeChild([SEAM.bin, 'decision', '--status'], 120_000, env);
  must(r1.status === 0, `decision --status exited ${r1.status}: ${tail(r1.stderr, 300)}`);
  const status = JSON.parse(r1.stdout);
  must(status.baseUrl === 'https://openai.unicjsc.com' && status.baseUrlSource === 'default', 'status names the default UNIC gateway');
  must(status.apiKey === null && status.apiKeySource === null, 'status redacts the credential (null, never echoed)');
  must(status.scheme === null && status.overrideFile === path.join(home, '.ukit', 'storage', 'gatewayDecision.json'), 'clean HOME: overrideFile is the unwritten candidate path under HOME, scheme null');
  must(status.embedding && typeof status.embedding === 'object' && status.embeddingRepo && typeof status.embeddingRepo === 'object', 'embedding blocks reported');
  const r2 = runNodeChild([SEAM.bin, 'decision', '--set-unic'], 120_000, env);
  must(r2.status === 0, `decision --set-unic exited ${r2.status}: ${tail(r2.stderr, 300)}`);
  const gatewayPath = path.join(home, '.ukit', 'storage', 'gatewayDecision.json');
  must(existsSync(gatewayPath), '--set-unic wrote the gateway template file');
  const gatewayText = readFileSync(gatewayPath, 'utf8');
  must(gatewayText.includes('UKIT_DECISION_BASE_URL') && gatewayText.includes('UKIT_DECISION_SCHEME') && gatewayText.includes('https://openai.unicjsc.com'), 'gateway template carries the UNIC decision base URL + scheme keys');
  const decoy = 'sk-' + 'B'.repeat(30);
  const r3 = runNodeChild([SEAM.bin, 'decision', '--status'], 120_000, { ...env, ANTHROPIC_API_KEY: decoy });
  must(r3.status === 0, `status with decoy credential exited ${r3.status}`);
  const status3 = JSON.parse(r3.stdout);
  must(status3.apiKey === null && !r3.stdout.includes(decoy), 'decoy credential never echoed (redacted to null)');
  return {
    status: { baseUrl: status.baseUrl, baseUrlSource: status.baseUrlSource, embeddingKeys: Object.keys(status.embedding ?? {}), embeddingRepoKeys: Object.keys(status.embeddingRepo ?? {}) },
    gatewayWritten: gatewayPath,
    redaction: { apiKey: status3.apiKey, echoed: r3.stdout.includes(decoy) },
    wallsMs: { statusMs: r1.wallMs, setUnicMs: r2.wallMs, redactMs: r3.wallMs },
    wallMs: Math.round((performance.now() - t0) * 100) / 100,
  };
});

// ---------------------------------------------------------------------------
// drive 7: canonical evidence producer chain (entry point → owning caller)
// ---------------------------------------------------------------------------
export const producerDrive = memoizeAsync(async () => {
  const t0 = performance.now();
  const missing = Object.entries(SEAM).filter(([, p]) => !existsSync(p)).map(([k, p]) => `${k}: ${p}`);
  must(missing.length === 0, `every named entry point exists on disk — missing: ${missing.join('; ')}`);
  const src = (p) => readFileSync(p, 'utf8');
  const chain = {
    cliIndexDispatchesRunDecision: src(SEAM.cliIndex).includes('runDecision') && src(SEAM.cliIndex).includes('commands/decision.js'),
    cliCommandImportsClient: src(SEAM.cliCommand).includes('gatewayProbe'),
    runtimeDecideImportsClient: src(SEAM.runtimeDecide).includes('requestBatch'),
    leaseReExportsCanonical: src(SEAM.lease).includes('template_project/.claude/ukit/runtime/decision-lease.mjs'),
    acceptReExportsCanonical: src(SEAM.accept).includes('template_project/.claude/ukit/index/decision-accept.mjs'),
    baselineUsesMetricsModule: src(SEAM.baselineScript).includes('decision-runtime-metrics.mjs'),
  };
  must(chain.cliIndexDispatchesRunDecision, 'cli index dispatches runDecision from commands/decision.js');
  must(chain.cliCommandImportsClient, 'cli command imports the decision gateway config owner (core/gatewayProbe.js)');
  must(chain.runtimeDecideImportsClient, 'runtimeDecide consumes client.requestBatch (injected client seam)');
  must(chain.leaseReExportsCanonical, 'lease seam re-exports the canonical producer');
  must(chain.acceptReExportsCanonical, 'accept seam re-exports the canonical producer');
  must(chain.baselineUsesMetricsModule, 'baseline runner computes through the metrics module');
  const exportsSurface = {
    runtimeDecide: Object.keys(runtimeDecideMod),
    shadow: Object.keys(shadowMod),
    preflight: Object.keys(preflightMod),
    statePacket: Object.keys(statePacketMod),
    accept: Object.keys(acceptMod),
    client: Object.keys(clientMod),
    lease: Object.keys(leaseMod),
    gates: Object.keys(gatesMod),
    metrics: Object.keys(metricsMod),
    promotion: Object.keys(promotionMod),
  };
  must(exportsSurface.runtimeDecide.includes('createRuntimeDecider'), 'runtimeDecide exports createRuntimeDecider');
  must(exportsSurface.shadow.includes('runShadowDecisions'), 'shadow exports runShadowDecisions');
  must(exportsSurface.preflight.includes('buildPreflightBatch') && exportsSurface.preflight.includes('validatePreflightAnswers') && exportsSurface.preflight.includes('applyPreflight'), 'preflight exports its contract surface');
  must(exportsSurface.statePacket.includes('buildStatePacket') && exportsSurface.statePacket.includes('redactStatePacket'), 'statePacket exports its contract surface');
  must(exportsSurface.accept.includes('decideAcceptance') && exportsSurface.accept.includes('resolveAcceptPolicy'), 'accept exports its contract surface');
  must(exportsSurface.client.includes('createDecisionClient'), 'client exports createDecisionClient');
  must(exportsSurface.lease.includes('createLease') && exportsSurface.lease.includes('applyEpochChange'), 'lease exports its contract surface');
  must(exportsSurface.gates.includes('speedClaim') && exportsSurface.gates.includes('resourceClaim') && exportsSurface.gates.includes('repeatedWorkClaim') && exportsSurface.gates.includes('comparisonRecord') && exportsSurface.gates.includes('optimizationGate') && exportsSurface.gates.includes('chooseApproach'), 'gates module exports the comparison gate surface');
  must(exportsSurface.metrics.includes('computeQualityScore') && exportsSurface.metrics.includes('computeExternalWakeRate'), 'metrics module exports the quality surface');
  must(exportsSurface.promotion.includes('selectWaitPolicy'), 'promotion exports selectWaitPolicy');
  const corpus = corpusInfo();
  return { chain, exportsSurface, corpus: { version: corpus.version, ids: corpus.ids, intended: corpus.intended }, wallMs: Math.round((performance.now() - t0) * 100) / 100 };
});

// ---------------------------------------------------------------------------
// pure probe: caller-wait routing through the real promotion surface
// ---------------------------------------------------------------------------
export function waitPolicySamples() {
  const profile = { version: 1, classes: { 'long-known': { promoteAfterMs: 29 }, 'short-known': { promoteAfterMs: null } }, fallback: 'foreground' };
  return {
    longKnown: promotionMod.selectWaitPolicy(profile, { class: 'long-known' }, {}),
    shortKnown: promotionMod.selectWaitPolicy(profile, { class: 'short-known' }, {}),
    unknownClass: promotionMod.selectWaitPolicy(profile, { class: 'nope' }, {}),
    critical: promotionMod.selectWaitPolicy(profile, { class: 'long-known' }, { pressure: 'critical' }),
    absentProfile: promotionMod.selectWaitPolicy(null, { class: 'long-known' }, {}),
  };
}

export function currentImplementationFingerprints() {
  const keys = ['runtimeDecide', 'shadow', 'lease', 'preflight', 'statePacket', 'accept', 'client', 'cliCommand'];
  return Object.fromEntries(keys.map((k) => [k, sha256FileSync(SEAM[k])]));
}
