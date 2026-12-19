// @test-size small
// Shared helpers for the batch-34 measured-comparison lane (Lane M, families 040 + 457 + 456).
// Mirrors the batch-33 lane-M helper shape (tests/trace/b33/m-measured-helpers.mjs — reused by
// pattern, not edited): ledger row lookup over docs/release/v5-trace/V5-xx.json, sha16 over the
// whitespace-normalized master sentence, flip-safe gap ties, mechanical ref resolution, and ONE
// memoized real drive shared by the family driving test (m-measured-records.test.js) and the
// per-row evidence cases (m-measured-rows-a/b/c.test.js).
//
// The real drive: baseline vs candidate at an equivalent workload over the REAL tracked repo tree.
// Both sides run the real buildCodeIndex (template_project/.claude/ukit/index/lib/index-core.mjs)
// — the baseline refreshes with no hint (full rescan: every code file re-read and digest-checked),
// the candidate refreshes with a changed-file hint (everything outside the hint set is carried
// verbatim). Each measured sample is one refresh of the same fixture copy after the same appended
// change, run in its own child process (per-side resource isolation: process-lifetime maxRSS cannot
// be split between two sides of one process), with the parent measuring the wall time around the
// child. The comparison is recorded through the real scripts/bench/speed-compare.mjs harness
// including the batch-34 claim gates (speedClaim + resourceClaim + repeatedWorkClaim composed into
// comparisonRecord). Every number comes from the real run — no hardcoded ms anywhere; the tests
// assert structural properties (finiteness, non-negativity, counter identities, artifact
// equivalence), never speed values.
//
// Closure bar (batch 34, measured-comparison lane): a row's driving evidence must drive a REAL
// entry point (here: the real index-core buildCodeIndex + the real speed-compare harness; the
// child driver is a parameterless-by-side driver that imports and runs the real index code — both
// sides execute the identical driver), assert EVERY clause of the exact master sentence, and record
// a per-row basis. Row closure itself happens ONLY later via the auditor-gated apply script —
// this lane produces the evidence, it does not flip the ledger.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect } from 'vitest';
import {
  baselineRecord, captureResource, comparisonRecord, fairComparison, repeatedWorkClaim,
  repeatedWorkRecord, resourceClaim, resourceRecord, speedClaim,
} from '../../../scripts/bench/speed-compare.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const DRIVING = 'tests/trace/b34/m-measured-records.test.js';
export const ROWS_FILE = {
  '040': 'tests/trace/b34/m-measured-rows-a.test.js',
  '457': 'tests/trace/b34/m-measured-rows-b.test.js',
  '456': 'tests/trace/b34/m-measured-rows-c.test.js',
};

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The three measured-comparison family master sentences, identical in every pooled workstream's
// master capture; the 16-hex sha256 prefix is what the ledger records per row.
export const MEASURED_SENTENCES = {
  '040': 'Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim.',
  '457': 'Compare baseline and candidate at equivalent workload, observable acceptance, and required check scope.',
  '456': 'Measure time, resource effects, context volume, or duplicate work when relevant to this change.',
};

