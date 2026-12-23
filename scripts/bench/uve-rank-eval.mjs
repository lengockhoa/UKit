#!/usr/bin/env node
// Chronological test-prioritisation eval over this repo's git history (UVE master §4).
// PROXY (honest): a "fix" commit = subject matches /fix/i. "Failing tests" proxy = test files that
// existed at the parent commit, were modified in the fix commit, and (in the fix commit's version)
// import a changed non-test source file directly or transitively. This is NOT real CI failure data.
// Features use only commits strictly before the evaluated commit (graph + sizes at parent, failure
// events from earlier fix commits). Durations: no timing history exists in git -> blob size proxy.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { rank } from '../../template_project/.claude/ukit/index/uve-rank.mjs';

const CODE = /\.(m?js|cjs|ts)$/;
const TEST = /(^|\/)tests?\/.*\.test\.(m?js|cjs|ts)$|\.test\.(m?js|cjs|ts)$/;
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 60_000 });

export function resolveSpec(from, spec, has) {
  if (!spec.startsWith('.')) return null;
  const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  for (const c of [base, `${base}.js`, `${base}.mjs`, `${base}.ts`, `${base}/index.js`, `${base}/index.mjs`]) if (has(c)) return c;
  return null;
}
export function parseImports(from, src, has) {
  const out = new Set();
  const re = /(?:from\s*|import\s*\(?\s*|require\(\s*)['"](\.[^'"]+)['"]/g;
  for (const m of src.matchAll(re)) { const r = resolveSpec(from, m[1], has); if (r) out.add(r); }
  return [...out];
}
// Read blobs of all code files at a commit through one cat-file --batch.
export function snapshot(cwd, commit) {
  const files = git(cwd, ['ls-tree', '-r', '--long', commit]).split('\n').filter(Boolean).map((l) => { const [meta, p] = l.split('\t'); const [, , sha, size] = meta.split(/\s+/); return { p, sha, size: +size }; }).filter((f) => CODE.test(f.p) && f.size < 400000);
  const r = spawnSync('git', ['cat-file', '--batch'], { cwd, input: files.map((f) => f.sha).join('\n') + '\n', maxBuffer: 1 << 29, timeout: 300_000 });
  if (r.error || r.signal || r.status !== 0 || !r.stdout) throw new Error(`git cat-file --batch failed: ${r.error?.message ?? r.signal ?? `exit ${r.status}`}`);
  const buf = r.stdout; let off = 0; const content = new Map();
  for (const f of files) {
    const nl = buf.indexOf(10, off); const sz = +buf.slice(off, nl).toString().split(' ')[2];
    content.set(f.p, buf.slice(nl + 1, nl + 1 + sz).toString('utf8')); off = nl + 1 + sz + 1;
  }
  return { files, content, sizes: Object.fromEntries(files.map((f) => [f.p, f.size])) };
}
export function graph(snap) {
  const set = new Set(snap.files.map((f) => f.p)); const items = [];
  for (const f of snap.files) for (const to of parseImports(f.p, snap.content.get(f.p), (c) => set.has(c))) items.push({ from: f.p, to });
  return { items };
}
export function reachesAny(imports, start, targets) {
  const adj = new Map(); for (const e of imports.items) { if (!adj.has(e.from)) adj.set(e.from, []); adj.get(e.from).push(e.to); }
  const seen = new Set([start]); const q = [start];
  while (q.length) { const f = q.shift(); if (targets.has(f)) return true; for (const t of adj.get(f) ?? []) if (!seen.has(t)) { seen.add(t); q.push(t); } }
  return false;
}
// Pure builder: commits oldest->newest [{sha,ts,subject,changed:[paths],isFix}]; label(c)->relevant tests (may read repo).
// Guarantee: failure events passed for commit i come only from commits j<i (no future leakage).
export function buildDataset(commits, label) {
  const events = {}; const out = [];
  for (let i = 0; i < commits.length; i++) {
    const c = commits[i];
    if (c.isFix) {
      const relevant = label(c);
      if (relevant.length) out.push({ sha: c.sha, ts: c.ts, relevant, failuresBefore: JSON.parse(JSON.stringify(events)) });
      for (const t of relevant) (events[t] ??= []).push(c.ts);
    }
  }
  return out;
}

export function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

async function main() {
  const cwd = process.cwd();
  const N = 300;
  const log = git(cwd, ['log', '--first-parent', `-${N}`, '--format=%H%x09%ct%x09%s']).trim().split('\n').map((l) => { const [sha, ts, ...s] = l.split('\t'); return { sha, ts: +ts * 1000, subject: s.join('\t') }; }).reverse();
  for (const c of log) {
    c.changed = git(cwd, ['diff-tree', '--no-commit-id', '--name-only', '-r', '-m', '--first-parent', c.sha]).split('\n').filter(Boolean);
    c.isFix = /fix/i.test(c.subject);
  }
  const cache = new Map();
  const label = (c) => {
    const parent = `${c.sha}^`;
    const pSnap = snapshot(cwd, parent); const cSnap = snapshot(cwd, c.sha);
    cache.set(c.sha, pSnap);
    const src = new Set(c.changed.filter((f) => CODE.test(f) && !TEST.test(f)));
    if (!src.size) return [];
    const cg = graph(cSnap);
    return c.changed.filter((f) => TEST.test(f) && pSnap.sizes[f] != null && cSnap.sizes[f] != null && reachesAny(cg, f, src));
  };
  const ds = buildDataset(log, label);
  const strategies = ['existing', 'random', 'shortest', 'dependency', 'history', 'combined'];
  const acc = Object.fromEntries(strategies.map((s) => [s, { pct: [], apfd: [], ms: [] }]));
  const rows = [];
  for (const d of ds) {
    const c = log.find((x) => x.sha === d.sha);
    const snap = cache.get(d.sha); // parent snapshot: strictly before commit
    const all = snap.files.map((f) => f.p).filter((f) => TEST.test(f)).sort();
    const rel = new Set(d.relevant);
    const imports = graph(snap);
    const changedSrc = c.changed.filter((f) => snap.sizes[f] != null && !TEST.test(f)); // src-only: changed test files would trivially be the label
    const ctx = { changed: changedSrc, imports, failures: d.failuresBefore, now: d.ts, sizes: snap.sizes };
    const n = all.length;
    const score = (order) => { const pos = order.findIndex((f) => rel.has(f)) + 1; return { pct: pos / n, apfd: 1 - pos / n + 1 / (2 * n) }; };
    const run = {
      existing: () => all,
      random: null,
      shortest: () => rank(all, { ...ctx, mode: 'short' }).order,
      dependency: () => rank(all, { ...ctx, mode: 'dep' }).order,
      history: () => rank(all, { ...ctx, mode: 'hist' }).order,
      combined: () => rank(all, { ...ctx, mode: 'combined' }).order,
    };
    for (const s of strategies) {
      if (s === 'random') {
        const r = []; const t0 = performance.now();
        for (let k = 0; k < 20; k++) { const rnd = mulberry(1000 + k + Number(d.sha.slice(0, 6) ? parseInt(d.sha.slice(0, 6), 16) : 0)); const o = [...all]; for (let i = o.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [o[i], o[j]] = [o[j], o[i]]; } r.push(score(o)); }
        acc.random.pct.push(r.reduce((a, b) => a + b.pct, 0) / 20); acc.random.apfd.push(r.reduce((a, b) => a + b.apfd, 0) / 20); acc.random.ms.push((performance.now() - t0) / 20);
        continue;
      }
      const t0 = performance.now(); const order = run[s](); const ms = performance.now() - t0;
      const sc = score(order); acc[s].pct.push(sc.pct); acc[s].apfd.push(sc.apfd); acc[s].ms.push(ms);
    }
    rows.push({ sha: d.sha.slice(0, 10), tests: n, relevant: d.relevant.length, priorFailureFiles: Object.keys(d.failuresBefore).length });
  }
  const mean = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const summary = Object.fromEntries(strategies.map((s) => [s, { meanFirstRelevantPercentile: mean(acc[s].pct), medianFirstRelevantPercentile: median(acc[s].pct), meanAPFD: mean(acc[s].apfd), meanRankMs: mean(acc[s].ms) }]));
  const better = summary.combined.meanAPFD > summary.dependency.meanAPFD + 0.005;
  const date = new Date().toISOString().slice(0, 10);
  const doc = { date, measured: true, commitsScanned: log.length, fixCommits: log.filter((c) => c.isFix).length, evaluatedCommits: ds.length, proxy: 'relevant = tests existing at parent, modified in the fix commit, transitively importing a changed non-test source file (not real CI failures). Durations = blob size proxy (no timing history in git). CIRCULARITY CAVEAT: the label is derived from the same import relation dependency-distance ranks by, so dependency scores near-perfect by construction; it shows the ranker works, not real-world failure prediction. Import graph = static relative imports regex; string-path references not captured.', summary, combinedBetterThanDependency: better, recommendation: better ? 'combined improves APFD > 0.005 over dependency-distance; keep it only if it holds on more data.' : 'combined is NOT meaningfully better than dependency-distance; keep deterministic simplest (dependency distance, size tie-break).', rows };
  const dir = path.join(cwd, 'docs/release/uve-evidence'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `rank-eval-${date}.json`), JSON.stringify(doc, null, 2) + '\n');
  console.log(`evaluated ${ds.length} fix commits of ${doc.fixCommits}/${log.length}`);
  console.log('strategy     meanPct  medPct   APFD    rankMs');
  const fx = (x, n) => (typeof x === 'number' ? x.toFixed(n) : 'n/a'); // no evaluated commits -> median is null
  for (const s of strategies) { const v = summary[s]; console.log(`${s.padEnd(12)} ${fx(v.meanFirstRelevantPercentile, 3)}    ${fx(v.medianFirstRelevantPercentile, 3)}    ${fx(v.meanAPFD, 3)}   ${fx(v.meanRankMs, 2)}`); }
  console.log(doc.recommendation);
}
if (import.meta.url === `file://${process.argv[1]}`) main();
