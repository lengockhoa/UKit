#!/usr/bin/env node
/**
 * TASK-006 (cycle 42) — findings-snapshot diff tool (O2, SPEC §5 FR-008).
 *
 * Telemetry is a live dataset: every report is a snapshot at one instant. These
 * cases pin the read-only differ that makes two snapshots comparable — added,
 * removed and status-changed findings — and the asymmetry edge case that must
 * degrade to a labelled line rather than a crash.
 *
 * node:test handoff suite (`tests/handoff/**` is excluded from the Vitest glob;
 * run with `node --test <file>`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DIFF = path.join(ROOT, 'scripts', 'perf', 'diff-perf-findings.mjs');

function snapshot(generatedAt, findings) {
  return { generatedAt, schema: 'ukit-perf-findings/1', telemetryRows: 10, telemetryFiles: 2, findings };
}

function finding(id, status, extra = {}) {
  return {
    id,
    area: `area of ${id}`,
    evidence: 'telemetry',
    evidenceDetail: 'fixture',
    p50ms: 57,
    p95ms: 76,
    totalMs: 100,
    invocations: 2,
    rootCause: 'fixture root cause',
    fixTask: 'TASK-234',
    status,
    ...extra,
  };
}

function writeSnapshot(dir, name, report) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, `${JSON.stringify(report, null, 2)}\n`);
  return file;
}

function runDiff(a, b) {
  const stdout = execFileSync('node', [DIFF, a, b], { encoding: 'utf8' });
  return stdout;
}

test('the diff reports per-finding status deltas between two snapshots', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-perf-diff-'));
  try {
    const a = writeSnapshot(dir, 'a.json', snapshot('2026-09-20T07:42:56.112Z', [
      finding('chain-a', 'confirmed'),
      finding('chain-b', 'deferred', { p50ms: null, p95ms: null, totalMs: null, invocations: 0 }),
    ]));
    const b = writeSnapshot(dir, 'b.json', snapshot('2026-09-21T09:00:00.000Z', [
      finding('chain-a', 'deferred', { p50ms: 61 }),
      finding('chain-c', 'confirmed'),
    ]));

    const stdout = runDiff(a, b);

    assert.match(stdout, /^[-~+]\s+chain-a\b.*status.*confirmed.*deferred/m,
      'a status change must be listed against the finding id');
    assert.match(stdout, /^\+\s+chain-c\b.*added/m, 'a finding new in b must be added');
    assert.match(stdout, /^-\s+chain-b\b.*removed/m, 'a finding gone in b must be removed');
    // Snapshot provenance travels with the comparison: the whole point of O2.
    assert.match(stdout, /2026-09-20T07:42:56\.112Z/);
    assert.match(stdout, /2026-09-21T09:00:00\.000Z/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a finding present in only one snapshot is reported as added or removed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-perf-diff-'));
  try {
    const a = writeSnapshot(dir, 'a.json', snapshot('2026-09-20T07:42:56.112Z', [
      finding('chain-a', 'confirmed'),
    ]));
    const b = writeSnapshot(dir, 'b.json', snapshot('2026-09-21T09:00:00.000Z', [
      finding('chain-a', 'confirmed'),
      finding('chain-new', 'deferred', { p50ms: null }),
    ]));

    const stdout = runDiff(a, b);

    assert.match(stdout, /^\+\s+chain-new\b.*added/m);
    assert.doesNotMatch(stdout, /chain-a\b.*(added|removed)/, 'an unchanged finding is not a delta');
    // execFileSync would have thrown on a non-zero exit; reaching here proves exit 0.
    assert.match(stdout, /1 delta/m, 'the delta count must be explicit');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