// The lane-M candidate set (32 rows, per b34-pool.json poolable lists): workstream x family.
export const FAMILIES = {
  '040': ['V5-01', 'V5-03', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-14', 'V5-15', 'V5-17', 'V5-18', 'V5-19'],
  '457': ['V5-02', 'V5-03', 'V5-04', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-14', 'V5-15', 'V5-17'],
  '456': ['V5-04', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-14', 'V5-15', 'V5-17'],
};

export const ROWS = Object.entries(FAMILIES).flatMap(([id, wsList]) => wsList.map((w) => ({ item: `${w}:${id}`, ws: w, id })));

// Flip-safe gap ties: per row, the exact fragment of the row's OWN recorded ledger gap text that
// names the proof shape the shared real drive records for it. Asserted ONLY while the row is still
// partial — once the auditor-gated apply script flips the row, the tie is carried by the committed
// closure record, never by stale gap text. Every fragment below was verified against the current
// ledger gap text (and the driving test asserts the containment mechanically).
export const GAP_TIE = {
  '040': {
    'V5-01': 'no recorded evidence artifact yet',
    'V5-03': 'no comparable before/after workload for decision-driven work',
    'V5-05': 'no recorded evidence artifact yet',
    'V5-06': 'Recorded baseline (failure reproduction or timing/resource measurement).',
    'V5-07': 'no baseline of elapsed time or repeated work for sol-review is captured or compared',
    'V5-08': 'No baseline of resume time, resource usage or repeated work exists',
    'V5-09': 'no comparable baseline measurement of elapsed time/resource/repeated work for STOP handling exists',
    'V5-10': 'no elapsed-time baseline for closure verification',
    'V5-11': 'resource-usage claim and a repeated-work claim have no comparable-baseline gate in scripts/bench/speed-compare.mjs',
    'V5-14': 'Recorded baseline (failure reproduction or timing/resource measurement).',
    'V5-15': 'Recorded baseline (failure reproduction or timing/resource measurement).',
    'V5-17': 'no pre-change baseline comparison artifact',
    'V5-18': 'stored baseline output (failure/gap or timing) linked to the task record',
    'V5-19': 'stored baseline output (failure/gap or timing) linked to the task record',
  },
  '457': {
    'V5-02': 'no recorded evidence artifact yet',
    'V5-03': 'no baseline vs candidate comparison at equivalent workload',
    'V5-04': 'no recorded evidence artifact yet',
    'V5-07': 'No baseline-versus-candidate comparison at equivalent workload',
    'V5-08': 'No baseline-versus-candidate comparison at equivalent workload',
    'V5-09': 'no baseline-vs-candidate comparison at equivalent workload for STOP guards',
    'V5-10': 'no baseline versus candidate comparison for closure verification',
    'V5-14': 'no measured before/after run at equivalent workload',
    'V5-15': 'no measured before/after run at equivalent workload',
    'V5-17': 'comparison record (baseline vs candidate / intended vs observed) at equivalent workload',
  },
  '456': {
    'V5-04': 'no recorded evidence artifact yet',
    'V5-07': 'no measurement of resource, context volume or duplicate work',
    'V5-08': 'No measurement of time, resource, context volume or duplicate work for recovery',
    'V5-09': 'no measurement of STOP-guard time/resource effect',
    'V5-10': 'no measurement for closure checks',
    'V5-14': 'no measured before/after run at equivalent workload',
    'V5-15': 'no measured before/after run at equivalent workload',
    'V5-17': 'measurement record of time/resource/context effects',
  },
};

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  expect(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`).toBeTruthy();
  return req;
};

// Flip-safe gap tie: assert the fragment against the row's own gap ONLY while the row is partial;
// a flipped row ('done', gap cleared) carries its tie in the committed closure record instead.
export const expectGapTie = (ws, id, fragment, label) => {
  const row = ledgerRow(ws, id);
  if (row.status === 'partial') expect(row.gap, label).toContain(fragment);
  else expect(row.status, `${label} — row already flipped, tie carried by the closure record`).toBe('done');
};

// Every cited ref must be a TRACKED repo path that exists. Mechanical, mirrors the b33 walk.
const trackedFiles = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
export const refResolves = (refStr) => {
  const p = String(refStr).replace(/^test:/, '');
  const hashIdx = p.indexOf('#');
  const filePart = hashIdx >= 0 ? p.slice(0, hashIdx) : p;
  return trackedFiles.has(filePart) && fs.existsSync(path.join(ROOT, filePart));
};

// A cited it() title must exist in the cited file (single- or double-quoted title only; the lane
// never writes backtick titles, so a template-literal title in a cited file is cite-breaking drift).
export const itTitleExists = (file, title) => {
  const src = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const esc = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\bit\\((['"])${esc}\\1`).test(src);
};

const medianOf = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };

// ---------------------------------------------------------------------------
// The real measured drive (memoized per process; shared by the driving test and the rows files).
//
// Workload (identical for both sides): one real buildCodeIndex refresh of the same tracked-repo
// fixture copy after the same appended change. Baseline approach = refresh with NO hint (the
// builder re-reads and digest-checks every code file — its own summary's reuseBasis names
// 'file-digest-unchanged'); candidate approach = refresh WITH a changed-file hint (the builder
// carries every file outside the hint set verbatim — reuseBasis names 'outside-hint-set').
// Equivalent workload: same fixture tree, same appended line, same refresh operation, same
// measurable boundary (one child process per sample, parent-measured wall time around it).
// Observable acceptance: after each side's refresh, the three semantic index artifacts
// (imports.json, symbols.json, tests-map.json) carry identical items on both sides — the
// incremental output is equivalent to the full-rescan output. Required check scope: the selected
// check 'index-refresh-artifact-equivalence' with the accepted-evidence gate of the harness.
// ---------------------------------------------------------------------------
const WORKLOAD = {
  command: 'buildCodeIndex refresh (real template_project/.claude/ukit/index/lib/index-core.mjs) of the touched tracked-repo fixture: no-hint full rescan (baseline) vs changed-files-hint incremental refresh (candidate), one child process per sample',
  testScope: 'template_project/.claude/ukit/index (real tracked repo tree copied into a temp fixture)',
  inputFixture: 'full tracked repo tree copied from git ls-files into a temp dir; one real code file appended one unique line per sample (identical line on both sides)',
  outputObligations: [
    'equivalent index artifacts on both sides after the same change (imports.json, symbols.json, tests-map.json items equal)',
    'elapsed time recorded per side from real samples',
    'resource usage captured per side via process.resourceUsage() in the sample child process',
    'repeated work counted per side from the builder summary (redundant file re-reads, parsed code files)',
  ],
};
const TOUCHED_FILE = 'scripts/bench/speed-compare.mjs';
const CHECK = 'index-refresh-artifact-equivalence';
const SAMPLES = 3;

// The child driver: BOTH sides execute this identical script (side selected only by env) — it
// imports and runs the REAL buildCodeIndex and reports its own summary + process.resourceUsage().
// It is a measurement driver, not a stub of the tested code: the tested entry points are the real
// index-core builder and the real speed-compare harness.
const childDriver = (indexCoreUrl) => `
(async () => {
  const { buildCodeIndex } = await import(${JSON.stringify(indexCoreUrl)});
  const root = process.env.B34_ROOT;
  const args = { rootDir: root, deadlineMs: 180000 };
  if (process.env.B34_HINT) args.changedFiles = [process.env.B34_HINT];
  const t0 = performance.now();
  const s = await buildCodeIndex(args);
  const childElapsedMs = performance.now() - t0;
  process.stdout.write(JSON.stringify({
    childElapsedMs,
    summary: { mode: s.mode, parsedCodeFileCount: s.parsedCodeFileCount, reusedCodeFileCount: s.reusedCodeFileCount, reuseBasis: s.reuseBasis ?? null, fileCount: s.fileCount, symbolCount: s.symbolCount, importCount: s.importCount, testsMapCount: s.testsMapCount },
    resourceUsage: process.resourceUsage(),
  }));
})().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });
`;

const INDEX_CORE_URL = new URL('../../../template_project/.claude/ukit/index/lib/index-core.mjs', import.meta.url).href;

const runChild = (root, mode, hint) => {
  const env = { ...process.env, B34_ROOT: root };
  if (mode === 'hinted') env.B34_HINT = hint;
  const r = spawnSync(process.execPath, ['-e', childDriver(INDEX_CORE_URL)], {
    cwd: ROOT, env, encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the measured child failed (${r.status}): ${String(r.stderr).slice(-400)}`);
  const out = JSON.parse(r.stdout);
  if (!out || !out.resourceUsage || !out.summary) throw new Error('the measured child recorded no resource usage / summary');
  return out;
};

// Node reports ru.maxRSS in kilobytes; the gate wants bytes (mirrors captureResource's
// normalization so the child-side and gate-side units agree).
const resourceOf = (child, operationRef) => resourceRecord({
  peakRssBytes: child.resourceUsage.maxRSS * 1024,
  cpuUserMs: child.resourceUsage.userCPUTime / 1000,
  cpuSystemMs: child.resourceUsage.systemCPUTime / 1000,
  operationRef,
});

const statSize = (p) => { try { return fs.statSync(p).size; } catch { return 0; } };
const artifactBytesOf = (root) => ['meta.json', 'files.json', 'symbols.json', 'imports.json', 'calls.json', 'tests-map.json', 'hotspots.json', 'archetypes.json', 'relations.json', 'analogs.json'].reduce((s, n) => s + statSize(path.join(root, '.cache', 'index', n)), 0);
const itemsOf = (root, name) => { try { return JSON.parse(fs.readFileSync(path.join(root, '.cache', 'index', name), 'utf8')).items ?? []; } catch { return null; } };
const canonSorted = (items) => JSON.stringify((items ?? []).map((x) => JSON.stringify(x)).sort());

let drivePromise = null;
export const measuredDrive = () => {
  if (!drivePromise) drivePromise = runMeasuredDrive().catch((e) => { drivePromise = null; throw e; });
  return drivePromise;
};
export const measuredComparisonContent = async () => (await measuredDrive()).content;

async function runMeasuredDrive() {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b34-m-idx-'));
  try {
    // copy the tracked repo tree (existence-filtered: concurrent lanes may add/remove files) into
    // the two side fixtures — the b33 real-repo generation pattern
    const rels = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT }).toString().split('\0').filter(Boolean);
    const dirs = { baseline: path.join(baseDir, 'baseline'), candidate: path.join(baseDir, 'candidate') };
    for (const dir of Object.values(dirs)) {
      fs.mkdirSync(dir, { recursive: true });
      for (const rel of rels) {
        const src = path.join(ROOT, rel);
        if (!fs.existsSync(src)) continue;
        const dst = path.join(dir, rel);
        fs.mkdirSync(path.dirname(dst), { recursive: true });
        fs.copyFileSync(src, dst);
      }
    }
    // candidate setup (NOT measured): the hinted incremental refresh requires a current index
    const setup = runChild(dirs.candidate, 'full', null);
    if (setup.summary.mode !== 'full' || setup.summary.reusedCodeFileCount !== 0) throw new Error('the candidate fixture setup was not a cold full build');

    const host = { platform: process.platform, arch: process.arch, node: process.version, osRelease: os.release(), cpus: os.cpus().length };
    const inputFixtureBytes = rels.reduce((s, rel) => s + statSize(path.join(ROOT, rel)), 0);
    const samples = { baseline: [], candidate: [] };
    const details = { baseline: [], candidate: [] };
    let acceptance = null;

    for (let i = 1; i <= SAMPLES; i++) {
      const line = `\n// b34 measured lane sample ${i} (same line appended to both side fixtures)\n`;
      for (const dir of Object.values(dirs)) fs.appendFileSync(path.join(dir, TOUCHED_FILE), line);
      for (const side of ['baseline', 'candidate']) {
        const t0 = performance.now();
        const child = side === 'baseline'
          ? runChild(dirs.baseline, 'full', null)
          : runChild(dirs.candidate, 'hinted', TOUCHED_FILE);
        const wallMs = performance.now() - t0;
        samples[side].push(wallMs);
        details[side].push({ child, wallMs });
      }
      // observable acceptance: equivalent index artifacts on both sides after the same change
      const eq = ['imports.json', 'symbols.json', 'tests-map.json'].map((name) => {
        const a = itemsOf(dirs.baseline, name);
        const b = itemsOf(dirs.candidate, name);
        return { name, equal: a !== null && b !== null && canonSorted(a) === canonSorted(b), items: b?.length ?? 0 };
      });
      if (!eq.every((x) => x.equal)) throw new Error(`the sides' index artifacts are not equivalent after the same change: ${JSON.stringify(eq)}`);
      acceptance = eq;
    }

    // the deterministic per-side content comes from the median-elapsed sample of that side
    const medianSide = (side) => {
      const order = [...details[side]].sort((a, b) => a.wallMs - b.wallMs);
      return order[Math.floor(order.length / 2)];
    };
    const med = { baseline: medianSide('baseline'), candidate: medianSide('candidate') };
    const medIndex = (side) => details[side].indexOf(med[side]);

    // repeated work per side, from the real builder summary. The counter semantics are proven by
    // the builder's OWN reuseBasis: reuse basis 'file-digest-unchanged' = every reused file was
    // re-read from disk for a digest check (that is what the digest check is); reuse basis
    // 'outside-hint-set' = files outside the hint set were carried verbatim (no read). The same
    // counter keys are recorded on both sides; the driving test asserts the basis strings.
    const redundantReReads = (d) => (String(d.child.summary.reuseBasis).includes('file-digest-unchanged') ? d.child.summary.reusedCodeFileCount : 0);
    const opRef = (side) => `op:${side}-refresh-warm-sample-${medIndex(side) + 1}`;
    const workOf = (side) => {
      const d = med[side];
      return repeatedWorkRecord({
        counts: {
          codeFilesParsed: d.child.summary.parsedCodeFileCount,
          redundantFileReReads: redundantReReads(d),
          indexRescans: d.child.summary.mode === 'full' ? 1 : 0,
        },
        operationRef: opRef(side),
      });
    };
    const work = { baseline: workOf('baseline'), candidate: workOf('candidate') };

    // resource usage per side from the median sample's own child process (per-side isolation)
    const resource = {
      baseline: resourceOf(med.baseline.child, opRef('baseline')),
      candidate: resourceOf(med.candidate.child, opRef('candidate')),
    };
    // gate-level cross-check of the same records (mirrors the gates' own capture path)
    const gateResource = {
      baseline: captureResource(opRef('baseline'), { resourceUsage: med.baseline.child.resourceUsage }),
      candidate: captureResource(opRef('candidate'), { resourceUsage: med.candidate.child.resourceUsage }),
    };

    // the comparison records, built from the real samples by the established harness. Both sides
    // run the same builder implementation, so the candidate fingerprint is the sha256 of the real
    // index-core module (the compared approaches are the refresh strategies, not code variants).
    const candidateFp = createHash('sha256').update(fs.readFileSync(path.join(ROOT, 'template_project/.claude/ukit/index/lib/index-core.mjs'))).digest('hex');
    const rec = (side) => baselineRecord({
      workload: { ...WORKLOAD },
      selectedChecks: [CHECK],
      acceptedEvidence: [{ check: CHECK, ref: `test:${DRIVING}` }],
      provenance: { commit: execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), candidate: candidateFp },
      cacheState: 'warm',
      host: { ...host },
      config: { indexSchema: 14, fixtureCopy: 'temp-dir tracked-tree copy, one appended line per sample on both sides' },
      samplesMs: samples[side],
      operationRef: `op:${side}-refresh-warm`,
    });
    const baselineRec = rec('baseline');
    const candidateRec = rec('candidate');
    const fair = fairComparison(baselineRec, candidateRec);
    if (!fair.fair) throw new Error(`comparison not fair: ${fair.reasons.join('; ')}`);
    const claim = speedClaim({ claim: 'the hinted incremental refresh is faster than the no-hint full rescan', baseline: baselineRec, candidate: candidateRec });
    if (claim.status !== 'measured') throw new Error(`comparison not measured: ${claim.prerequisite}`);

    // the three claim gates composed into the real comparison output record
    const resourceResult = resourceClaim({ claim: 'the candidate consumes no more peak RSS / CPU time than the baseline at the same workload', baseline: gateResource.baseline, candidate: gateResource.candidate });
    const workResult = repeatedWorkClaim({ claim: 'the candidate does no more duplicate work than the baseline at the same workload', baseline: work.baseline, candidate: work.candidate });
    const record = comparisonRecord({ time: claim, resource: resourceResult, repeatedWork: workResult });
    if (!record.complete) throw new Error(`comparison record incomplete: ${JSON.stringify(record.gates)}`);

    // context volume (family 456 clause): the fixture's input context and the per-side parsed and
    // generated bytes, all measured by stat over the real fixture
    const contextVolume = {
      inputFixtureBytes,
      touchedFileBytes: statSize(path.join(dirs.candidate, TOUCHED_FILE)),
      parsedBytes: { baseline: statSize(path.join(dirs.baseline, TOUCHED_FILE)), candidate: statSize(path.join(dirs.candidate, TOUCHED_FILE)) },
      generatedIndexBytes: { baseline: artifactBytesOf(dirs.baseline), candidate: artifactBytesOf(dirs.candidate) },
    };

    const content = {
      kind: 'measured-comparison-record',
      workload: { ...WORKLOAD },
      sides: {
        baseline: 'no-hint buildCodeIndex refresh (full rescan; every code file re-read and digest-checked — the builder summary names file-digest-unchanged)',
        candidate: 'changed-files-hint buildCodeIndex refresh (files outside the hint set carried verbatim — the builder summary names outside-hint-set)',
      },
      host,
      indexSchema: 14,
      fixture: { trackedFiles: rels.length, codeFiles: setup.summary.fileCount, touchedFile: TOUCHED_FILE },
      samplesMs: { baseline: samples.baseline, candidate: samples.candidate },
      totalsMs: { baseline: medianOf(samples.baseline), candidate: medianOf(samples.candidate) },
      decision: claim.result.verdict,
      resource: { baseline: resource.baseline, candidate: resource.candidate },
      repeatedWork: { baseline: work.baseline, candidate: work.candidate },
      contextVolume,
      acceptance: { artifacts: acceptance, selectedCheck: CHECK },
      record,
    };

    // teeth over the SAME harness: acceptance gate, workload comparability, check scope, and the
    // two new claim gates refusing an unmeasured side
    const noEvidenceTooth = speedClaim({
      claim: 'x', baseline: baselineRec,
      candidate: baselineRecord({ workload: { ...WORKLOAD }, selectedChecks: [CHECK], acceptedEvidence: [{ check: CHECK, ref: `test:${DRIVING}`, ok: false }], provenance: candidateRec.provenance, cacheState: 'warm', host, config: { indexSchema: 14, fixtureCopy: 'temp-dir tracked-tree copy, one appended line per sample on both sides' }, samplesMs: samples.candidate, operationRef: 'op:candidate-refresh-warm' }),
    });
    const workloadTooth = fairComparison(baselineRec, baselineRecord({ ...candidateRec, workload: { ...WORKLOAD, inputFixture: 'a different fixture' } }));
    const scopeTooth = fairComparison(baselineRec, baselineRecord({ ...candidateRec, selectedChecks: [CHECK, 'extra-check'] }));
    const missingResourceTooth = resourceClaim({ claim: 'x', baseline: gateResource.baseline, candidate: null });
    const mismatchedWorkTooth = repeatedWorkClaim({ claim: 'x', baseline: work.baseline, candidate: repeatedWorkRecord({ counts: { codeFilesParsed: 1 }, operationRef: 'op:other-counters' }) });

    return {
      content,
      drive: {
        samples, details: {
          baseline: details.baseline.map((d) => ({ wallMs: d.wallMs, childElapsedMs: d.child.childElapsedMs, summary: d.child.summary })),
          candidate: details.candidate.map((d) => ({ wallMs: d.wallMs, childElapsedMs: d.child.childElapsedMs, summary: d.child.summary })),
        },
        medIndex: { baseline: medIndex('baseline'), candidate: medIndex('candidate') },
        setup: setup.summary,
        fixtureDirsInTemp: baseDir.startsWith(os.tmpdir()),
      },
      teeth: { noEvidenceTooth, workloadTooth, scopeTooth, missingResourceTooth, mismatchedWorkTooth },
    };
  } finally {
    fs.rmSync(baseDir, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Per-row clause coverage (closure bar: EVERY clause of the exact master sentence, per family).
// `content` is the shared real drive's measured content; the assertions are structural — never
// hardcoded speed values.
// ---------------------------------------------------------------------------
const finiteNonNegative = (x) => Number.isFinite(x) && x >= 0;
const finiteSamples = (xs) => Array.isArray(xs) && xs.length >= 2 && xs.every(finiteNonNegative);

export const assertFamilyClauses = (id, content, label) => {
  expect(content.kind, `${label}: the content is the real comparison output record`).toBe('measured-comparison-record');
  expect(content.workload, `${label}: the workload is named`).toBeTruthy();
  // comparable baseline: a real baseline record's content — workload, host, warm cache state, samples
  expect(finiteSamples(content.samplesMs.baseline), `${label}: >= 2 real elapsed-time samples on the baseline`).toBe(true);
  expect(finiteSamples(content.samplesMs.candidate), `${label}: >= 2 real elapsed-time samples on the candidate`).toBe(true);
  expect(content.totalsMs.baseline, `${label}: a recorded baseline total`).toBeGreaterThan(0);
  expect(content.totalsMs.candidate, `${label}: a recorded candidate total`).toBeGreaterThan(0);
  if (id === '040') {
    // "Capture a comparable baseline where elapsed time, resource usage, or repeated work are part of the claim."
    expect(content.record.gates.elapsedTime.status, `${label}: elapsed-time claim gate measured`).toBe('measured');
    expect(content.record.gates.resourceUsage.status, `${label}: resource-usage claim gate measured`).toBe('measured');
    expect(content.record.gates.repeatedWork.status, `${label}: repeated-work claim gate measured`).toBe('measured');
    expect(content.record.complete, `${label}: the comparison record carries all three claim gates`).toBe(true);
  }
  if (id === '457') {
    // "Compare baseline and candidate at equivalent workload, observable acceptance, and required check scope."
    expect(content.acceptance.artifacts, `${label}: observable acceptance recorded (artifact equivalence per sample)`).toBeTruthy();
    expect(content.acceptance.artifacts.length, `${label}: the acceptance artifacts were compared`).toBeGreaterThan(0);
    expect(content.acceptance.selectedCheck, `${label}: the required check scope is named`).toBe(CHECK);
    expect(content.record.gates.elapsedTime.status, `${label}: the baseline-vs-candidate comparison is measured`).toBe('measured');
  }
  if (id === '456') {
    // "Measure time, resource effects, context volume, or duplicate work when relevant to this change."
    expect(finiteNonNegative(content.contextVolume.inputFixtureBytes) && content.contextVolume.inputFixtureBytes > 0, `${label}: context volume measured (input fixture bytes)`).toBe(true);
    expect(finiteNonNegative(content.contextVolume.generatedIndexBytes.baseline), `${label}: generated index bytes measured on the baseline`).toBe(true);
    expect(finiteNonNegative(content.contextVolume.generatedIndexBytes.candidate), `${label}: generated index bytes measured on the candidate`).toBe(true);
  }
  // resource effects + duplicate work are recorded for every family (all three sentences name them)
  for (const side of ['baseline', 'candidate']) {
    const r = content.resource[side];
    expect(finiteNonNegative(r.peakRssBytes) && r.peakRssBytes > 0, `${label}: peak RSS captured on the ${side}`).toBe(true);
    expect(finiteNonNegative(r.cpuUserMs) && r.cpuUserMs > 0, `${label}: CPU user time captured on the ${side}`).toBe(true);
    const w = content.repeatedWork[side].counts;
    expect(Number.isInteger(w.codeFilesParsed) && w.codeFilesParsed >= 0, `${label}: parsed code files counted on the ${side}`).toBe(true);
    expect(Number.isInteger(w.redundantFileReReads) && w.redundantFileReReads >= 0, `${label}: redundant re-reads counted on the ${side}`).toBe(true);
  }
  expect(['faster', 'slower', 'equal'], `${label}: the decision is a real measured verdict`).toContain(content.decision);
};
