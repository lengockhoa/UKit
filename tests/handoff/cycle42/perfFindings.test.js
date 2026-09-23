#!/usr/bin/env node
/**
 * TASK-006 (cycle 42) — audit snapshot provenance + measured append overhead.
 *
 * node:test handoff suite (`tests/handoff/**` is intentionally excluded from the
 * Vitest glob; run with `node --test <file>`). Three contracts are pinned here:
 *
 *   1. every report is self-describing — `generatedAt`, `telemetryRows`,
 *      `telemetryFiles` — so two snapshots can never be compared by numbers
 *      alone;
 *   2. an absent telemetry dir degrades to zero counts and exit 0, never a
 *      crash and never a guess;
 *   3. the observability layer measures its OWN cost: the telemetry append is
 *      benchmarked in-process against a throwaway temp dir, so the audited
 *      dataset is provably untouched by the benchmark.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const AUDIT = path.join(ROOT, 'scripts', 'perf', 'audit-perf.mjs');
const TELEMETRY_MODULE = path.join('template_project', '.claude', 'ukit', 'runtime', 'hook-telemetry.mjs');
const TELEMETRY_SUBPATH = ['.ukit', 'storage', 'cache', 'hook-latency'];

function telemetryRow(hook, elapsedMs) {
  return { v: 1, ts: Date.now(), hookEvent: 'PreToolUse', hook, elapsedMs, outcome: 'ok' };
}

/** Fixture root: one registered hook group, optionally with the append API. */
function makeRoot({ telemetryModule = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cycle42-perf-'));
  fs.mkdirSync(path.join(root, 'template_project', '.claude'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'template_project', '.claude', 'settings.json'),
    JSON.stringify({
      hooks: {
        PreToolUse: [{
          matcher: 'Edit|Write',
          hooks: [{ type: 'command', command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/protect-files.sh"', timeout: 8 }],
        }],
      },
    }, null, 2),
  );
  if (telemetryModule) {
    const target = path.join(root, TELEMETRY_MODULE);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(ROOT, TELEMETRY_MODULE), target);
  }
  return root;
}

function seedTelemetry(root, files) {
  const dir = path.join(root, ...TELEMETRY_SUBPATH);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, lines] of Object.entries(files)) {
    fs.writeFileSync(path.join(dir, name), `${lines.join('\n')}\n`);
  }
  return dir;
}

