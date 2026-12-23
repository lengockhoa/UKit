#!/usr/bin/env node
// Repo-only measurement (V5-09): the owner-STOP journey on two installed versions, alternating, in fresh projects each round.
// It counts what costs the owner time: held turns, refused legitimate starts, repeated reviews; and times the STOP itself.
//   node scripts/e2e/v5-stop-cost.mjs --base @ngockhoale/ukit@5.2.83 --cand <tgz> [--rounds 5] --out f.json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { installSpec } from './v5-guard-installed.mjs';
import { driveStopJourney, sibling } from './v5-stop-journey-installed.mjs';

const opt = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-stopc-')); const rounds = Number(opt('--rounds', '5')); const rows = [];
try {
  const inst = {}; for (const [arm, spec] of [['baseline', opt('--base')], ['candidate', opt('--cand')]]) { fs.mkdirSync(path.join(dir, arm)); inst[arm] = installSpec({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work: path.join(dir, arm) }); }
  for (let i = 0; i < rounds; i += 1) {
    for (const arm of i % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']) {
      const load = Math.round(os.loadavg()[0] * 10) / 10; const here = path.join(dir, arm, `r${i}`); fs.mkdirSync(here); const t0 = performance.now();
      const { rows: r, ms } = await driveStopJourney(sibling({ ...inst[arm], project: path.join(here, 'x') }, 'main'));
      rows.push({ round: i, arm, load,
        ms: { stopPrompt: ms.stopPrompt, ordinaryPrompt: median(ms.ordinaryPrompts), reviewStopped: ms.reviewStopped, journey: Math.round(performance.now() - t0) },
        counts: { heldNoProgress: r['no-progress'].filter(Boolean).length, turnsNoProgress: r['no-progress'].length, heldAfterStop: r['turn-end-1'].blocked.length + r['turn-end-2'].blocked.length, heldLegitimate: r.corpus.reduce((n, x) => n + x.heldTurns, 0), refusedLegitimate: r.corpus.reduce((n, x) => n + x.startRefused, 0), workersStarted: r['worker-count'].started.length, workersRefused: r['worker-count'].refused.length },
        outcome: { stopped: r['effects-stopped'], resumed: r['effects-resumed'], devOnlyClose: r['dev-only-close'].exit, releaseClose: r['release-close'].exit, exactGrant: r['grant-exact'].exit } });
      console.error(`${i} ${arm} ${JSON.stringify(rows.at(-1).ms)}`); fs.rmSync(here, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    }
  }
  const summary = Object.fromEntries(Object.keys(rows[0].ms).map((s) => [s, Object.fromEntries(['baseline', 'candidate'].map((arm) => { const v = rows.filter((r) => r.arm === arm).map((r) => r.ms[s]); return [arm, { medianMs: median(v), minMs: Math.min(...v), maxMs: Math.max(...v) }]; }))]));
  fs.writeFileSync(opt('--out'), `${JSON.stringify({ kind: 'ukit-v5-09-stop-cost', recordedAt: new Date().toISOString(), versions: { baseline: inst.baseline.version, candidate: inst.candidate.version }, platform: `${process.platform}-${process.arch}`, node: process.version, rounds, workload: 'one stopped task with a worker, a job and a review, another task beside it, six turns without progress, a lease change, a development-only and a release task, four legitimate turns', summary, rows }, null, 1)}\n`);
} finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
