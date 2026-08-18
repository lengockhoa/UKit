#!/usr/bin/env node
/**
 * parallel-bench.test.mjs
 * Tests for TASK-004: scripts/bench/parallel-agents.mjs — parallel-agent capacity harness.
 *
 * Every case uses a fast stub command (never the real `yarn test:release-core` suite) and
 * its own fs.mkdtempSync --out dir, so the repo's .cache/ is never touched.
 * Plain Node script (node:assert/strict), NOT a vitest spec — vitest.config.js excludes
 * the tests/handoff directory glob. Prints "parallel-bench OK" on success.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const HARNESS = path.join(worktreeRoot, 'scripts', 'bench', 'parallel-agents.mjs');

let failures = 0;
function check(name, fn) {
  return Promise.resolve()
    .then(fn)
    .then(() => console.log(`  ok - ${name}`))
    .catch((err) => {
      failures += 1;
      console.error(`  FAIL - ${name}`);
      console.error(err && err.stack ? err.stack : err);
    });
}

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-parallel-bench-'));
}

/** Run the harness with defaults overridden. Returns { status, stdout, stderr }. */
function runHarness(args, { timeout = 120000 } = {}) {
  const res = spawnSync('node', [HARNESS, ...args], {
    encoding: 'utf8',
    timeout,
    cwd: worktreeRoot,
  });
  return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '' };
}

const SLEEP150 = `node -e 'setTimeout(()=>{},150)'`;
const SLEEP300 = `node -e 'setTimeout(()=>{},300)'`;

const tests = [];

// 1 — records one row per requested level
tests.push(() => {
  const dir = tmpDir();
  const out = path.join(dir, 'bench.json');
  const r = runHarness(['--levels', '1,3,5,10', '--cmd', SLEEP150, '--out', out]);
  assert.equal(r.status, 0, `exit 0, stderr: ${r.stderr}`);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(j.levels.length, 4);
  assert.deepEqual(j.levels.map((l) => l.n), [1, 3, 5, 10]);
  for (const l of j.levels) assert.ok(Number.isFinite(l.wallClockMs) && l.wallClockMs > 0, `wallClockMs>0 at n=${l.n}`);
});

// 2 — reports cpuCount and a recommended level
tests.push(() => {
  const dir = tmpDir();
  const out = path.join(dir, 'bench.json');
  const r = runHarness(['--levels', '1,3,5,10', '--cmd', SLEEP150, '--out', out]);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(j.cpuCount, os.cpus().length);
  assert.ok([1, 3, 5, 10].includes(j.recommended), `recommended in levels, got ${j.recommended}`);
});

// 3 — prints a human-readable table
tests.push(() => {
  const dir = tmpDir();
  const out = path.join(dir, 'bench.json');
  const r = runHarness(['--levels', '1,3,5,10', '--cmd', SLEEP150, '--out', out]);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  for (const n of [1, 3, 5, 10]) {
    assert.ok(new RegExp(`(^|\\D)${n}(\\D|$)`, 'm').test(r.stdout), `stdout mentions level ${n}`);
  }
  assert.ok(/n\b|level/i.test(r.stdout), 'header row present');
  assert.ok(/wall/i.test(r.stdout), 'wall-clock column header present');
});

// 4 — runs at a level are genuinely concurrent
tests.push(() => {
  const dir = tmpDir();
  const out = path.join(dir, 'bench.json');
  const r = runHarness(['--levels', '5', '--cmd', SLEEP300, '--out', out]);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  const lvl = j.levels.find((l) => l.n === 5);
  assert.equal(lvl.concurrencyHighWaterMark, 5);
});

// 5 — handles N greater than CPU count
tests.push(() => {
  const dir = tmpDir();
  const out = path.join(dir, 'bench.json');
  const r = runHarness(['--levels', '20', '--cmd', SLEEP150, '--out', out], { timeout: 180000 });
  assert.equal(r.status, 0, `exit 0, stderr: ${r.stderr}`);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  const lvl = j.levels.find((l) => l.n === 20);
  assert.ok(Number.isFinite(lvl.slowdownFactor));
  assert.equal(lvl.concurrencyHighWaterMark, 20);
});

