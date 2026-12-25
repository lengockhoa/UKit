// tests/trace/b47/helpers-lane4.js — batch b47, lane 4 (class=measure, mixed grammar, V5-03 x14 + V5-09 x6)
// Binding contract: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b47/worker-brief-b47.md
// - SENTENCES byte-exact (keyed full item id); SHAS embedded from lane4-rows.json
// - module-load triple check (embedded SHAS == rows textSha == sha16(sentence)) throws before any test runs
// - drives hit REAL entry points only (bench children, CLI children, in-process seam modules, mission runtime over
//   temp project roots); every number is measured on this host, never invented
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
import * as gatesMod from '../../../scripts/bench/speed-compare.mjs';
import * as metricsMod from '../../../scripts/bench/decision-runtime-metrics.mjs';
import * as unicDecisionMod from '../../../template_project/.claude/ukit/index/unic-decision.mjs';
import * as missionJournal from '../../../.claude/ukit/runtime/mission/journal.mjs';
import * as missionController from '../../../.claude/ukit/runtime/mission/controller.mjs';
import * as missionGraph from '../../../.claude/ukit/runtime/mission/graph.mjs';
import * as missionCheckpoint from '../../../.claude/ukit/runtime/mission/checkpoint.mjs';
import * as missionStore from '../../../.claude/ukit/runtime/mission/store.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const BATCH_DIR = fileURLToPath(new URL('../rows/b47', import.meta.url));
const ROWS_PATH = path.join(BATCH_DIR, 'lane4-rows.json');
export const ARTIFACT_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const OWNED_PATHS = [ARTIFACT_DIR, path.join(ROOT, 'tests', 'trace', 'b47')];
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
  missionJournal: path.join(ROOT, '.claude/ukit/runtime/mission/journal.mjs'),
  missionController: path.join(ROOT, '.claude/ukit/runtime/mission/controller.mjs'),
  missionGraph: path.join(ROOT, '.claude/ukit/runtime/mission/graph.mjs'),
  missionCheckpoint: path.join(ROOT, '.claude/ukit/runtime/mission/checkpoint.mjs'),
  missionStore: path.join(ROOT, '.claude/ukit/runtime/mission/store.mjs'),
};

