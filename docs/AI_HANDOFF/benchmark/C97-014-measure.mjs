#!/usr/bin/env node
// C97-014 five-matched-sample benchmark. Baseline = pre-fix runtime (git HEAD), fixed =
// current template. Disposable temp roots only; no provider/transcript access.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { execFileSync } from 'node:child_process';

const FIXED = process.argv[2];
const BASELINE = process.argv[3];
if (!FIXED || !BASELINE) { console.error('usage: measure.mjs <fixed> <baseline>'); process.exit(2); }

const SAMPLES = 5;
const PARENT_SESSION = 'parent-session-1';
const PAD = '\n' + Array.from({ length: 200 }, () => 'total 9999').join('\n');
const CHILD_BODY = [' RUN  v2.1.9 /repo', 'FAIL tests/child.test.js > flow', 'Error: child-zeta-token failed'].join('\n') + PAD;

async function makeRoot() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c97-014-m-'));
  await fs.mkdir(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.writeFile(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({
    compact: { enabled: true },
    tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true, outputMaxTokens: 180, outputMaxLines: 10 },
    memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
  }, null, 2) + '\n', 'utf8');
  return root;
}

function basePayload(marker) {
  const p = {
    tool_input: { command: 'npx vitest run' },
    tool_output: { stdout: CHILD_BODY, stderr: '', exitCode: 1 },
    session_id: PARENT_SESSION,
  };
  if (marker) p.agent_id = 'child-1';
  return JSON.stringify(p);
}

async function run(script, input) {
  const root = await makeRoot();
  const t0 = process.hrtime.bigint();
  const res = spawnSync('node', [script], {
    cwd: root, input,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8',
  });
  const elapsedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  await fs.rm(root, { recursive: true, force: true });
  return {
    elapsedMs: Number(elapsedMs.toFixed(3)),
    exitCode: res.status,
    stdoutBytes: Buffer.byteLength(res.stdout, 'utf8'),
    stderrBytes: Buffer.byteLength(res.stderr, 'utf8'),
  };
}

function stats(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2]
    : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
  return {
    medianMs: Number(median.toFixed(3)),
    maxMs: Number(Math.max(...values).toFixed(3)),
    minMs: Number(Math.min(...values).toFixed(3)),
    valuesMs: values.map((v) => Number(v.toFixed(3))),
  };
}

const lanes = {};
for (const lane of ['main-fresh', 'child-fresh']) {
  const marker = lane === 'child-fresh';
  const input = basePayload(marker);
  for (const [name, script] of [['baseline', BASELINE], ['fixed', FIXED]]) {
    const runs = [];
    for (let i = 0; i < SAMPLES; i += 1) runs.push(await run(script, input));
    lanes[`${lane}:${name}`] = {
      runs,
      stats: stats(runs.map((r) => r.elapsedMs)),
      stdoutBytes: runs[0].stdoutBytes,
      stderrBytes: runs[0].stderrBytes,
      exitCodes: [...new Set(runs.map((r) => r.exitCode))],
    };
  }
  const b = lanes[`${lane}:baseline`].stats;
  const f = lanes[`${lane}:fixed`].stats;
  lanes[lane] = {
    baselineMedianMs: b.medianMs,
    fixedMedianMs: f.medianMs,
    deltaMs: Number((f.medianMs - b.medianMs).toFixed(3)),
    deltaPct: Number((((f.medianMs - b.medianMs) / b.medianMs) * 100).toFixed(2)),
    baselineMaxMs: b.maxMs,
    fixedMaxMs: f.maxMs,
  };
}

console.log(JSON.stringify({
  base: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  node: process.version,
  platform: `${process.platform} ${process.arch}`,
  samplesPerLane: SAMPLES,
  payloadTokensApprox: 600,
  lanes,
}, null, 2));
