#!/usr/bin/env node
// Repo-only measurement (V5-07): the review journey on two installed versions, alternating, in a fresh project each round.
// The reviewer is the stand-in of the replay, so the times are UKit's own share of a review; the reviewer's answer time is not in them.
//   node scripts/e2e/v5-review-cost.mjs --base @ngockhoale/ukit@5.2.83 --cand <tgz> [--rounds 7] --out f.json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installSpec } from './v5-guard-installed.mjs';
import { sibling } from './v5-stop-journey-installed.mjs';
import { driveReviewJourney } from './v5-review-journey-installed.mjs';

const opt = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const STEPS = ['start', 'plan', 'first', 'follow', 'repeat', 'down'];
const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-revc-')); const rounds = Number(opt('--rounds', '7')); const rows = [];
try {
  const inst = {}; for (const [arm, spec] of [['baseline', opt('--base')], ['candidate', opt('--cand')]]) { fs.mkdirSync(path.join(dir, arm)); inst[arm] = installSpec({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work: path.join(dir, arm) }); }
  for (let i = 0; i < rounds; i += 1) {
    for (const arm of i % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']) {
      const load = Math.round(os.loadavg()[0] * 10) / 10; const project = sibling(inst[arm], `round-${i}`); const home = path.join(inst[arm].home, `r${i}`); fs.cpSync(path.join(inst[arm].home, '.ukit'), path.join(home, '.ukit'), { recursive: true });
      const { rows: r, ms } = await driveReviewJourney({ ...project, home, env: { ...project.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex') } });
      rows.push({ round: i, arm, load, ms: Object.fromEntries(STEPS.map((s) => [s, ms[s]])), reviewerCalls: Object.fromEntries(['plan', 'first', 'follow', 'repeat'].map((s) => [s, r[s].reviewerCalls])), verdicts: [r.plan.verdict, r.first.verdict, r.follow.verdict, r.repeat.status, r.down.status], closed: r.closed.verdict });
    }
  }
  const summary = Object.fromEntries(STEPS.map((s) => [s, Object.fromEntries(['baseline', 'candidate'].map((arm) => { const v = rows.filter((r) => r.arm === arm).map((r) => r.ms[s]); return [arm, { medianMs: median(v), minMs: Math.min(...v), maxMs: Math.max(...v) }]; }))]));
  fs.writeFileSync(opt('--out'), `${JSON.stringify({ kind: 'ukit-v5-07-review-cost', recordedAt: new Date().toISOString(), versions: { baseline: inst.baseline.version, candidate: inst.candidate.version }, platform: `${process.platform}-${process.arch}`, node: process.version, rounds, workload: 'one owner task with an appendix requirement, a missed requirement, one finding, one correction, one follow-up and one repeated call', reviewer: 'stand-in; its answer time is excluded from any claim', summary, rows }, null, 1)}\n`);
} finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
