#!/usr/bin/env node
// TASK-C97-001 execution artifact (SPEC §5 FR-003): matched before/after
// benchmark for the stale-spec checker under identical external-target
// fixtures. Disposable temp fixtures only — never the denied real host plan.
//
// Usage:
//   node C97-001-measure.mjs --checker <path> --label <name> --out <file>
//
// For each of the two fixtures below it runs the checker subprocess five
// times on the identical stdin payload and records per-sample: exit code,
// elapsed ms (spawn-to-exit wall), stdout/stderr UTF-8 byte counts — plus
// median/max per fixture and the environment fingerprint.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

function arg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 ? process.argv[index + 1] : null;
}

const checkerPath = path.resolve(arg('checker'));
const label = arg('label') || 'unlabelled';
const outPath = arg('out');

// Disposable project + sibling "host plan" fixture roots (fresh per invocation).
const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-bench-proj-'));
const siblingDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-bench-sib-'));
const externalPlan = path.join(siblingDir, 'host-plan.md');
fs.writeFileSync(externalPlan, '# disposable sibling host plan fixture\n', 'utf8');

const FIXTURES = [
  { name: 'external-absolute-existing', filePath: externalPlan },
  { name: 'relative-traversal', filePath: '../host-plan.md' },
  // Fix1 (review round 1): first-segment dot-name addressed by ABSOLUTE path —
  // the internal file the string prefix check used to scope out of the check
  // entirely (file intentionally absent; both outcomes are fs-probe-free).
  { name: 'internal-dot-name-absolute', filePath: path.join(projectDir, '..internal.mjs') },
];
const PAYLOAD = (filePath) => JSON.stringify({
  tool_name: 'Edit',
  tool_input: { file_path: filePath, old_string: 'host plan', new_string: 'mutated plan' },
});
const SAMPLES = 5;

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

const results = { label, command: `node ${checkerPath} (stdin payload, CLAUDE_PROJECT_DIR=${projectDir})`, checkerSha256: sha256(checkerPath), fixtures: [] };

for (const fixture of FIXTURES) {
  const samples = [];
  for (let i = 0; i < SAMPLES; i++) {
    const startedAt = process.hrtime.bigint();
    const run = spawnSync(process.execPath, [checkerPath], {
      cwd: projectDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir },
      input: PAYLOAD(fixture.filePath),
      encoding: 'utf8',
      timeout: 30000,
    });
    const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
    samples.push({
      exitCode: Number.isFinite(run.status) ? run.status : 1,
      elapsedMs: Math.round(elapsedMs * 1000) / 1000,
      stdoutBytes: Buffer.byteLength(run.stdout ?? '', 'utf8'),
      stderrBytes: Buffer.byteLength(run.stderr ?? '', 'utf8'),
      stdoutExcerpt: (run.stdout ?? '').slice(0, 300),
      stderrExcerpt: (run.stderr ?? '').slice(0, 300),
    });
  }
  results.fixtures.push({
    fixture: fixture.name,
    samples,
    medianElapsedMs: median(samples.map((s) => s.elapsedMs)),
    maxElapsedMs: Math.max(...samples.map((s) => s.elapsedMs)),
    medianStdoutBytes: median(samples.map((s) => s.stdoutBytes)),
    medianStderrBytes: median(samples.map((s) => s.stderrBytes)),
    exitCodes: samples.map((s) => s.exitCode),
  });
}

results.environment = {
  node: process.version,
  platform: `${os.platform()} ${os.release()} ${os.arch()}`,
  baseSha: process.env.C97_BASE_SHA || null,
  measuredAt: new Date().toISOString(),
};

if (outPath) fs.writeFileSync(outPath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
console.log(JSON.stringify(results, null, 2));

// Disposable fixture cleanup (temp dirs only).
fs.rmSync(projectDir, { recursive: true, force: true });
fs.rmSync(siblingDir, { recursive: true, force: true });
