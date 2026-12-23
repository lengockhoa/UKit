#!/usr/bin/env node
// Repo-only observation harness (V5-20): the time of the language steps, both INSTALLED packages on the same two masters.
// Rounds are interleaved and the package that goes first alternates, so host load falls on both; every sample is kept.
//   node scripts/e2e/v5-language-cost-installed.mjs --baseline @ngockhoale/ukit@5.2.83 --candidate <tgz> [--rounds 8] --out file.json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MASTER, openArm, openLanguage, REPORT } from './v5-language-journey-installed.mjs';

const opt = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-langcost-')); const arms = {};
for (const [id, spec] of [['baseline', opt('--baseline')], ['candidate', opt('--candidate')]]) { const w = path.join(work, id); fs.mkdirSync(w); arms[id] = openLanguage({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work: w }); }
const rows = [];
function round(id, r) {
  for (const lang of ['en', 'vi']) {
    const a = openArm(arms[id], `${lang}-${r}`); const exits = {}; const step = (n, fn) => { exits[n] = a.timed(n, fn).exit ?? 0; };
    fs.mkdirSync(path.join(a.root, '.ukit/in'), { recursive: true }); fs.writeFileSync(path.join(a.root, '.ukit/in/e.md'), MASTER.english); fs.writeFileSync(path.join(a.root, '.ukit/in/r.md'), REPORT.vi);
    step('admit', () => a.prompt('owner', MASTER[lang])); step('reserve', () => a.m('w1', 'normalize', '--prompt', 'P-1', '--reserve'));
    if (lang === 'vi') { step('store', () => a.m('w1', 'normalize', '--prompt', 'P-1', '--file', '.ukit/in/e.md')); step('reuse', () => a.m('w2', 'normalize', '--prompt', 'P-1')); }
    step('restore', () => a.m('next', 'restore')); step('report', () => a.m('owner', 'reply-check', '--owner-report', '--file', '.ukit/in/r.md'));
    rows.push({ round: r, arm: id, lang, load1: +os.loadavg()[0].toFixed(1), calls: a.records().reduce((n, x) => n + x.calls, 0), exits, ms: a.ms }); fs.rmSync(a.root, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}
try {
  const n = Number(opt('--rounds', 8)); for (let r = 0; r < n; r += 1) for (const id of r % 2 ? ['candidate', 'baseline'] : ['baseline', 'candidate']) round(id, r);
  const summary = {}; for (const lang of ['en', 'vi']) { summary[lang] = {}; for (const s of Object.keys(rows.find((x) => x.lang === lang).ms)) summary[lang][s] = Object.fromEntries(Object.keys(arms).map((id) => { const v = rows.filter((x) => x.arm === id && x.lang === lang).map((x) => x.ms[s]); return [id, { n: v.length, medianMs: +median(v).toFixed(1), minMs: Math.min(...v), maxMs: Math.max(...v) }]; })); }
  fs.writeFileSync(opt('--out'), `${JSON.stringify({ kind: 'ukit-v5-20-language-cost-installed', origin: 'replay', recordedAt: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, node: process.version, cpus: os.cpus().length, versions: Object.fromEntries(Object.entries(arms).map(([k, v]) => [k, v.inst.version])), workload: 'the same two four-requirement masters and the same commands in a fresh copy of the installed project per round', summary, rows }, null, 1)}\n`);
} finally { fs.rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); }
