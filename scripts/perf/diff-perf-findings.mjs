#!/usr/bin/env node
/**
 * diff-perf-findings.mjs — findings-level diff between two audit snapshots
 * (TASK-006, SPEC §5 FR-008).
 *
 * Why a separate script and not a mode of `audit-perf.mjs`: the audit takes live
 * measurements, so "compare two snapshots" is a read-only operation that must
 * work against archived JSON long after the telemetry that produced it rotated
 * away. This script never touches telemetry at all — it reads two reports and
 * prints their deltas.
 *
 * Every snapshot is a point in time over a live dataset (see the O2 finding:
 * 30k → 34k rows in two hours), so both snapshots' `generatedAt` /
 * `telemetryRows` / `telemetryFiles` provenance is printed before any delta —
 * two reports are only comparable once their provenance is known.
 *
 * Deltas reported, per finding id:
 *   + <id> added    — present in b, absent from a
 *   - <id> removed  — present in a, absent from b (never a crash)
 *   ~ <id> changed  — same id, different status and/or different measured numbers
 *
 * Usage:
 *   node scripts/perf/diff-perf-findings.mjs <a.json> <b.json>
 *
 * Exit: 0 = compared (with or without deltas, including a self-diff); 2 = usage,
 * unreadable file, or a report that is not a findings snapshot.
 */
import fs from 'node:fs';

const METRIC_KEYS = ['p50ms', 'p95ms', 'totalMs', 'invocations'];

function usage() {
  process.stderr.write('usage: node scripts/perf/diff-perf-findings.mjs <a.json> <b.json>\n');
}

function loadSnapshot(file) {
  let report;
  try {
    report = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`cannot read findings snapshot ${file}: ${error.message}`);
  }
  if (!report || !Array.isArray(report.findings)) {
    throw new Error(`${file} is not a findings snapshot (no findings[] array)`);
  }
  return report;
}

function formatNumber(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'n/a';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function provenanceLine(label, file, report) {
  const rows = formatNumber(report.telemetryRows);
  const files = formatNumber(report.telemetryFiles);
  const generatedAt = typeof report.generatedAt === 'string' ? report.generatedAt : 'n/a';
  return `${label}: ${file} — generatedAt ${generatedAt}, telemetryRows ${rows} / telemetryFiles ${files}`;
}

/** Metric drift for one finding pair, as `key a → b` fragments. */
function metricDrift(before, after) {
  return METRIC_KEYS
    .filter((key) => before[key] !== after[key])
    .map((key) => `${key} ${formatNumber(before[key])} → ${formatNumber(after[key])}`);
}

function diffFindings(a, b) {
  const before = new Map(a.findings.map((item) => [item.id, item]));
  const after = new Map(b.findings.map((item) => [item.id, item]));
  const deltas = [];

  for (const [id, item] of after) {
    if (!before.has(id)) {
      deltas.push({ kind: 'added', id, line: `+ ${id} added (status ${item.status})` });
      continue;
    }
    const previous = before.get(id);
    const drift = metricDrift(previous, item);
    if (previous.status !== item.status) {
      const suffix = drift.length ? ` (${drift.join(', ')})` : '';
      deltas.push({
        kind: 'changed',
        id,
        line: `~ ${id} status ${previous.status} → ${item.status}${suffix}`,
      });
    } else if (drift.length) {
      deltas.push({ kind: 'changed', id, line: `~ ${id} ${drift.join(', ')}` });
    }
  }

  for (const [id, item] of before) {
    if (after.has(id)) continue;
    deltas.push({ kind: 'removed', id, line: `- ${id} removed (was ${item.status})` });
  }

  return deltas;
}

function main(argv) {
  const [fileA, fileB] = argv;
  if (!fileA || !fileB || argv.length > 2) {
    usage();
    return 2;
  }

  let snapshotA;
  let snapshotB;
  try {
    snapshotA = loadSnapshot(fileA);
    snapshotB = loadSnapshot(fileB);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }

  const deltas = diffFindings(snapshotA, snapshotB);
  const count = (kind) => deltas.filter((delta) => delta.kind === kind).length;
  const lines = [
    '# perf-findings diff',
    provenanceLine('a', fileA, snapshotA),
    provenanceLine('b', fileB, snapshotB),
    '',
  ];
  if (deltas.length) {
    lines.push(...deltas.map((delta) => delta.line), '');
  }
  lines.push(
    `${deltas.length} delta${deltas.length === 1 ? '' : 's'}: `
    + `${count('added')} added, ${count('removed')} removed, ${count('changed')} changed`,
  );
  process.stdout.write(`${lines.join('\n')}\n`);
  return 0;
}

process.exitCode = main(process.argv.slice(2));
