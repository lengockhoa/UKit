// Release-flow measured comparison (batch-35 lane 3, V5-11:040 audited cure). A real
// release-flow consumer that measures resource usage and repeated work through the claim gates
// in scripts/bench/speed-compare.mjs and records the result into a comparisonRecord-compatible
// artifact. Repo-only instrument (the pack budget does not honestly allow shipping it: the
// comparator reinclusion already consumes the wave's headroom).
//
// The release-flow-shaped workload — over the REAL repo release artifacts, no fixtures:
//   1. publish-decision-record  — the real .ukit/storage/release-guard/publish-<version>.json
//      (schema ukit-release-publish-decision/1): schema, version, dryRun, verified.result.
//   2. review-receipt           — the real .ukit/storage/release/review-<version>.json (schema
//      ukit-release-review-receipt/1): schema, verdict.
//   3. trace-ledger-summary     — every docs/release/v5-trace/V5-*.json ledger, requirements
//      counted by status (the trace-master summary shape).
//
// Two flows over the IDENTICAL workload and checks:
//   baseline (per-check re-read) — every check independently re-reads and re-parses the
//     artifacts it needs, and the ledger summary re-reads every ledger file once per status
//     class: the redundant re-reads/re-parses are real and counted by the flow itself.
//   candidate (single-pass)      — every artifact read + parsed exactly once, the checks served
//     from the parsed objects.
//
// Observable acceptance: both flows must produce the identical summary (JSON equality) —
// per-check re-reading computes the same release-closure state as the single pass. Each sample
// runs in its own child process (per-side resource isolation: a process-lifetime maxRSS cannot
// be split between two sides of one process); the child counts its own reads/parses and reports
// process.resourceUsage(), the parent measures the wall time around the child. The three claim
// gates (speedClaim + resourceClaim + repeatedWorkClaim) compose into the real comparisonRecord.
// Every number comes from the real run — no hardcoded values; verdicts follow the recorded data.
//
// Usage: node scripts/bench/release-flow-measure.mjs [--samples N] [--out <file>]
//        (internal: --child --side baseline|candidate runs one sample in the measured process)
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  baselineRecord, comparisonRecord, fairComparison, repeatedWorkClaim, repeatedWorkRecord,
  resourceClaim, speedClaim,
} from './speed-compare.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CHECK = 'release-closure-summary-equivalence';
const STATUS_CLASSES = ['done', 'partial', 'open', 'na'];
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

const artifacts = () => {
  const guardDir = path.join(ROOT, '.ukit/storage/release-guard');
  // The workload binds to the newest COMPLETE real release pair on disk: the current package.json
  // version only has a publish decision AFTER it publishes, so pre-publish runs (this batch's own
  // release gate) measure the newest recorded real release; dry-run decision records
  // (dryRun:true) are never measured. The version the summary reports is the record's own
  // version — never assumed from package.json.
  let best = null;
  for (const f of fs.readdirSync(guardDir).filter((f) => /^publish-.+\.json$/.test(f))) {
    try {
      const d = JSON.parse(fs.readFileSync(path.join(guardDir, f), 'utf8'));
      if (d?.version && d?.decidedAt && d?.dryRun === false && (!best || String(d.decidedAt) > String(best.decidedAt))) {
        best = { version: d.version, decidedAt: String(d.decidedAt) };
      }
    } catch { /* unreadable record — skip it */ }
  }
  const version = best?.version ?? VERSION;
  return {
    publishDecision: path.join(guardDir, `publish-${version}.json`),
    reviewReceipt: path.join(ROOT, '.ukit/storage/release', `review-${version}.json`),
    ledgerDir: path.join(ROOT, 'docs/release/v5-trace'),
  };
};

