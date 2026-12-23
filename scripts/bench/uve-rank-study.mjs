#!/usr/bin/env node
// Does a small trained ranker order tests better than the fixed rules? Walk-forward over this repository's history: the model
// that orders the tests of one fix commit has seen only fix commits before it, and every arm is scored on the same commits.
// The label is the proxy of uve-rank-eval.mjs (no CI failure data exists in git): it is derived from imports, so import
// distance has an advantage by construction. Nothing here is loaded by the shipped ranker.
//   node scripts/bench/uve-rank-study.mjs [--commits 300] [--out <file>]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { highImpactOf } from '../../template_project/.claude/ukit/index/uve.mjs';
import { rank } from '../../template_project/.claude/ukit/index/uve-rank.mjs';
import { buildDataset, graph, mulberry, reachesAny, snapshot } from './uve-rank-eval.mjs';

export const FEATURES = Object.freeze(['distance', 'failureHistory', 'size', 'criticality', 'contractExposure']);
export const MODEL = Object.freeze({ name: 'logistic-1', featureSchema: 1, features: FEATURES, iterations: 200, rate: 0.5, l2: 0.01, negativesPerCommit: 40, minimumTrainingCommits: 8 });
const CODE = /\.(m?js|cjs|ts)$/; const TEST = /\.test\.(m?js|cjs|ts)$/;
const CONTRACT = /(^|[/._-])(contracts?|schemas?|manifests?|protocol|api)([/._-]|$)/i;

/** What is known about each test before the commit is tried: from the parent's tree and from earlier commits only. */
export function featuresOf({ tests, changed, imports, failures, now, sizes }) {
  const { explain } = rank(tests, { changed, imports, failures, now, sizes });
  const direct = new Map(); for (const e of imports.items) { if (!direct.has(e.from)) direct.set(e.from, []); direct.get(e.from).push(e.to); }
  const near = (f, hit) => [f, ...(direct.get(f) ?? [])].some(hit) ? 1 : 0;
  return new Map(tests.map((f) => [f, [explain[f].dep, explain[f].hist, Math.log2(1 + (sizes[f] ?? 0)) / 20, near(f, (x) => highImpactOf(x) !== null), near(f, (x) => CONTRACT.test(x))]]));
}

const sigmoid = (z) => 1 / (1 + Math.exp(-z));
export const score = (model, x) => sigmoid(model.bias + model.weights.reduce((s, w, i) => s + w * (x[i] - model.mean[i]) / model.sd[i], 0));
/** Logistic regression on standardised features, both classes weighted alike. rows: [{ x, y }]. */
export function fit(rows, { iterations, rate, l2 } = MODEL) {
  const k = rows[0].x.length; const mean = Array(k).fill(0); const sd = Array(k).fill(0);
  for (const r of rows) r.x.forEach((v, i) => { mean[i] += v / rows.length; });
  for (const r of rows) r.x.forEach((v, i) => { sd[i] += (v - mean[i]) ** 2 / rows.length; });
  sd.forEach((v, i) => { sd[i] = Math.sqrt(v) || 1; });
  const pos = rows.filter((r) => r.y).length; const share = [0.5 / (rows.length - pos || 1), 0.5 / (pos || 1)];
  const model = { bias: 0, weights: Array(k).fill(0), mean, sd };
  for (let n = 0; n < iterations; n += 1) {
    const g = Array(k).fill(0); let b = 0;
    for (const { x, y } of rows) { const e = (score(model, x) - y) * share[y]; b += e; for (let i = 0; i < k; i += 1) g[i] += e * (x[i] - mean[i]) / sd[i]; }
    model.bias -= rate * b; for (let i = 0; i < k; i += 1) model.weights[i] -= rate * (g[i] + l2 * model.weights[i]);
  }
  return model;
}

const place = (order, relevant) => { const at = order.findIndex((f) => relevant.has(f)) + 1; return 1 - at / order.length + 1 / (2 * order.length); };
/**
 * samples, oldest first: { id, ts, tests, relevant, ctx }. For each one with enough history: train on the samples before it,
 * order its tests with every arm, score the place of the first relevant test.
 */
