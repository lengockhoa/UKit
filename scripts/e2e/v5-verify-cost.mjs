#!/usr/bin/env node
// Repo-only measurement (V5-10): the verification journey on two installed versions, alternating, in a fresh project each round.
//   node scripts/e2e/v5-verify-cost.mjs --base @ngockhoale/ukit@5.2.83 --cand <tgz> [--rounds 7] --out f.json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installSpec } from './v5-guard-installed.mjs';
import { sibling } from './v5-stop-journey-installed.mjs';
import { driveVerifyJourney } from './v5-verify-journey-installed.mjs';

const opt = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const STEPS = { entry: ['entry'], closure: ['open-first', 'worker-claim', 'after-failed-check', 'partial', 'closed', 'closed-again', 'after-steer', 'after-edit', 'final'], check: ['check-quoted', 'check-empty', 'check-name'], job: ['job-after-loss'], restore: ['restore'] };
const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-verc-')); const rounds = Number(opt('--rounds', '7')); const rows = [];
try {
  const inst = {}; for (const [arm, spec] of [['baseline', opt('--base')], ['candidate', opt('--cand')]]) { fs.mkdirSync(path.join(dir, arm)); inst[arm] = installSpec({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work: path.join(dir, arm) }); }
  for (let i = 0; i < rounds; i += 1) {
    for (const arm of i % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']) {
      const load = Math.round(os.loadavg()[0] * 10) / 10; const { rows: r, ms } = await driveVerifyJourney(sibling(inst[arm], `round-${i}`));
      rows.push({ round: i, arm, load, ms, runs: r.candidate.runs.length, repeat: r.repeat, verdicts: STEPS.closure.map((id) => r[id].verdict), chars: STEPS.closure.reduce((n, id) => n + r[id].out.length, 0) });
    }
  }
  const summary = Object.fromEntries(Object.entries(STEPS).map(([s, ids]) => [s, Object.fromEntries(['baseline', 'candidate'].map((arm) => { const v = rows.filter((r) => r.arm === arm).map((r) => median(ids.map((id) => r.ms[id]))); return [arm, { medianMs: median(v), minMs: Math.min(...v), maxMs: Math.max(...v) }]; }))]));
  fs.writeFileSync(opt('--out'), `${JSON.stringify({ kind: 'ukit-v5-10-verify-cost', versions: { baseline: inst.baseline.version, candidate: inst.candidate.version }, platform: `${process.platform}-${process.arch}`, node: process.version, rounds, workload: 'the same 18-requirement master, one failing and one missing check, three single checks, one full check, one steering change', summary, rows }, null, 1)}\n`);
} finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