// One full run of a release flow. `perCheckReRead` selects the baseline flow (every check
// independently re-reads + re-parses what it needs; the ledger summary re-reads every ledger once
// per status class) vs the candidate flow (single pass). Returns the computed summary and the
// flow's own read/parse counters — the repeated-work observations.
function buildSummary(art, { perCheckReRead }) {
  const counts = { reads: 0, parses: 0 };
  const readJson = (file) => {
    counts.reads += 1;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    counts.parses += 1;
    return parsed;
  };
  const decision = perCheckReRead
    ? {
        schema: readJson(art.publishDecision).schema,
        version: readJson(art.publishDecision).version,
        dryRun: readJson(art.publishDecision).dryRun,
        verifiedResult: readJson(art.publishDecision).verified?.result ?? null,
      }
    : (() => { const d = readJson(art.publishDecision); return { schema: d.schema, version: d.version, dryRun: d.dryRun, verifiedResult: d.verified?.result ?? null }; })();
  const review = perCheckReRead
    ? { schema: readJson(art.reviewReceipt).schema, verdict: readJson(art.reviewReceipt).verdict }
    : (() => { const r = readJson(art.reviewReceipt); return { schema: r.schema, verdict: r.verdict }; })();
  const ledgers = fs.readdirSync(art.ledgerDir).filter((f) => /^V5-\d+\.json$/.test(f)).sort();
  const perFile = {};
  for (const f of ledgers) {
    const totals = Object.fromEntries(STATUS_CLASSES.map((s) => [s, 0]));
    for (const cls of (perCheckReRead ? STATUS_CLASSES : [null])) {
      const rows = readJson(path.join(art.ledgerDir, f)).requirements ?? [];
      for (const r of rows) if (cls === null || r.status === cls) totals[r.status] = (totals[r.status] ?? 0) + 1;
    }
    perFile[f] = totals;
  }
  const totals = Object.fromEntries(STATUS_CLASSES.map((s) => [s, Object.values(perFile).reduce((sum, c) => sum + (c[s] ?? 0), 0)]));
  return { summary: { publishDecision: decision, review, ledger: { files: ledgers.length, perFile, totals } }, counts, ledgers: ledgers.length };
}

// Child mode: one sample of one side, in the measured side's own process.
const isChild = process.argv.includes('--child');
if (isChild) {
  const side = process.argv[process.argv.indexOf('--side') + 1];
  if (side !== 'baseline' && side !== 'candidate') throw new Error(`--side must be baseline|candidate, got ${side}`);
  const t0 = performance.now();
  const out = buildSummary(artifacts(), { perCheckReRead: side === 'baseline' });
  process.stdout.write(JSON.stringify({ side, summary: out.summary, counts: out.counts, ledgers: out.ledgers, childElapsedMs: performance.now() - t0, resourceUsage: process.resourceUsage() }));
}

