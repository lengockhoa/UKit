#!/usr/bin/env node
/**
 * completionGateCrashStreak.test.mjs — BUG-C22-05 (lane-B code, lane-D test per
 * register arbitration in BUGS-2.6.4.md).
 *
 * A persistent stop-coordinator crash used to emit `decision:block` on EVERY
 * Stop with no counter — an unbounded loud block. completion-gate.sh now
 * byte-appends one marker per crash to
 * `.ukit/storage/cache/completion-gate-crash.streak`; after
 * `handoff.fullstack.stopGateMaxCrashStreaks` (default 3) consecutive crashes it
 * releases with a loud systemMessage naming the broken gate.
 *
 * Plain Node script — tests/handoff/** is excluded from vitest.
 * Run: node tests/handoff/cycle22/completionGateCrashStreak.test.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const GATE = path.join(worktreeRoot, 'template_project', '.claude', 'hooks', 'completion-gate.sh');
const GATE_INSTALLED = path.join(worktreeRoot, '.claude', 'hooks', 'completion-gate.sh');

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok — ${name}`);
  } catch (error) {
    console.error(`  FAIL — ${name}`);
    console.error(error);
    process.exitCode = 1;
  }
}

function mkProject(maxStreaks = 3) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c22-gate-'));
  const storage = path.join(dir, '.ukit', 'storage');
  fs.mkdirSync(storage, { recursive: true });
  fs.writeFileSync(
    path.join(storage, 'config.json'),
    JSON.stringify({ handoff: { fullstack: { stopGateMaxCrashStreaks: maxStreaks } } }),
  );
  const scriptDir = path.join(dir, '.claude', 'ukit', 'runtime');
  fs.mkdirSync(scriptDir, { recursive: true });
  // A "coordinator" that always crashes (non-zero exit, no output).
  fs.writeFileSync(path.join(scriptDir, 'stop-coordinator.mjs'), 'process.exit(1);\n');
  return dir;
}

function runGate(gate, projectRoot) {
  return spawnSync('bash', [gate], {
    input: JSON.stringify({ session_id: 'crash-test' }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
    encoding: 'utf8',
    timeout: 15_000,
  });
}

const streakFile = (root) =>
  path.join(root, '.ukit', 'storage', 'cache', 'completion-gate-crash.streak');

for (const [label, gate] of [['template', GATE], ['installed', GATE_INSTALLED]]) {
  check(`${label}: blocks fail-closed for the first N crashes, then releases loud at N+1`, () => {
    const projectRoot = mkProject(3);
    try {
      const results = [];
      for (let i = 0; i < 4; i += 1) results.push(runGate(gate, projectRoot));
      for (let i = 0; i < 3; i += 1) {
        const parsed = JSON.parse(results[i].stdout.trim());
        assert.equal(parsed.decision, 'block', `crash ${i + 1} must still block`);
        assert.match(parsed.reason, /infrastructure failure/);
        assert.match(parsed.reason, new RegExp(`${i + 1}/3`));
      }
      const released = JSON.parse(results[3].stdout.trim());
      assert.equal(released.decision, undefined);
      assert.match(released.systemMessage, /consecutive infrastructure failures|gate is DOWN/i);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });

  check(`${label}: a clean coordinator run resets the consecutive-crash streak`, () => {
    const projectRoot = mkProject(2);
    try {
      runGate(gate, projectRoot);
      runGate(gate, projectRoot); // streak = 2, at cap
      // A clean run resets the streak file.
      fs.writeFileSync(
        path.join(projectRoot, '.claude', 'ukit', 'runtime', 'stop-coordinator.mjs'),
        'const c=[];for await(const d of process.stdin)c.push(d);process.exit(0);\n',
      );
      const ok = runGate(gate, projectRoot);
      assert.doesNotMatch(ok.stdout, /"decision":"block"/);
      assert.equal(fs.existsSync(streakFile(projectRoot)), false);
      // Crash again → streak restarts at 1 (still blocking, not released).
      fs.writeFileSync(
        path.join(projectRoot, '.claude', 'ukit', 'runtime', 'stop-coordinator.mjs'),
        'process.exit(1);\n',
      );
      const again = JSON.parse(runGate(gate, projectRoot).stdout.trim());
      assert.equal(again.decision, 'block');
      assert.match(again.reason, /1\/2/);
    } finally {
      fs.rmSync(projectRoot, { recursive: true, force: true });
    }
  });
}

console.log(`\n${passed} checks passed${process.exitCode ? ' (with failures)' : ''}`);