// 6 — a failing child command is reported, not swallowed
tests.push(() => {
  const dir = tmpDir();
  const out = path.join(dir, 'bench.json');
  const r = runHarness(['--levels', '3', '--cmd', `node -e 'process.exit(1)'`, '--out', out]);
  assert.notEqual(r.status, 0, 'exit non-zero on failing children');
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  for (const l of j.levels) assert.ok(l.failures >= 1, `failures>=1 at n=${l.n}`);
  assert.ok(/fail/i.test(r.stderr) || /fail/i.test(r.stdout), 'failure mentioned in output');
});

// 7 — rejects an unparseable --levels value
tests.push(() => {
  const dir = tmpDir();
  const out = path.join(dir, 'bench.json');
  const r = runHarness(['--levels', 'abc', '--cmd', SLEEP150, '--out', out]);
  assert.notEqual(r.status, 0, 'exit non-zero');
  const lines = r.stderr.trim().split('\n');
  assert.equal(lines.length, 1, `one-line stderr, got: ${r.stderr}`);
  assert.ok(/levels/i.test(r.stderr), 'stderr names --levels');
  assert.ok(!fs.existsSync(out), 'no output file written');
});

// 8 — re-running overwrites rather than appends
tests.push(() => {
  const dir = tmpDir();
  const out = path.join(dir, 'bench.json');
  for (let i = 0; i < 2; i++) {
    const r = runHarness(['--levels', '1,3,5,10', '--cmd', SLEEP150, '--out', out]);
    assert.equal(r.status, 0, `run ${i + 1} stderr: ${r.stderr}`);
  }
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  assert.equal(j.levels.length, 4, '4 level rows after two runs, not 8');
});

// 9 — records measurement conditions
tests.push(() => {
  const dir = tmpDir();
  const out = path.join(dir, 'bench.json');
  const r = runHarness(['--levels', '3', '--cmd', SLEEP150, '--out', out]);
  assert.equal(r.status, 0, `stderr: ${r.stderr}`);
  const j = JSON.parse(fs.readFileSync(out, 'utf8'));
  const c = j.measurementConditions;
  assert.ok(c, 'measurementConditions present');
  assert.deepEqual([c.loadAvgStart.length, c.loadAvgEnd.length], [3, 3]);
  for (const v of [...c.loadAvgStart, ...c.loadAvgEnd]) assert.ok(typeof v === 'number' && Number.isFinite(v));
  const s = Date.parse(c.startedAt);
  const f = Date.parse(c.finishedAt);
  assert.ok(!Number.isNaN(s) && !Number.isNaN(f), 'ISO strings');
  assert.ok(s < f, 'startedAt < finishedAt');
  assert.equal(c.cpuCount, os.cpus().length);
});

// 10 — unwritable --out path fails loudly
tests.push(() => {
  const dir = tmpDir();
  const ro = path.join(dir, 'readonly');
  fs.mkdirSync(ro);
  fs.chmodSync(ro, 0o555);
  const out = path.join(ro, 'bench.json');
  try {
    const r = runHarness(['--levels', '1', '--cmd', SLEEP150, '--out', out]);
    assert.notEqual(r.status, 0, 'exit non-zero on unwritable --out');
    assert.ok(r.stderr.includes(out), `stderr names the path, got: ${r.stderr}`);
    assert.ok(r.stderr.trim().split('\n').length === 1, 'one-line stderr');
    assert.ok(!fs.existsSync(out), 'no partial JSON left at --out');
  } finally {
    fs.chmodSync(ro, 0o755);
  }
});

const names = [
  'records one row per requested level',
  'reports cpuCount and a recommended level',
  'prints a human-readable table',
  'runs at a level are genuinely concurrent',
  'handles N greater than CPU count',
  'a failing child command is reported, not swallowed',
  'rejects an unparseable --levels value',
  're-running overwrites rather than appends',
  'records measurement conditions',
  'unwritable --out path fails loudly',
];

for (let i = 0; i < tests.length; i++) await check(names[i], tests[i]);

if (failures > 0) {
  console.error(`parallel-bench: ${failures} failure(s)`);
  process.exit(1);
}
console.log('parallel-bench OK');