export async function measure({ samples = 3 } = {}) {
  const art = artifacts();
  for (const f of [art.publishDecision, art.reviewReceipt]) if (!fs.existsSync(f)) throw new Error(`release artifact missing: ${f} — the release-flow workload needs the real recorded release`);
  const ledgerFiles = fs.readdirSync(art.ledgerDir).filter((f) => /^V5-\d+\.json$/.test(f));
  if (ledgerFiles.length === 0) throw new Error('no trace ledgers found in docs/release/v5-trace');

  const flowPath = path.resolve(import.meta.dirname, 'release-flow-measure.mjs');
  const run = (side) => {
    const r = spawnSync(process.execPath, [flowPath, '--child', '--side', side], {
      cwd: ROOT, env: { ...process.env }, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
    });
    if (r.status !== 0 || !r.stdout) throw new Error(`the release-flow child failed (${side}): ${String(r.stderr).slice(-400)}`);
    const out = JSON.parse(r.stdout);
    if (!out || !out.resourceUsage || !out.summary || !out.counts) throw new Error('the release-flow child recorded no summary/counts/resource usage');
    return out;
  };

  const host = { platform: process.platform, arch: process.arch, node: process.version };
  const samplesMs = { baseline: [], candidate: [] };
  const details = { baseline: [], candidate: [] };
  let acceptance = null;
  for (let i = 1; i <= samples; i++) {
    for (const side of ['baseline', 'candidate']) {
      const t0 = performance.now();
      const child = run(side);
      samplesMs[side].push(performance.now() - t0);
      details[side].push(child);
    }
    const eq = JSON.stringify(details.baseline.at(-1).summary) === JSON.stringify(details.candidate.at(-1).summary);
    if (!eq) throw new Error('the two release flows did not compute the same release-closure summary — acceptance refused');
    acceptance = { check: CHECK, equal: true, ledgerFiles: ledgerFiles.length };
  }

  const medianChild = (side) => {
    const order = details[side].map((c, i) => [c, i]).sort((a, b) => a[0].childElapsedMs - b[0].childElapsedMs);
    return order[Math.floor(order.length / 2)][0];
  };
  const med = { baseline: medianChild('baseline'), candidate: medianChild('candidate') };

  const candidateFp = createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'scripts/bench/speed-compare.mjs'))).digest('hex');
  const commit = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 30_000 }).stdout.trim();
  const workload = {
    command: `release-closure verification reads over the real ${VERSION} release artifacts: publish decision record + review receipt + trace-ledger status summary (per-check re-read vs single-pass, one child process per sample)`,
    testScope: `docs/release/v5-trace (V5-*.json ledgers) + .ukit/storage release records for ${VERSION}`,
    inputFixture: `real repo release artifacts: publish-${VERSION}.json, review-${VERSION}.json, ${ledgerFiles.length} V5-*.json ledgers`,
    outputObligations: [
      'identical release-closure summary on both flows (publish decision fields, review verdict, ledger status totals)',
      'elapsed time recorded per side from real samples',
      'resource usage captured per side via process.resourceUsage() in the sample child process',
      'repeated work counted per side by the flow itself (artifact re-reads and re-parses)',
    ],
  };
  const rec = (side) => baselineRecord({
    workload: { ...workload },
    selectedChecks: [CHECK],
    acceptedEvidence: [{ check: CHECK, ref: 'scripts/bench/release-flow-measure.mjs' }],
    provenance: { commit, candidate: candidateFp },
    cacheState: 'warm',
    host,
    config: { version: VERSION, flows: 'per-check re-read (baseline) vs single-pass (candidate)' },
    samplesMs: samplesMs[side],
    operationRef: `op:release-flow-${side}`,
  });
  const baselineRec = rec('baseline');
  const candidateRec = rec('candidate');
  const fair = fairComparison(baselineRec, candidateRec);
  if (!fair.fair) throw new Error(`comparison not fair: ${fair.reasons.join('; ')}`);
  const claim = speedClaim({ claim: 'the single-pass release flow is not slower than the per-check re-read flow at the same workload', baseline: baselineRec, candidate: candidateRec });
  if (claim.status !== 'measured') throw new Error(`elapsed-time gate not measured: ${claim.prerequisite}`);

  const workOf = (side) => repeatedWorkRecord({ counts: med[side].counts, operationRef: `op:release-flow-${side}` });
  const workResult = repeatedWorkClaim({ claim: 'the single-pass release flow re-reads and re-parses no more artifacts than the per-check re-read flow', baseline: workOf('baseline'), candidate: workOf('candidate') });
  if (workResult.status !== 'measured') throw new Error(`repeated-work gate not measured: ${workResult.prerequisite}`);

  const resourceOf = (side) => ({
    kind: 'resource-usage',
    peakRssBytes: med[side].resourceUsage.maxRSS * 1024,
    cpuUserMs: med[side].resourceUsage.userCPUTime / 1000,
    cpuSystemMs: med[side].resourceUsage.systemCPUTime / 1000,
    operationRef: `op:release-flow-${side}`,
  });
  const resourceResult = resourceClaim({ claim: 'the single-pass release flow consumes no more peak RSS / CPU time than the per-check re-read flow', baseline: resourceOf('baseline'), candidate: resourceOf('candidate') });
  if (resourceResult.status !== 'measured') throw new Error(`resource-usage gate not measured: ${resourceResult.prerequisite}`);

  const record = comparisonRecord({ time: claim, resource: resourceResult, repeatedWork: workResult });
  if (!record.complete) throw new Error(`comparison record incomplete: ${JSON.stringify(record.gates)}`);

  return {
    kind: 'measured-comparison-record',
    generator: 'scripts/bench/release-flow-measure.mjs',
    version: VERSION,
    workload,
    host,
    sides: { baseline: 'per-check re-read (every check re-reads its artifacts; the ledger summary re-reads every ledger once per status class)', candidate: 'single-pass (every artifact read + parsed exactly once)' },
    samplesMs,
    decision: claim.result.verdict,
    resource: { baseline: resourceOf('baseline'), candidate: resourceOf('candidate') },
    repeatedWork: { baseline: workOf('baseline'), candidate: workOf('candidate') },
    summary: med.candidate.summary,
    contextVolume: { ledgerFiles: ledgerFiles.length, ledgerBytes: ledgerFiles.reduce((s, f) => s + fs.statSync(path.join(art.ledgerDir, f)).size, 0) },
    acceptance,
    record,
  };
}

// Main mode: only when executed directly (never when the tests import measure()).
import { fileURLToPath } from 'node:url';
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain && !isChild) {
  const argv = process.argv.slice(2);
  const samples = Math.max(1, Number(argv[argv.indexOf('--samples') + 1]) || 3);
  const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : null;
  const record = await measure({ samples });
  const text = JSON.stringify(record, null, 2);
  if (out) { fs.writeFileSync(out, text); console.error(`wrote ${out}`); }
  else console.log(text);
}
