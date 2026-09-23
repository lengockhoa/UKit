#!/usr/bin/env node
/**
 * TASK-233 — performance findings contract.
 *
 * node:test handoff test (`tests/handoff` is intentionally excluded from the
 * Vitest glob; run with `node --test`). Case 2 runs the audit against a fixture
 * root that has no telemetry at all, which is the condition the task names as
 * the edge case — the audit must degrade to evidenced absence, not guesses.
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
const FINDINGS_FILE = path.join(ROOT, 'scripts', 'perf', 'perf-findings.json');

function loadFindings(file = FINDINGS_FILE) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function isNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

test('findings JSON schema valid', () => {
  const report = loadFindings();
  assert.match(report.generatedAt, /^20\d\d-\d\d-\d\dT/);
  assert.ok(Array.isArray(report.findings) && report.findings.length > 0);

  for (const finding of report.findings) {
    for (const field of ['id', 'area', 'evidence', 'rootCause', 'status']) {
      assert.equal(typeof finding[field], 'string', `${field} must be a string`);
      assert.ok(finding[field].length > 0, `${field} must not be empty`);
    }
    assert.ok(isNumber(finding.invocations), `${finding.id} invocations must be numeric`);
    for (const field of ['p50ms', 'p95ms', 'totalMs']) {
      assert.ok(
        finding[field] === null || isNumber(finding[field]),
        `${finding.id} ${field} must be numeric or null`,
      );
    }
  }
});

test('telemetry absent still yields measurable findings and never invents numbers', () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-perf-audit-'));
  // A registered hook group but no .ukit telemetry anywhere under the root.
  fs.mkdirSync(path.join(fixtureRoot, 'template_project', '.claude'), { recursive: true });
  fs.writeFileSync(
    path.join(fixtureRoot, 'template_project', '.claude', 'settings.json'),
    JSON.stringify({
      hooks: {
        PreToolUse: [{
          matcher: 'Edit|Write',
          hooks: [
            { type: 'command', command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/protect-files.sh"', timeout: 8 },
            { type: 'command', command: '"$CLAUDE_PROJECT_DIR/.claude/hooks/context-hardcap-gate.sh"', timeout: 8 },
          ],
        }],
      },
    }, null, 2),
  );
  const outFile = path.join(fixtureRoot, 'findings.json');
  execFileSync('node', [
    AUDIT,
    '--root', fixtureRoot,
    '--telemetry-dir', path.join(fixtureRoot, '.ukit', 'storage', 'cache', 'hook-latency'),
    '--out', outFile,
    '--bench-iterations', '2',
  ], { stdio: 'pipe' });

  const report = loadFindings(outFile);
  assert.ok(report.findings.length > 0, 'audit must still emit findings without telemetry');
  assert.equal(
    report.findings.filter((finding) => finding.evidence === 'telemetry').length,
    0,
    'no finding may claim telemetry evidence when no rows exist',
  );
  assert.ok(
    report.findings.some((finding) => finding.evidence === 'micro-benchmark'),
    'a measurable area (process floor) must survive without telemetry',
  );
  for (const finding of report.findings) {
    if (finding.evidence === 'unavailable' || finding.evidence === 'settings.json') {
      assert.equal(finding.p50ms, null, `${finding.id} must not guess p50`);
      assert.equal(finding.p95ms, null, `${finding.id} must not guess p95`);
      assert.equal(finding.totalMs, null, `${finding.id} must not guess totalMs`);
    }
  }
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
});

test('every >50ms p50 hotspot has a root cause and a fix task or a deferred reason', () => {
  const report = loadFindings();
  for (const finding of report.findings) {
    if (finding.p50ms === null || finding.p50ms <= 50) continue;
    assert.ok(finding.rootCause.trim().length > 0, `${finding.id} is missing rootCause`);
    if (finding.status === 'deferred') {
      assert.ok(
        typeof finding.evidenceDetail === 'string' && finding.evidenceDetail.trim().length > 0,
        `${finding.id} is deferred without a stated reason`,
      );
      assert.equal(finding.fixTask, null, `${finding.id} is deferred and must not claim a fix task`);
    } else {
      assert.ok(
        typeof finding.fixTask === 'string' && finding.fixTask.trim().length > 0,
        `${finding.id} is an unexplained hotspot (no fixTask, not deferred)`,
      );
    }
  }
});