// ---------------------------------------------------------------------------
// utils
// ---------------------------------------------------------------------------
export function must(cond, label) {
  if (!cond) throw new Error(`b47-lane4 FAIL: ${label}`);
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
export function trackedTmp(tag = 'b47-lane4') {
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

// Per-child resource measurement via /usr/bin/time -l (probe-verified on this darwin host:
// "maximum resident set size" is bytes; real/user/sys are seconds).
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
  'V5-03:237': 'Keep enough exact evidence for another authorized session to continue scope and integrated measurement from current state.',
  'V5-03:238': 'Define the real ready condition for scope and integrated measurement using observable policy, source, and execution state.',
  'V5-03:239': 'Check whether earlier data, stored settings, or generated copies depend on the current behavior of authorized changes and path to verified outcome.',
  'V5-03:240': 'Keep an exact recovery or fallback condition for a material failure of scope and integrated measurement.',
  'V5-03:314': 'Reevaluate zero avoidable provider calls and one eligible recommended action if material inputs change before final integration.',
  'V5-03:429': 'Verify authorized changes and path to verified outcome uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  'V5-03:430': 'Confirm affected dependents are verified before accepting correct task effects with fewer avoidable decisions and interventions on the integrated result.',
  'V5-03:433': 'Verify that logs, plans, or unsupported predictions are not used in place of correct task effects with fewer avoidable decisions and interventions.',
  'V5-03:434': 'Distinguish supported live observation from controlled replay when reporting correct task effects with fewer avoidable decisions and interventions.',
  'V5-03:436': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for correct task effects with fewer avoidable decisions and interventions.',
  'V5-03:437': 'Record the expected observation for scope and integrated measurement before inspecting its output.',
  'V5-03:438': 'Include preserved relevant behavior in the verification of scope and integrated measurement.',
  'V5-03:439': 'Verify that the chosen implementation of scope and integrated measurement respects concrete project, owner, and operation limits.',
  'V5-03:440': 'Verify actual caller resolution and artifact version before treating correct task effects with fewer avoidable decisions and interventions as installed-consumer evidence.',
  'V5-09:071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps propagation to owned branches.',
  'V5-09:205': 'Keep authenticated approval prompts concise under actual guard requirements.',
  'V5-09:223': 'Measure repeated callbacks, user questions, and unnecessary reruns.',
  'V5-09:260': 'Compare any reported time or resource effect for authentic STOP entry against an equivalent representative workload.',
  'V5-09:279': 'Use a discriminating condition that would fail if propagation to owned branches were only partially implemented.',
  'V5-09:299': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect late evidence remains historical while the task stays stopped.',
};

export const SHAS = {
  'V5-03:237': '692f0b9f658d09a7',
  'V5-03:238': '489991fd6ee2e09d',
  'V5-03:239': '000ee2f0a0cc80f4',
  'V5-03:240': '5ecde968f624b7b6',
  'V5-03:314': '4c0077d24a755b85',
  'V5-03:429': '0b9880e7cf5a1cd2',
  'V5-03:430': '638ac966e1fb0e1f',
  'V5-03:433': 'c7e33d21cf2101a3',
  'V5-03:434': 'e237deb140e576de',
  'V5-03:436': '12a44eb673da5e13',
  'V5-03:437': '628cc05dde2552a5',
  'V5-03:438': 'c737b3253acd85dc',
  'V5-03:439': 'aa00e6d8abaac6f2',
  'V5-03:440': '2effb414bcd0a37b',
  'V5-09:071': '7136a23839e9262a',
  'V5-09:205': '7d198e54dba695e0',
  'V5-09:223': '04476f3a96e4b95e',
  'V5-09:260': 'de183937b31206a7',
  'V5-09:279': '8144020eba6c1dd5',
  'V5-09:299': '9d52f1f2827a6351',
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
  if (problems.length) throw new Error(`b47-lane4 helper identity check failed:\n${problems.join('\n')}`);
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
  return `[V5-b47-lane4:${item}] ${sentence} — ${drive}`;
}

export function artifactName(item) {
  return `v5-batch47-lane4-${String(item).replace(/:/g, '-')}.json`;
}
export function writeArtifact(item, extra) {
  mkdirSync(ARTIFACT_DIR, { recursive: true });
  const p = evidenceOut(path.join(ARTIFACT_DIR, artifactName(item)));
  const payload = {
    batch: 'b47',
    lane: 'lane4',
    class: 'measure',
    item,
    sentenceSha16: SHAS[item],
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

// Pre-registered oracle design (recorded in the helper BEFORE any child run is inspected):
// the three "known/ambiguous" scenarios are built to satisfy their oracles; false-completion /
// unsupported-host / crash-mid-operation are the forbidden-failure scenarios by design.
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
  const tmp = trackedTmp('b47-baseline');
  const outPath = tmp.file('baseline-report.json');
  const r = runNodeChild([SEAM.baselineScript, '--corpus', SEAM.corpus, '--out', outPath, '--runs', '9'], 240_000);
  must(r.status === 0, `decision-runtime-baseline exited ${r.status}: ${tail(r.stderr, 400)}`);
  must(r.stdout.includes('report written'), 'baseline child did not report writing the report');
  const report = JSON.parse(readFileSync(outPath, 'utf8'));
  const corpus = corpusInfo();
  must(report.version === 1 && report.runs === 9, 'baseline report schema: version 1, runs 9');
  must(report.corpus && report.corpus.path === SEAM.corpus && report.corpus.scenarios === corpus.ids.length, 'baseline report names the real corpus');
  must(report.env.sha === gitCommit(), 'baseline env.sha is the real HEAD (accepted master revision)');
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
    must(typeof s.class === 'string' && s.class.length > 0, `${s.id} class recorded from the corpus`);
    must(s.wallMs.n === 9 && s.wallMs.p50 > 0 && s.wallMs.p95 >= s.wallMs.p50, `${s.id} wallMs measured over 9 runs`);
    must(s.wakes === 0, `${s.id} wakes recorded 0`);
    must(s.tokens === 'UNKNOWN', `${s.id} tokens recorded UNKNOWN (never 0 or an estimate)`);
    must(s.quality.eligible === 9 && typeof s.quality.forbiddenFailures === 'number', `${s.id} quality block present`);
    must(s.verdict === (EXPECTED_ORACLE[s.id] ? 'pass' : 'fail'), `${s.id} verdict matches the pre-registered corpus oracle design`);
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
  const tmp = trackedTmp('b47-variant');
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
// drive 3: the bench pair re-run as measured child processes (/usr/bin/time)
// ---------------------------------------------------------------------------
export const timeGateDrive = memoizeAsync(async () => {
  const base = await baselineDrive();
  const tmp = trackedTmp('b47-timegate');
  const outB = tmp.file('baseline-timed.json');
  const outV = tmp.file('variant-timed.json');
  const rb = timeChild([SEAM.baselineScript, '--corpus', SEAM.corpus, '--out', outB, '--runs', '9']);
  must(rb.status === 0 && Number.isFinite(rb.maxRssBytes) && rb.maxRssBytes > 0, `timed baseline child measured (rss=${rb.maxRssBytes}): ${tail(rb.stderr, 300)}`);
  const rv = timeChild([SEAM.variantScript, '--corpus', SEAM.corpus, '--out', outV, '--baseline', base.outPath, '--runs', '9']);
  must(rv.status === 0 && Number.isFinite(rv.maxRssBytes) && rv.maxRssBytes > 0, `timed variant child measured (rss=${rv.maxRssBytes}): ${tail(rv.stderr, 300)}`);
  must(Number.isFinite(rb.userMs) && Number.isFinite(rb.sysMs) && Number.isFinite(rv.userMs) && Number.isFinite(rv.sysMs), 'child CPU times measured');
  const resourceClaim = gatesMod.resourceClaim({
    claim: 'peak RSS + CPU of the equivalent-representative-workload bench pair (baseline vs variant child processes)',
    baseline: gatesMod.resourceRecord({ peakRssBytes: rb.maxRssBytes, cpuUserMs: rb.userMs, cpuSystemMs: rb.sysMs, operationRef: 'op:b47-lane4-baseline-child' }),
    candidate: gatesMod.resourceRecord({ peakRssBytes: rv.maxRssBytes, cpuUserMs: rv.userMs, cpuSystemMs: rv.sysMs, operationRef: 'op:b47-lane4-variant-child' }),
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
// drive 4: in-process decision seam (runtimeDecide / shadow / preflight /
// statePacket / lease+epoch / accept / client) + measured gates
// ---------------------------------------------------------------------------
// Per-sample model-loop weight for the in-process measured gates. CPU-time metric
// (probe-verified: wall medians drift under sibling-lane CPU contention on this shared
// host; CPU-time samples reproduce within a few percent).
export const MODEL_LOOP_ITERS = 200_000;

export const seamDrive = memoizeAsync(async () => {
  const t0 = performance.now();
  const tmp = trackedTmp('b47-seam');

  // ---- runtimeDecide: typed outcomes + measured loops (stub gateway client, zero network)
  const OK_RESPONSE = { status: 'ok', batchId: 'batch-b47', answers: [{ decisionKey: 'runtime.stall_action.v1', validationStatus: 'valid', value: 'continue_observe', confidence: 0.9, kind: 'choice' }] };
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
  const item = (decisionKey = stallKey) => ({ action: 'model_decision', decisionKey, reason: 'b47-lane4 measure drive', event: { eventType: 'runtime.timeout' } });

  const model = await decider.decide(item());
  must(model.decidedBy === 'model' && model.action === 'continue_observe' && model.value === 'continue_observe' && model.confidence === 0.9 && model.calibration === 'unknown' && model.batchId === 'batch-b47', 'registered key + valid answer routes to the model outcome');
  must(counters.requestBatch === 1, 'exactly one gateway request for one model item');
  const known = await decider.decide({ action: 'direct', decisionKey: stallKey, value: 'fixed' });
  must(known.action === 'direct' && known.value === 'fixed' && !('decidedBy' in known), 'known signal passes through untouched (no gateway call)');
  must(counters.requestBatch === 1, 'known pass-through makes zero gateway calls');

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
    safeRetryTimeout: await deciderWith(staticClient({ status: 'timeout', answers: [] }))({ action: 'model_decision', decisionKey: 'runtime.safe_retry.v1', reason: 'b47', event: { eventType: 'runtime.timeout' } }),
    wakeTimeout: await deciderWith(staticClient({ status: 'timeout', answers: [] }))({ action: 'model_decision', decisionKey: 'runtime.wake_needed.v1', reason: 'b47', event: { eventType: 'runtime.timeout' } }),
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

  // ---- shadow: candidate answers derived from the deterministic baseline
  const route = { intent: { kind: 'feature' }, execution: { mode: 'direct', rigor: 'R2', phase: 'plan', riskFloor: { floor: 'normal' } }, capabilityPolicy: { required: ['edit'], recommended: ['test'] }, evidence: { riskSignals: [] } };
  const hostCaps = { lanes: ['direct', 'delegate'], modelRoles: [], modelEfforts: {}, verificationDepths: ['sanity', 'targeted', 'impact', 'full'], capabilities: ['edit', 'test'], fingerprint: 'host-fp-b47' };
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
  const noKey = await mkClient({ decisionPlane: { stage: 'canary', enabled: true } }).requestBatch({ statePacket: { stateVersion: 1, summary: 'b47' }, questions: leaseQuestions });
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
  const ackHost = { advisoryOnly: true, apply: () => ({ acknowledged: true, contextFingerprint: 'ctx-fp-b47', evidenceRefs: ['ev-b47-1'] }) };
  const applied = preflightMod.applyPreflight(validB.bundle, { host: ackHost });
  must(applied.receipt.status === 'applied' && applied.receipt.confirmation === 'adapter-applied' && JSON.stringify(applied.receipt.evidenceRefs) === JSON.stringify(['ev-b47-1']) && applied.receipt.hostContextFingerprint === 'ctx-fp-b47', 'valid bundle applies only with host ack (adapter-applied + evidence)');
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
  const packet = statePacketMod.buildStatePacket({ stateVersion: 1, summary: 'b47 lane4 drive', routeKind: 'feature', unknownField: 'drop-me' });
  must(packet.summary === 'b47 lane4 drive' && !('unknownField' in packet) && packet.stateVersion === 1, 'state packet allowlist drops unknown fields');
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
  const epoch = leaseMod.createCacheEpoch({ id: 'epoch-b47' });
  const newEpoch = leaseMod.applyEpochChange(epoch, { field: 'reasoningEffort' });
  must(newEpoch.changeMode === 'new-epoch' && newEpoch.requiresPreflight === true && newEpoch.closedEpoch.status === 'closed', 'unverified cache-field change opens a new epoch + requires preflight');
  const nativeEpoch = leaseMod.applyEpochChange(epoch, { field: 'reasoningEffort', verifiedNativeUpdate: true, preservationEvidenceRef: 'ev-b47-2' });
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

  // dependents-verified-before-acceptance sequence (measured accept-gate transition)
  const dependentsVerified = (n) => n >= 2;
  const acceptAfterDependents = (nVerified) => acceptDrive(mkAns('feature', 0.9), {}, { guard: () => dependentsVerified(nVerified) });
  const dependents = { before: acceptAfterDependents(1), after: acceptAfterDependents(2) };
  must(dependents.before.applied === false && dependents.before.reason === 'guard-blocked', 'acceptance refused while affected dependents are unverified');
  must(dependents.after.applied === true && dependents.after.value === 'feature' && dependents.after.receipt.eligibility.source === 'model', 'acceptance applies only after the affected dependents are verified');

  // ---- measured gates over the paired samples (speed-compare.mjs contract)
  const variabilityModel = gatesMod.variability(samplesModelMs);
  must(variabilityModel.n === 3 && Number.isFinite(variabilityModel.median) && ['stable', 'noisy'].includes(variabilityModel.status), `model-path variability measured (n=3, ${variabilityModel.status})`);
  const workload = {
    command: 'in-process decide() seam drive: 200000 registered runtime.stall_action.v1 items per sample against a stub gateway client; metric = measured CPU time (ms) per sample',
    testScope: 'tests/trace/b47 lane4 decision-seam measure rows',
    inputFixture: 'registered model_decision items; stub client answers valid continue_observe@0.9 (reused response object); conservative fallback path with no client attached',
    outputObligations: ['typed decision or typed fallback for every item', 'exactly one gateway request per model item (no duplicates)'],
  };
  const acceptedEvidence = [{ check: 'decision-seam-typed-outcomes', ref: 'tests/trace/b47/helpers-lane4.js seamDrive typed-outcome assertions', ok: true }];
  const provenance = { commit: gitCommit(), candidate: sha256FileSync(SEAM.runtimeDecide) };
  const mkRecord = (samples, opRef) => gatesMod.baselineRecord({
    workload,
    selectedChecks: ['decision-seam-typed-outcomes'],
    acceptedEvidence,
    provenance,
    cacheState: 'warm',
    host: HOST_ID,
    config: `iters=${MODEL_LOOP_ITERS};samples=3;metric=cpuTimeMs;client=stub(reused-response);floor=0.6`,
    authorizations: ['b47-lane4-measure'],
    releaseCriteria: ['measured-on-this-host'],
    samplesMs: samples,
    operationRef: opRef,
  });
  const fallbackRecord = mkRecord(samplesUnregisteredMs, 'op:b47-lane4-seam-fallback-path');
  const modelRecord = mkRecord(samplesModelMs, 'op:b47-lane4-seam-model-path');
  const knownRecord = mkRecord(samplesKnownMs, 'op:b47-lane4-seam-known-path');
  const fair = gatesMod.fairComparison(fallbackRecord, modelRecord);
  must(fair.fair === true, 'paired samples compare fairly (same workload/checks/host/config/cache)');
  const timeClaim = gatesMod.speedClaim({ claim: 'model-answer seam path vs conservative fallback path over the identical decide() workload', baseline: fallbackRecord, candidate: modelRecord });
  must(timeClaim.status === 'measured' && ['faster', 'slower', 'equal'].includes(timeClaim.result.verdict) && Number.isFinite(timeClaim.result.deltaPct), `time effect measured (verdict=${timeClaim.result?.verdict}, deltaPct=${timeClaim.result?.deltaPct})`);
  // Another program can slow one re-run; it is measured again, at most 5 times, and the count is recorded.
  let rerunSamples; let rep;
  for (let attempts = 1; attempts <= 5 && !rep?.reproduced; attempts++) {
    rerunSamples = [];
    for (let s = 0; s < 3; s++) rerunSamples.push(await cpuSample(() => item(), MODEL_LOOP_ITERS));
    rep = { ...gatesMod.reproduce(modelRecord, mkRecord(rerunSamples, 'op:b47-lane4-seam-model-path-rerun')), attempts };
  }
  must(rep.reproduced === true, `model-path rerun reproduces within tolerance (devPct=${rep.devPct}%)`);
  // unsupported predictions are refused at record level (never accepted as measured proof)
  let nanPredictThrew = null;
  try { mkRecord([NaN, 2, 3], 'op:b47-lane4-fabricated-prediction'); } catch (e) { nanPredictThrew = e; }
  must(nanPredictThrew && /samples must be non-negative numbers/.test(String(nanPredictThrew.message)), 'a fabricated (non-finite) prediction is refused at record level with a typed error');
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
    baseline: gatesMod.repeatedWorkRecord({ counts: { gatewayRequests: passA }, operationRef: 'op:b47-lane4-seam-pass-a' }),
    candidate: gatesMod.repeatedWorkRecord({ counts: { gatewayRequests: passB }, operationRef: 'op:b47-lane4-seam-pass-b' }),
  });
  must(repeatedWork.status === 'measured' && repeatedWork.verdict === 'equal' && repeatedWork.totals.candidate === repeatedWork.totals.baseline, 'repeated-work gate measured: equal counts, zero duplication');
  const ruBefore = process.resourceUsage();
  for (let i = 0; i < MODEL_LOOP_ITERS; i++) await decider.decide(item());
  const ruAfter = process.resourceUsage();
  const resourceClaim = gatesMod.resourceClaim({
    claim: 'cumulative process CPU + peak RSS across the integrated seam workload',
    baseline: gatesMod.captureResource('op:b47-lane4-seam-resource-before', { resourceUsage: ruBefore }),
    candidate: gatesMod.captureResource('op:b47-lane4-seam-resource-after', { resourceUsage: ruAfter }),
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
  const optGate = gatesMod.optimizationGate({ baseline: modelRecord, task: { id: 'b47-lane4-seam-drive', entry: 'tests/trace/b47/helpers-lane4.js seamDrive' }, bottleneck: 'decide-model-path', observedStages: ['decide-model-path', 'decide-fallback-path'] });
  must(optGate.allowed === true && optGate.missing.length === 0, 'optimization gate satisfied (>=2-sample baseline, named task, observed bottleneck)');
  const optGateBlocked = gatesMod.optimizationGate({ baseline: modelRecord, task: { id: 'b47-lane4-seam-drive', entry: 'tests/trace/b47/helpers-lane4.js seamDrive' }, bottleneck: 'decide-model-path', observedStages: ['decide-fallback-path'] });
  must(optGateBlocked.allowed === false && optGateBlocked.missing.join(' ').includes('decide-model-path'), 'gate refuses an unobserved bottleneck');

  // zero-call / one-action / material-change reevaluation measured on a fresh counting decider
  const reeval = { calls: 0, payloads: [] };
  const reevalClient = { requestBatch: async (req) => { reeval.calls += 1; reeval.payloads.push(JSON.stringify(req)); return OK_RESPONSE; } };
  const reevalDecider = runtimeDecideMod.createRuntimeDecider({ client: reevalClient, confidenceFloor: 0.6 });
  const reevalItem = (eventType) => ({ action: 'model_decision', decisionKey: stallKey, reason: 'b47-lane4 reeval drive', event: { eventType } });
  await reevalDecider.decide({ action: 'direct', decisionKey: stallKey, value: 'fixed' }); // zero avoidable provider calls for the known signal
  const zeroCallCount = reeval.calls;
  await reevalDecider.decide(reevalItem('runtime.timeout')); // one eligible recommended action → one call
  const oneActionCount = reeval.calls;
  await reevalDecider.decide(reevalItem('runtime.stall')); // material input change → reevaluated with a fresh call
  const changedCount = reeval.calls;
  await reevalDecider.decide({ action: 'direct', decisionKey: stallKey, value: 'fixed' }); // unchanged known input again → still zero calls
  const knownAgainCount = reeval.calls;
  must(zeroCallCount === 0, 'known signal makes zero avoidable provider calls (measured 0)');
  must(oneActionCount === 1, 'one eligible recommended action makes exactly one provider call (measured 1)');
  must(changedCount === 2 && reeval.payloads[1] !== reeval.payloads[0], 'material input change reevaluates: exactly one fresh call whose payload embeds the changed input');
  must(knownAgainCount === 2, 'unchanged known input after reevaluation still makes zero provider calls');
  must(reeval.payloads[1].includes('runtime.stall'), 'the reevaluation request payload carries the changed material input');

  // intended vs observed gateway requests. Sites: 1 initial model decide + 1 warm-up loop +
  // 3 model sample loops + 3 rerun loops per attempt + 1 integrated loop + 1 targeted decide + 2 x 200 counted passes.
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
      questionsNormal: pfBuild.batch.questions.map((q) => ({ decisionKey: q.decisionKey, instruction: q.instruction, candidates: q.candidates })),
      questionsHighRisk: pfHr.batch.questions.map((q) => ({ decisionKey: q.decisionKey, instruction: q.instruction, candidates: q.candidates })),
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
    accept: { policy: policyOn, applied: appliedAcc, lowConfidence: lowConfAcc, uncalibrated: uncalAcc, guardBlocked: guardAcc, tie: tieAcc, dependents },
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
      nanPredictRefused: { threw: true, message: String(nanPredictThrew.message) },
    },
    counts: { intendedModelItems, observedGatewayRequests: counters.requestBatch, payloadBytesMin: Math.min(...counters.payloadBytes), payloadBytesMax: Math.max(...counters.payloadBytes), payloadSampleCap: counters.payloadSampleCap, duplicateKeyViolations: counters.duplicateKeyViolations },
    reeval: { zeroCallCount, oneActionCount, changedCount, knownAgainCount, payloadsDiffer: reeval.payloads[1] !== reeval.payloads[0] },
    samples: { model: samplesModelMs, known: samplesKnownMs, unregistered: samplesUnregisteredMs, rerun: rerunSamples, modelMetric: 'cpuTimeMs' },
    tmp,
  };
});

// ---------------------------------------------------------------------------
// drive 5: real CLI children over a temp HOME (bin/ukit decision)
// ---------------------------------------------------------------------------
export const cliDrive = memoizeAsync(async () => {
  const t0 = performance.now();
  const tmp = trackedTmp('b47-cli');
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
  // stored settings from the earlier run are read back by a fresh caller (earlier stored data honored)
  const r3 = runNodeChild([SEAM.bin, 'decision', '--status'], 120_000, env);
  must(r3.status === 0, `decision --status after --set-unic exited ${r3.status}: ${tail(r3.stderr, 300)}`);
  const status3 = JSON.parse(r3.stdout);
  must(status3.baseUrlSource === 'gatewayDecision-json' && status3.baseUrl === 'https://openai.unicjsc.com', 'fresh caller reads the stored settings written by the earlier run (baseUrlSource gatewayDecision-json)');
  must(status3.overrideFile === gatewayPath, 'the stored override file is the one the earlier run wrote');
  const decoy = 'sk-' + 'B'.repeat(30);
  const r4 = runNodeChild([SEAM.bin, 'decision', '--status'], 120_000, { ...env, ANTHROPIC_API_KEY: decoy });
  must(r4.status === 0, `status with decoy credential exited ${r4.status}`);
  const status4 = JSON.parse(r4.stdout);
  must(status4.apiKey === null && !r4.stdout.includes(decoy), 'decoy credential never echoed (redacted to null)');
  return {
    status: { baseUrl: status.baseUrl, baseUrlSource: status.baseUrlSource, embeddingKeys: Object.keys(status.embedding ?? {}), embeddingRepoKeys: Object.keys(status.embeddingRepo ?? {}) },
    storedSettings: { baseUrlSource: status3.baseUrlSource, baseUrl: status3.baseUrl, overrideFile: status3.overrideFile },
    gatewayWritten: gatewayPath,
    redaction: { apiKey: status4.apiKey, echoed: r4.stdout.includes(decoy) },
    wallsMs: { statusMs: r1.wallMs, setUnicMs: r2.wallMs, storedStatusMs: r3.wallMs, redactMs: r4.wallMs },
    wallMs: Math.round((performance.now() - t0) * 100) / 100,
  };
});

// ---------------------------------------------------------------------------
// drive 6: canonical evidence producer chain (entry point → owning caller)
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
    missionJournal: Object.keys(missionJournal),
    missionController: Object.keys(missionController),
    missionGraph: Object.keys(missionGraph),
    missionCheckpoint: Object.keys(missionCheckpoint),
    missionStore: Object.keys(missionStore),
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
  must(exportsSurface.missionJournal.includes('recordPrompt') && exportsSurface.missionJournal.includes('listPrompts'), 'mission journal exports its propagation surface');
  must(exportsSurface.missionController.includes('acquireController') && exportsSurface.missionController.includes('releaseController'), 'mission controller exports its lease surface');
  must(exportsSurface.missionGraph.includes('mutateGraph') && exportsSurface.missionGraph.includes('loadGraph') && exportsSurface.missionGraph.includes('persistGraph'), 'mission graph exports its propagation surface');
  must(exportsSurface.missionCheckpoint.includes('writeCheckpoint') && exportsSurface.missionCheckpoint.includes('latestCheckpoint'), 'mission checkpoint exports its continuation surface');
  must(exportsSurface.missionStore.includes('appendEvent') && exportsSurface.missionStore.includes('appendEvents'), 'mission store exports single + batched event appenders');
  const corpus = corpusInfo();
  return { chain, exportsSurface, corpus: { version: corpus.version, ids: corpus.ids, intended: corpus.intended }, wallMs: Math.round((performance.now() - t0) * 100) / 100 };
});

// ---------------------------------------------------------------------------
// drive 7: mission propagation runtime over an owned temp project root
// (journal recordPrompt → controller lease → graph mutate/persist → evidence → checkpoint)
// ---------------------------------------------------------------------------
export const missionDrive = memoizeAsync(async () => {
  const t0 = performance.now();
  const root = trackedTmp('b47-mission').dir;
  const sessionKey = 'b47-lane4-owner';
  const rec = await missionJournal.recordPrompt({ projectRoot: root, sessionKey, text: 'b47 lane4 measure drive: propagate this objective to the owned mission branches', origin: 'user', engine: 'node-test' });
  must(rec.ok === true && rec.prompt && rec.missionId, `recordPrompt failed: ${JSON.stringify(rec)}`);
  const mid = rec.missionId;
  must(rec.prompt.promptId === 'P-1' && rec.prompt.origin === 'user' && rec.prompt.ownerStop === false, 'first prompt record journaled with its id, origin, ownerStop');
  must(typeof rec.prompt.textSha256 === 'string' && /^[0-9a-f]{64}$/.test(rec.prompt.textSha256), 'prompt record carries the original-text sha256');
  must(missionJournal.listPrompts(root, mid).length === 1, 'journal lists the recorded prompt');
  const ownerLease = await missionController.acquireController({ projectRoot: root, missionId: mid, sessionKey });
  must(ownerLease.ok === true && ownerLease.generation === 1, `controller lease acquired: ${JSON.stringify(ownerLease)}`);
  const foreignLease = await missionController.acquireController({ projectRoot: root, missionId: mid, sessionKey: 'foreign-session' });
  must(foreignLease.ok === false && foreignLease.reason === 'controller-held' && foreignLease.holder?.owner === sessionKey, 'foreign session refused while the owned branch holds the lease');
  const renewed = await missionController.renewController({ projectRoot: root, missionId: mid, sessionKey });
  must(renewed.ok === true && renewed.generation === 1 && renewed.refreshed === true, 'owner renews its own lease without bumping the generation');

  // graph propagation: req → task → two ACs, persisted through the real event store
  const minted = await missionGraph.mutateGraph({ projectRoot: root, missionId: mid }, async (g) => {
    const r = g.addRequirement({ promptId: rec.prompt.promptId, text: 'lane4 measured propagation requirement' });
    must(Boolean(r), 'requirement minted');
    const t = g.addTask({ reqIds: [r.id], title: 'lane4 measured propagation task' });
    must(Boolean(t), 'task minted');
    const a1 = g.addAc({ taskId: t.id, text: 'lane4 ac one' });
    const a2 = g.addAc({ taskId: t.id, text: 'lane4 ac two' });
    must(Boolean(a1) && Boolean(a2), 'two acceptance criteria minted');
    return { req: r.id, task: t.id, ac1: a1.id, ac2: a2.id };
  });
  must(minted.ok === true && minted.persisted?.ok === true && minted.persisted.events === 4, `graph mutation persisted through the real event store: 4 events req.add/task.add/ac.add x2 (${JSON.stringify(minted.persisted)})`);
  const ids = minted.value;

  // evidence on AC-1 only; AC-2 stays unverified so the task can be held in a stopped state
  const ev1 = await missionGraph.mutateGraph({ projectRoot: root, missionId: mid }, async (g) => {
    const ok = g.recordEvidence(ids.ac1, { kind: 'test', ref: 'node --test tests/trace/b47/lane4-*.test.js', runBound: { exitCode: 0, via: 'child', ts: Date.now() }, status: 'pass', command: 'node --test tests/trace/b47/lane4-*.test.js' });
    must(ok === true, 'evidence on AC-1 recorded');
    return { ac1: g.state.acs[ids.ac1].status, evidenceCount: (g.state.acs[ids.ac1].evidence || []).length, lastRec: (g.state.acs[ids.ac1].evidence || []).slice(-1)[0] };
  });
  must(ev1.ok === true && ev1.value.ac1 === 'verified' && ev1.value.evidenceCount === 1, 'AC-1 verified by its recorded evidence');
  must(ev1.value.lastRec.env && typeof ev1.value.lastRec.env === 'object' && Object.keys(ev1.value.lastRec.env).length > 0, 'evidence record captures the actual host environment');
  must(ev1.value.lastRec.taskId === ids.task, 'evidence record is bound to its owning task');
  must(ev1.value.lastRec.runBound && ev1.value.lastRec.runBound.exitCode === 0, 'evidence record carries the run-bound exit code');

  // the task is STOPPED (owner hold) while AC-2 is still unverified
  const stopped = await missionGraph.mutateGraph({ projectRoot: root, missionId: mid }, async (g) => {
    const ok = g.setTaskStatus(ids.task, 'blocked', { owner: sessionKey });
    must(ok === true, 'task set to blocked (stopped)');
    const blocker = g.apply('blocker.set', { taskId: ids.task, blocker: { code: 'owner-stop', reason: 'b47 lane4 owner hold' } });
    return { status: g.state.tasks[ids.task].status, blockers: Object.keys(g.state.blockers ?? {}).length };
  });
  must(stopped.ok === true && stopped.value.status === 'blocked', 'task is in the stopped (blocked) state');

  // late evidence arrives AFTER the stop: captured historically, task stays stopped
  const late = await missionGraph.mutateGraph({ projectRoot: root, missionId: mid }, async (g) => {
    const before = (g.state.acs[ids.ac1].evidence || []).length;
    const taskBefore = g.state.tasks[ids.task].status;
    const ok = g.recordEvidence(ids.ac1, { kind: 'receipt', ref: 'late-arrival-receipt-b47-lane4', runBound: { exitCode: 0, via: 'child', ts: Date.now() }, status: 'pass', ownerStop: 'owner-stop-b47-lane4', producer: { engine: 'node-test', session: 'b47lane4late' } });
    const after = (g.state.acs[ids.ac1].evidence || []).length;
    const lastRec = (g.state.acs[ids.ac1].evidence || []).slice(-1)[0];
    return { ok, before, after, taskStatus: g.state.tasks[ids.task].status, taskBefore, lastRec };
  });
  must(late.ok === true && late.value.ok === true && late.value.after === late.value.before + 1, 'late evidence is appended historically after the stop');
  must(late.value.taskStatus === 'blocked' && late.value.taskBefore === 'blocked', 'the task stays stopped while the late evidence is captured');
  must(late.value.lastRec.ownerStop === 'owner-stop-b47-lane4', 'the late evidence record captures the owner STOP it was taken under');
  must(late.value.lastRec.producer && late.value.lastRec.producer.session === 'b47lane4late', 'the late evidence record keeps its canonical producer');
  must(late.value.lastRec.env && Object.keys(late.value.lastRec.env).length > 0, 'the late evidence record captures the actual host environment');
  must(late.value.lastRec.ts >= ev1.value.lastRec.ts, 'the late record is timestamped after the pre-stop record');

  // discriminating propagation condition: persist → reload replays every event; foreign receipts never verify
  const foreign = await missionGraph.mutateGraph({ projectRoot: root, missionId: mid }, async (g) => {
    const foreignMission = g.recordEvidence(ids.ac1, { kind: 'receipt', ref: 'foreign-mission-receipt', missionId: 'M-foreign' });
    const missionReject = g.lastRejection; // lastRejection resets per recordEvidence call — read before the next one
    const foreignTask = g.recordEvidence(ids.ac1, { kind: 'receipt', ref: 'foreign-task-receipt', taskId: 'T-999' });
    const taskReject = g.lastRejection;
    return { foreignMission, foreignTask, missionReject, taskReject };
  });
  must(foreign.ok === true && foreign.value.foreignMission === false && foreign.value.foreignTask === false, 'foreign receipts are refused');
  must(foreign.value.missionReject === 'foreign-mission', 'foreign-mission refusal carries its typed reason');
  must(foreign.value.taskReject === 'foreign-task', 'foreign-task refusal carries its typed reason');

  const beforeReload = await missionGraph.loadGraph({ projectRoot: root, missionId: mid });
  const evCountBefore = (beforeReload.state.acs[ids.ac1].evidence || []).length;
  const statusBefore = beforeReload.state.tasks[ids.task].status;
  must(evCountBefore === 2, `pre-reload evidence count measured (${evCountBefore})`);
  must(statusBefore === 'blocked', 'pre-reload task stays stopped');

  // measured propagation: single appendEvent loop vs batched appendEvents (equivalent event workload)
  const measTmp = trackedTmp('b47-mission-measure').dir;
  const recM = await missionJournal.recordPrompt({ projectRoot: measTmp, sessionKey, text: 'b47 lane4 propagation measurement workload', origin: 'user' });
  must(recM.ok === true, 'measurement mission journaled');
  const N = 24;
  const mintM = await missionGraph.mutateGraph({ projectRoot: measTmp, missionId: recM.missionId }, async (g) => g.addTask({ title: 'lane4 propagation measurement task' }));
  must(mintM.ok === true && mintM.value?.id, 'measurement task minted through the real graph');
  const measTaskId = mintM.value.id;
  const singles = [];
  const tSingles = performance.now();
  for (let i = 0; i < N; i++) {
    const r = await missionStore.appendEvent(measTmp, recM.missionId, { kind: 'task.update', dedupeKey: `single-${i}`, data: { id: measTaskId, patch: { note: `single ${i}` } } });
    singles.push(r.ok === true && r.duplicate !== true);
  }
  const singlesMs = Math.round((performance.now() - tSingles) * 100) / 100;
  const batchInputs = [];
  for (let i = 0; i < N; i++) batchInputs.push({ kind: 'task.update', dedupeKey: `batch-${i}`, data: { id: measTaskId, patch: { note: `batch ${i}` } } });
  const tBatch = performance.now();
  const batched = await missionStore.appendEvents(measTmp, recM.missionId, batchInputs);
  const batchMs = Math.round((performance.now() - tBatch) * 100) / 100;
  must(singles.every(Boolean) && singlesMs > 0, `single-event propagation measured (${singlesMs} ms for ${N} events, all ok)`);
  const batchedCount = Array.isArray(batched.events) ? batched.events.length : batched.events;
  must(batched.ok === true && batchedCount === N && batched.spooled === 0 && batchMs > 0, `batched propagation measured (${batchMs} ms for ${N} events, ${batchedCount} events, none spooled)`);
  const routingDecision = gatesMod.chooseApproach([
    { name: 'single-event-appends', isolatedMs: singlesMs, totalMs: singlesMs, endToEndProof: 'pass' },
    { name: 'batched-appendEvents', isolatedMs: batchMs, totalMs: batchMs, endToEndProof: 'pass' },
  ]);
  must(['single-event-appends', 'batched-appendEvents'].includes(routingDecision.chosen), 'the propagation routing decision is taken from the measured workflow impact');
  must(routingDecision.rows.every((r) => Number.isFinite(r.totalMs) && r.totalMs > 0), 'both propagation options carry measured totals');
  const slowName = singlesMs >= batchMs ? 'single-event-appends' : 'batched-appendEvents';
  must(routingDecision.chosen !== slowName, `the decision picks the measured-faster option (singles ${singlesMs} ms vs batch ${batchMs} ms) and refuses ${slowName}`);

  // checkpoint: the continuation record another authorized session resumes from
  const cp = await missionCheckpoint.writeCheckpoint({ projectRoot: root, missionId: mid, trigger: 'manual', git: { head: gitCommit(), branch: 'b33/int', dirty: false } });
  must(cp && Number.isInteger(cp.seq) && cp.seq >= 1, 'checkpoint written');
  must(cp.objective && cp.objective.promptId === rec.prompt.promptId && cp.objective.text.includes('propagate this objective'), 'checkpoint objective links the journaled prompt');
  must(cp.stop && cp.stop.ownerStop === false && Array.isArray(cp.stop.blockers), 'checkpoint records the stop state');
  must(Array.isArray(cp.pending) && cp.pending.some((p) => p.id === ids.task && p.status === 'blocked'), 'checkpoint pending list carries the stopped task');
  must(cp.facts.some((f) => f.text.includes('verified')), 'checkpoint facts carry the verified acceptance evidence');
  must(cp.git && cp.git.head === gitCommit(), 'checkpoint records the exact revision it was taken at');
  const latest = missionCheckpoint.latestCheckpoint(root, mid);
  must(latest && latest.seq === cp.seq, 'latestCheckpoint returns the written continuation record');
  const released = await missionController.releaseController({ projectRoot: root, missionId: mid, sessionKey });
  must(released.ok === true && released.released === true, 'owner releases the branch lease cleanly');

  return {
    section: 'mission',
    wallMs: Math.round((performance.now() - t0) * 100) / 100,
    missionId: mid,
    missionRoot: root,
    prompt: { promptId: rec.prompt.promptId, textSha16: rec.prompt.textSha256.slice(0, 16), ownerStop: rec.prompt.ownerStop, origin: rec.prompt.origin },
    lease: { ownerGeneration: ownerLease.generation, foreignReason: foreignLease.reason, foreignHolder: foreignLease.holder?.owner ?? null, renewed: renewed.refreshed === true, released: released.released === true },
    graph: { ids, ac1Status: ev1.value.ac1, evidenceCountAfterLate: late.value.after, taskStatusAfterLate: late.value.taskStatus, foreign: foreign.value },
    late: { before: late.value.before, after: late.value.after, ownerStop: late.value.lastRec.ownerStop, producer: late.value.lastRec.producer, envKeys: Object.keys(late.value.lastRec.env ?? {}) },
    preReload: { evCountBefore, statusBefore },
    measure: { n: N, singlesMs, batchMs, chosen: routingDecision.chosen, rows: routingDecision.rows },
    checkpoint: { seq: cp.seq, objective: cp.objective.promptId, stop: cp.stop, pendingBlocked: cp.pending.filter((p) => p.status === 'blocked').map((p) => p.id), gitHead: cp.git?.head },
  };
});

// ---------------------------------------------------------------------------
// pure probe: authenticated approval prompt conciseness under guard requirements
// ---------------------------------------------------------------------------
export function preflightPromptSamples() {
  const route = { intent: { kind: 'feature' }, execution: { mode: 'direct', rigor: 'R2', phase: 'plan', riskFloor: { floor: 'normal' } }, capabilityPolicy: { required: ['edit'], recommended: ['test'] }, evidence: { riskSignals: [] } };
  const hrRoute = { intent: { kind: 'feature' }, execution: { mode: 'direct', rigor: 'R3', phase: 'plan', riskFloor: { floor: 'high-risk' } }, capabilityPolicy: { required: ['edit'], recommended: ['test'] }, evidence: { riskSignals: ['risky-path'] } };
  const hostCaps = { lanes: ['direct', 'delegate'], modelRoles: [], modelEfforts: {}, verificationDepths: ['sanity', 'targeted', 'impact', 'full'], capabilities: ['edit', 'test'], fingerprint: 'host-fp-prompt' };
  const normal = preflightMod.buildPreflightBatch({ route, hostCapabilities: hostCaps, config: {} });
  const highRisk = preflightMod.buildPreflightBatch({ route: hrRoute, hostCapabilities: hostCaps, config: {} });
  const sample = (b) => b.batch.questions.map((q) => ({ decisionKey: q.decisionKey, instructionLen: (q.instruction ?? '').length, instructionBytes: Buffer.byteLength(q.instruction ?? '', 'utf8'), candidateCount: (q.candidates ?? []).length }));
  return { normal: sample(normal), highRisk: sample(highRisk) };
}

// ---------------------------------------------------------------------------
// ready-condition derivation (observable policy / source / execution state only)
// ---------------------------------------------------------------------------
export function deriveReadyCondition({ corpusExists, corpusParsed, policyResolved, childExit, reportComplete, shaMatchesHead }) {
  const sources = { corpusExists: Boolean(corpusExists), corpusParsed: Boolean(corpusParsed) };
  const policy = { policyResolved: Boolean(policyResolved) };
  const execution = { childExit: childExit === 0, reportComplete: Boolean(reportComplete), shaMatchesHead: Boolean(shaMatchesHead) };
  const ready = sources.corpusExists && sources.corpusParsed && policy.policyResolved && execution.childExit && execution.reportComplete && execution.shaMatchesHead;
  return { ready, sources, policy, execution };
}

export function currentImplementationFingerprints() {
  const keys = ['runtimeDecide', 'shadow', 'lease', 'preflight', 'statePacket', 'accept', 'client', 'cliCommand'];
  return Object.fromEntries(keys.map((k) => [k, sha256FileSync(SEAM[k])]));
}