export function walkForward(samples, { config = MODEL, onModel = () => {} } = {}) {
  const rows = []; const out = [];
  samples.forEach((s, i) => {
    const relevant = new Set(s.relevant); const ctx = { ...s.ctx, now: s.ts }; const x = featuresOf({ tests: s.tests, ...ctx });
    if (i >= config.minimumTrainingCommits) {
      const t0 = performance.now(); const model = fit(rows, config); const trainMs = performance.now() - t0; onModel(model, i);
      const t1 = performance.now(); const p = new Map(s.tests.map((f) => [f, score(model, x.get(f))])); const learned = [...s.tests].sort((a, b) => p.get(b) - p.get(a) || (a < b ? -1 : 1)); const inferenceMs = performance.now() - t1;
      const by = (mode) => rank(s.tests, { ...ctx, mode }).order; const rnd = mulberry(7 + i); let random = 0;
      for (let k = 0; k < 20; k += 1) { const o = [...s.tests]; for (let n = o.length - 1; n > 0; n -= 1) { const j = Math.floor(rnd() * (n + 1)); [o[n], o[j]] = [o[j], o[n]]; } random += place(o, relevant) / 20; }
      out.push({ id: s.id, ts: s.ts, trainedOn: samples.slice(0, i).map((q) => q.id), trainedUntil: samples[i - 1].ts, tests: s.tests.length, trainMs, inferenceMs, weights: model.weights,
        apfd: { listed: place(s.tests, relevant), random, shortest: place(by('short'), relevant), distance: place(by('dep'), relevant), shipped: place(by('combined'), relevant), learned: place(learned, relevant) } });
    }
    const rnd = mulberry(1000 + i); const rest = s.tests.filter((f) => !relevant.has(f)); // rows for later commits only
    for (const f of s.relevant) rows.push({ x: x.get(f), y: 1 });
    for (let n = 0; n < Math.min(config.negativesPerCommit, rest.length); n += 1) rows.push({ x: x.get(rest[Math.floor(rnd() * rest.length)]), y: 0 });
  });
  return out;
}

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
/** 95% interval of the mean, by resampling the commits (fixed seed). */
export function interval(diffs, rounds = 4000) {
  const rnd = mulberry(99); const means = Array.from({ length: rounds }, () => mean(diffs.map(() => diffs[Math.floor(rnd() * diffs.length)]))).sort((a, b) => a - b);
  return [means[Math.floor(rounds * 0.025)], means[Math.ceil(rounds * 0.975) - 1]];
}
/**
 * Keep a trained component only when it beats the best simple rule by more than the margin on average, on more commits than it
 * loses, and by a difference that resampling can tell from zero.
 */
export function decide(results, margin = 0.005) {
  const arms = Object.keys(results[0].apfd); const apfd = Object.fromEntries(arms.map((a) => [a, mean(results.map((r) => r.apfd[a]))]));
  const best = arms.filter((a) => a !== 'learned').sort((a, b) => apfd[b] - apfd[a])[0]; const diffs = results.map((r) => r.apfd.learned - r.apfd[best]);
  const wins = diffs.filter((d) => d > 0).length; const losses = diffs.filter((d) => d < 0).length; const gain = apfd.learned - apfd[best]; const gain95 = interval(diffs);
  return { apfd, bestSimpleRule: best, margin, gain, gain95, wins, losses, retain: gain > margin && wins > losses && gain95[0] > 0 };
}
const RULE_NOTE = 'The interval was added to the rule after the first full run: margin and win count alone would have kept the model (gain 0.0059, 91 wins, 85 losses) although the median difference is 0.';

function main(argv) {
  const opt = (n, d) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
  const cwd = process.cwd(); const git = (...a) => execFileSync('git', a, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 60_000 });
  const log = git('log', '--first-parent', `-${Number(opt('--commits', 300))}`, '--format=%H%x09%ct%x09%s').trim().split('\n').map((l) => { const [sha, ts, ...s] = l.split('\t'); return { sha, ts: Number(ts) * 1000, subject: s.join('\t') }; }).reverse();
  for (const c of log) { c.changed = git('diff-tree', '--no-commit-id', '--name-only', '-r', '-m', '--first-parent', c.sha).split('\n').filter(Boolean); c.isFix = /fix/i.test(c.subject); }
  const trees = new Map();
  const label = (c) => {
    const src = new Set(c.changed.filter((f) => CODE.test(f) && !TEST.test(f))); if (!src.size) return [];
    const before = snapshot(cwd, `${c.sha}^`); const after = snapshot(cwd, c.sha); const g = graph(after);
    const rel = c.changed.filter((f) => TEST.test(f) && before.sizes[f] != null && after.sizes[f] != null && reachesAny(g, f, src));
    if (rel.length) trees.set(c.sha, { tests: before.files.map((f) => f.p).filter((f) => TEST.test(f)).sort(), imports: graph(before), sizes: before.sizes, changed: [...src].filter((f) => before.sizes[f] != null) });
    return rel;
  };
  const samples = buildDataset(log, label).map((d) => { const { tests, ...t } = trees.get(d.sha); return { id: d.sha.slice(0, 12), ts: d.ts, relevant: d.relevant, tests, ctx: { ...t, failures: d.failuresBefore } }; });
  let last = null; const results = walkForward(samples, { onModel: (m) => { last = m; } });
  const doc = { schema: 1, kind: 'uve-rank-study', date: new Date().toISOString(), head: git('rev-parse', 'HEAD').trim(), history: { commits: log.length, fixCommits: log.filter((c) => c.isFix).length, labelled: samples.length, evaluated: results.length },
    label: 'proxy: tests changed in a fix commit that import a source file changed with them. Not recorded failures, and derived from imports, so import distance has an advantage by construction.',
    model: { ...MODEL, last }, decision: decide(results), ruleNote: RULE_NOTE, overhead: { meanTrainMs: mean(results.map((r) => r.trainMs)), meanInferenceMs: mean(results.map((r) => r.inferenceMs)) }, results: results.map(({ trainedOn, ...r }) => ({ ...r, trainedOn: trainedOn.length })) };
  const text = `${JSON.stringify(doc, null, 1)}\n`; const out = opt('--out'); if (out) fs.writeFileSync(path.resolve(out), text);
  console.log(JSON.stringify({ history: doc.history, decision: doc.decision, overhead: doc.overhead, weights: last.weights }, null, 1));
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
