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
const TELEMETRY_MODULE = path.join('templates', '.claude', 'ukit', 'runtime', 'hook-telemetry.mjs');
const TELEMETRY_SUBPATH = ['.ukit', 'storage', 'cache', 'hook-latency'];

function telemetryRow(hook, elapsedMs) {
  return { v: 1, ts: Date.now(), hookEvent: 'PreToolUse', hook, elapsedMs, outcome: 'ok' };
}

/** Fixture root: one registered hook group, optionally with the append API. */
function makeRoot({ telemetryModule = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cycle42-perf-'));
  fs.mkdirSync(path.join(root, 'templates', '.claude'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'templates', '.claude', 'settings.json'),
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