function runAudit(root) {
  const outFile = path.join(root, 'findings.json');
  const stdout = execFileSync('node', [
    AUDIT,
    '--root', root,
    '--out', outFile,
    '--bench-iterations', '2',
  ], { encoding: 'utf8' });
  return { report: JSON.parse(fs.readFileSync(outFile, 'utf8')), stdout, outFile };
}
test('report provenance carries generatedAt, telemetryRows and telemetryFiles', () => {
  const root = makeRoot();
  try {
    // 2 session files, 5 parsable rows, 1 malformed line that is not a row.
    seedTelemetry(root, {
      's1.jsonl': [
        JSON.stringify(telemetryRow('a.sh', 1)),
        JSON.stringify(telemetryRow('a.sh', 2)),
        JSON.stringify(telemetryRow('b.sh', 3)),
      ],
      's2.jsonl': [
        JSON.stringify(telemetryRow('a.sh', 4)),
        JSON.stringify(telemetryRow('b.sh', 5)),
        '{"broken":',
      ],
    });
    const { report, outFile } = runAudit(root);

    assert.match(report.generatedAt, /^20\d\d-\d\d-\d\dT/);
    assert.equal(report.telemetryRows, 5, 'telemetryRows must be the parsed row count');
    assert.equal(report.telemetryFiles, 2, 'telemetryFiles must be the session-file count');
    assert.equal(report.sources.telemetry.rows, report.telemetryRows, 'top-level and sources must agree');
    assert.equal(report.sources.telemetry.files, report.telemetryFiles, 'top-level and sources must agree');

    // The markdown appendix is a snapshot artefact too — same provenance.
    const markdown = fs.readFileSync(path.join(path.dirname(outFile), 'perf-measure.md'), 'utf8');
    assert.match(markdown, /telemetryRows: 5/);
    assert.match(markdown, /telemetryFiles: 2/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('an absent telemetry dir degrades to zero counts without crashing', () => {
  const root = makeRoot();
  try {
    const { report, stdout } = runAudit(root);
    assert.equal(report.telemetryRows, 0);
    assert.equal(report.telemetryFiles, 0);
    assert.match(report.generatedAt, /^20\d\d-\d\d-\d\dT/);
    // execFileSync throws on a non-zero exit, so reaching here already proves exit 0.
    assert.match(stdout, /telemetry absent/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('append overhead is measured in-process and reported as its own area', () => {
  const root = makeRoot({ telemetryModule: true });
  try {
    const telemetryDir = seedTelemetry(root, { 's1.jsonl': [JSON.stringify(telemetryRow('a.sh', 1))] });
    const before = fs.readdirSync(telemetryDir).sort();
    const { report } = runAudit(root);

    const area = report.findings.find((finding) => (
      finding.evidence === 'micro-benchmark' && /append/i.test(finding.area)
    ));
    assert.ok(area, 'the append benchmark must be reported as its own area');
    assert.ok(
      typeof area.p50ms === 'number' && Number.isFinite(area.p50ms) && area.p50ms >= 0,
      `append p50 must be a measured number, got ${area.p50ms}`,
    );
    assert.equal(area.invocations, 2, 'invocations must report the iterations actually run');
    assert.deepEqual(
      fs.readdirSync(telemetryDir).sort(),
      before,
      'the append benchmark must never write into the audited telemetry dir',
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

/**
 * TASK-010 (O3, SPEC §FR-009) — cases 3 and 5 of that task's test matrix.
 *
 * The split adds two OPTIONAL fields to the v1 row: `stdinStageMs` on chain rows
 * and `stageMs` on direct rows. Both halves of the contract are pinned here
 * against the real audit: rows carrying the split are rendered with the exec
 * half derived from the SAME row, and rows predating it keep aggregating to
 * exactly the same numbers without ever rendering an absent field as
 * `NaN`/`undefined` or as a fabricated 0ms stage.
 */
function splitRow(hook, elapsedMs, stageMs) {
  return { ...telemetryRow(hook, elapsedMs), stageMs };
}

function chainRow(scriptName, elapsedMs, stdinStageMs) {
  return {
    ...telemetryRow('hook-chain-runner', elapsedMs),
    stdinStageMs,
    scripts: [{ scriptName, code: 0, killed: false, failureKind: 'ok', elapsedMs }],
  };
}

/** The per-hook telemetry table (`## 6`) as `hook → rendered row`. */
function perHookTable(markdown) {
  const start = markdown.indexOf('## 6. Per-hook telemetry');
  assert.ok(start >= 0, 'perf-measure.md must keep its per-hook telemetry section');
  const table = new Map();
  for (const line of markdown.slice(start).split('\n').slice(3)) {
    if (!line.startsWith('|')) break;
    table.set(line.slice(1, line.indexOf('|', 1)).trim().replace(/`/g, ''), line);
  }
  return table;
}

test('a split-carrying dataset renders the exec-vs-stage split and never a NaN or undefined', () => {
  const root = makeRoot();
  try {
    seedTelemetry(root, {
      's1.jsonl': [
        // Chain rows measure the stage around the runner's bounded stdin read.
        JSON.stringify(chainRow('guard.sh', 400, 250)),
        JSON.stringify(chainRow('guard.sh', 900, 700)),
        // Direct rows measure it as the arm marker → staged payload window.
        JSON.stringify(splitRow('protect-files.sh', 120, 20)),
        JSON.stringify(splitRow('protect-files.sh', 300, 275)),
      ],
    });
    const { report, outFile } = runAudit(root);

    const split = report.findings.find((finding) => finding.id === 'stdin-stage-vs-exec-split');
    assert.ok(split, 'the split must be reported as its own finding');
    assert.equal(split.evidence, 'telemetry', 'the split is measured from rows, not estimated');
    assert.equal(split.invocations, 4, 'every row carrying either field must be counted');
    // The exec half — the hook's own cost — is the row's `elapsedMs` minus its stage.
    assert.equal(split.p50ms, 150, 'stages 250/700/20/275 leave exec 150/200/100/25');
    assert.equal(split.totalMs, 475, 'the four exec halves must sum to the row totals minus stages');

    const markdown = fs.readFileSync(path.join(path.dirname(outFile), 'perf-measure.md'), 'utf8');
    assert.match(markdown, /## 7\. Stdin stage vs execution split/);
    assert.match(markdown, /rows with the split: 4 of 4/);

    // The point of the null-safe posture: an unmeasurable half is never
    // serialized as a JS non-value a reader would have to parse around.
    for (const [label, text] of [['findings JSON', JSON.stringify(report)], ['perf-measure.md', markdown]]) {
      assert.ok(!/\bNaN\b/.test(text), `${label} must never contain NaN`);
      assert.ok(!/\bundefined\b/.test(text), `${label} must never contain undefined`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('a dataset predating the fields aggregates unchanged and reports the split as unmeasured', () => {
  const root = makeRoot();
  try {
    // Identical `elapsedMs` on both sides: the ONLY difference is whether the
    // additive stage fields are present, so any movement below is the new fields
    // leaking into v1 aggregation.
    seedTelemetry(root, {
      's1.jsonl': [
        JSON.stringify(telemetryRow('protect-files.sh', 120)),
        JSON.stringify(telemetryRow('protect-files.sh', 300)),
        // A chain row on both sides, so the per-hook buckets stay identical;
        // `undefined` is dropped by JSON.stringify, i.e. no stage field at all.
        JSON.stringify(chainRow('guard.sh', 40)),
      ],
    });
    const before = runAudit(root);
    const beforeTable = perHookTable(fs.readFileSync(path.join(path.dirname(before.outFile), 'perf-measure.md'), 'utf8'));
    const oldSplit = before.report.findings.find((finding) => finding.id === 'stdin-stage-vs-exec-split');

    assert.equal(before.report.telemetryRows, 3, 'row count must be unaffected by the new fields');
    assert.equal(oldSplit.status, 'deferred');
    assert.equal(oldSplit.p50ms, null, 'an unmeasured split is null, never a fabricated 0ms');
    assert.equal(oldSplit.invocations, 0);

    // The same three rows, now each carrying a stage half that must NOT alter the
    // v1 aggregate they already contributed to.
    seedTelemetry(root, {
      's1.jsonl': [
        JSON.stringify(splitRow('protect-files.sh', 120, 20)),
        JSON.stringify(splitRow('protect-files.sh', 300, 275)),
        JSON.stringify(chainRow('guard.sh', 40, 35)),
      ],
    });
    const after = runAudit(root);
    const afterTable = perHookTable(fs.readFileSync(path.join(path.dirname(after.outFile), 'perf-measure.md'), 'utf8'));
    assert.equal(after.report.telemetryRows, before.report.telemetryRows, 'counts must not move');
    assert.deepEqual(
      afterTable.get('protect-files.sh'),
      beforeTable.get('protect-files.sh'),
      'per-hook stats are computed from elapsedMs alone and must be byte-identical',
    );
    assert.deepEqual(
      [...afterTable.keys()].sort(),
      [...beforeTable.keys()].sort(),
      'the new fields must not add or remove per-hook buckets',
    );

    const markdown = fs.readFileSync(path.join(path.dirname(after.outFile), 'perf-measure.md'), 'utf8');
    assert.match(markdown, /rows with the split: 3 of 3/, 'the same rows are now measured');
    assert.ok(!/\bundefined\b/.test(markdown), 'perf-measure.md must never contain undefined');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
