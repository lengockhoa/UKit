#!/usr/bin/env node
// Repo-only bench: replays git history and scores edit-graph hints computed from
// the PARENT tree only (no leakage). Not shipped (scripts/bench/** is excluded).
// Co-change evidence for a replayed commit is mined ONLY from the CO_MAX_COMMITS
// commits strictly before it (a sliding window over one `git log`), never from it
// or later history.
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import {
  CO_MAX_COMMITS, STRONG_CO, TIER_ORDER, coChangeFor, createCoChange, findTwinGroups, isTestPath as isLikelyTestFilePath, isTestSource,
  mentionCountsFor, parseCoChangeLog, rankTestsForSource, stemOf, tokenCounts,
} from '../../template_project/.claude/ukit/index/edit-graph.mjs';

const run = promisify(execFile);
const GIT_TIMEOUT_MS = 120_000; // per git call; the whole replay takes ~10 s
export const DEFAULT_WINDOW = '7815ba9d~400..7815ba9d';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CODE = new Set(['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.sh']);
const K = 3;

async function git(args, { allowFail = false } = {}) {
  try {
    return (await run('git', args, { cwd: ROOT, maxBuffer: 256 * 1024 * 1024, timeout: GIT_TIMEOUT_MS, killSignal: 'SIGKILL' })).stdout;
  } catch (error) {
    if (allowFail) return typeof error.stdout === 'string' ? error.stdout : '';
    throw error;
  }
}

export async function historyAvailable(window = DEFAULT_WINDOW) {
  try {
    await git(['rev-list', '--max-count=1', window]);
    return true;
  } catch {
    return false;
  }
}

async function listCommits(window) {
  const out = await git(['log', '--no-merges', '--format=@@%H %P', '--name-status', '--no-renames', window]);
  const commits = [];
  for (const block of out.split('@@').slice(1)) {
    const [head, ...lines] = block.split('\n');
    const [sha, parent] = head.trim().split(' ');
    const changes = lines.filter(Boolean).map((l) => {
      const [status, ...rest] = l.split('\t');
      return { status, path: rest.join('\t') };
    });
    if (parent && changes.length >= 2) commits.push({ sha, parent, changes });
  }
  return commits;
}

// File lists of the replayed commits plus CO_MAX_COMMITS older ones, newest first.
async function historyBefore(window, replayed) {
  const end = window.includes('..') ? window.split('..')[1] : window;
  const n = replayed + CO_MAX_COMMITS + 50; // merges/empty commits in the window use up slots
  const out = await git(['-c', 'core.quotePath=false', 'log', '--no-renames', '--name-only', '--format=@@%H', '-n', String(n), end]);
  return parseCoChangeLog(out);
}

async function blobShas(rev, paths) {
  const out = await git(['rev-parse', ...paths.map((p) => `${rev}:${p}`)], { allowFail: true });
  const lines = out.split('\n').filter((l) => /^[0-9a-f]{40}$/.test(l));
  return lines.length === paths.length ? lines : paths.map(() => null);
}

async function treeEntries(rev) {
  const out = await git(['ls-tree', '-r', '-l', rev]);
  const entries = [];
  for (const line of out.split('\n')) {
    const m = /^\d+ blob ([0-9a-f]+)\s+(\d+)\t(.*)$/.exec(line);
    if (m) entries.push({ path: m[3], size: Number(m[2]), hash: m[1] });
  }
  return entries;
}

// Token maps per blob sha (shared across commits), read with one `cat-file --batch`
// per call and tokenised by the SHIPPED tokenCounts, so "mention" matches the graph.
const tokenCache = new Map();
async function loadTokens(shas) {
  const need = [...new Set(shas)].filter((s) => !tokenCache.has(s));
  if (!need.length) return;
  const buf = await new Promise((resolve, reject) => {
    const child = spawn('git', ['cat-file', '--batch'], { cwd: ROOT, timeout: GIT_TIMEOUT_MS, killSignal: 'SIGKILL' });
    const chunks = [];
    child.stdout.on('data', (d) => chunks.push(d));
    child.on('error', reject);
    child.on('close', (code, signal) => {
      // A killed or failed git must not hand back a truncated buffer as bench data.
      if (code !== 0) reject(new Error(`git cat-file --batch failed (code ${code}, signal ${signal})`));
      else resolve(Buffer.concat(chunks));
    });
    child.stdin.on('error', () => {}); // EPIPE after a kill surfaces through 'close'
    child.stdin.end(`${need.join('\n')}\n`);
  });
  let pos = 0;
  for (const sha of need) {
    const eol = buf.indexOf(10, pos);
    const [, type, size] = buf.toString('utf8', pos, eol).split(' ');
    pos = eol + 1;
    const n = Number(size) || 0;
    tokenCache.set(sha, type === 'blob' && n <= 512 * 1024 ? tokenCounts(buf.toString('utf8', pos, pos + n)) : new Map());
    pos += n + 1;
  }
}

const newTestAcc = () => ({
  sources: 0, truth: 0, predicted: 0, hits: 0, commits: 0, commitsWithHit: 0,
  srcTruth: 0, srcHits: 0, srcCeil: 0, srcAny: 0, srcPred: 0, cCeil: 0,
});
const ratio = (a, b) => (b ? a / b : null);
const finishTests = (t, k = K) => ({
  k, sources: t.sources, truth: t.truth, predicted: t.predicted, hits: t.hits,
  recall: ratio(t.hits, t.truth), precision: ratio(t.hits, t.predicted),
  commits: t.commits, commitsWithHit: t.commitsWithHit, anyHit: ratio(t.commitsWithHit, t.commits),
  perSourceRecall: ratio(t.srcHits, t.srcTruth),
  // Fairer per-source view: share of sources that got at least one true test, and hits per hint shown.
  perSourceAnyHit: ratio(t.srcAny, t.sources),
  perSourcePrecision: ratio(t.srcHits, t.srcPred),
  // Oracles that always name min(K, true tests): best possible recall at this K.
  perSourceCeiling: ratio(t.srcCeil, t.srcTruth),
  perCommitCeiling: ratio(t.cCeil, t.truth),
});
const newTg = () => ({ sources: 0, withLine: 0, truth: 0, predicted: 0, hits: 0 });
const finishTg = (g) => ({
  sources: g.sources, withLine: g.withLine, coverage: ratio(g.withLine, g.sources),
  truth: g.truth, predicted: g.predicted, hits: g.hits,
  recall: ratio(g.hits, g.truth), precision: ratio(g.hits, g.predicted),
});

// Ranking variants scored next to the shipped default ('co'): STRONG_CO and tier order.
const GRID = {
  'strong=2': { strongCo: 2 },
  'strong=4': { strongCo: 4 },
  'name-before-weak': { order: ['both', 'strong', 'name', 'weak'] },
  'name-first': { order: ['both', 'name', 'strong', 'weak'] },
  'co-first': { order: ['strong', 'both', 'weak', 'name'] },
};
const TOGETHER_MINS = [1, 2, 3, 4];

// `base` = the 3.5.2 evidence without history; `co` = shipped ranking with co-change.
export async function runBench({ window = DEFAULT_WINDOW, coMinCount = 2, togetherMinCount = coMinCount, k = K, diagnose = false } = {}) {
  const commits = await listCommits(window);
  const history = await historyBefore(window, commits.length);
  const at = new Map(history.map((c, i) => [c.sha, i]));
  const model = createCoChange();
  let lo = history.length; // window of history indexes [lo, hi) currently inside the model
  let hi = history.length;
  const slideTo = (i) => { // model := history[i+1 .. i+CO_MAX_COMMITS]
    const want = Math.min(history.length, i + 1 + CO_MAX_COMMITS);
    while (hi > want) { hi -= 1; model.remove(history[hi].files); }
    while (lo > i + 1) { lo -= 1; model.add(history[lo].files); }
  };

  const m = { commits: 0, truth: 0, predicted: 0, hits: 0 };
  const rows = []; // diagnose: every candidate peer file per source, with the evidence a rule could use
  const variants = { base: {}, co: {}, ...Object.fromEntries(Object.entries(GRID).map(([n, t]) => [n, t])) };
  const acc = Object.fromEntries(Object.keys(variants).map((n) => [n, newTestAcc()]));
  const mins = [...new Set([...TOGETHER_MINS, togetherMinCount])];
  const tgs = Object.fromEntries(mins.map((n) => [n, [newTg(), newTg(), newTg()]])); // all, older half, newer half
  // Oldest replayed commit first so the sliding window only ever moves forward in time.
  const chrono = [...commits].reverse();
  // The per-commit git reads (parent tree, touched blob shas) do not depend on the model state: prefetch them
  // through a bounded pool so the replay is not serialised on git round-trips. Scoring below stays in order.
  const prefetch = new Map();
  {
    const todo = chrono.filter((c) => at.has(c.sha) && c.changes.some((x) => x.status === 'M' && CODE.has(path.posix.extname(x.path)) && !isLikelyTestFilePath(x.path)));
    let next = 0;
    await Promise.all(Array.from({ length: 8 }, async () => {
      while (next < todo.length) {
        const c = todo[next++];
        const touched = c.changes.filter((x) => x.status !== 'D').map((x) => x.path);
        const [entries, after] = await Promise.all([treeEntries(c.parent), blobShas(c.sha, touched)]);
        prefetch.set(c.sha, { entries, after });
      }
    }));
  }
  for (const [ci, c] of chrono.entries()) {
    if (!at.has(c.sha)) continue;
    slideTo(at.get(c.sha));
    const half = ci < chrono.length / 2 ? 1 : 2;
    const sources = c.changes.filter((x) => x.status === 'M' && CODE.has(path.posix.extname(x.path)) && !isLikelyTestFilePath(x.path));
    if (!sources.length) continue;
    m.commits += 1;
    const { entries, after } = prefetch.get(c.sha);
    const parentPaths = new Set(entries.map((e) => e.path));
    const testPaths = new Set([...parentPaths].filter((p) => isTestSource(p)));
    const testEntries = entries.filter((e) => testPaths.has(e.path) && e.size <= 512 * 1024);
    await loadTokens(testEntries.map((e) => e.hash));
    const tokens = new Map(testEntries.map((e) => [e.path, tokenCache.get(e.hash)]));
    const groups = findTwinGroups(entries);
    const groupOf = new Map();
    for (const g of groups) for (const p of g) groupOf.set(p, g);
    const touched = c.changes.filter((x) => x.status !== 'D').map((x) => x.path);
    const shas = new Map(touched.map((p, i) => [p, i]));
    const coTests = new Set(c.changes.filter((x) => x.status === 'M' && testPaths.has(x.path)).map((x) => x.path));
    const modified = new Set(c.changes.filter((x) => x.status === 'M').map((x) => x.path));
    const predicted = Object.fromEntries(Object.keys(variants).map((n) => [n, new Set()]));
    for (const src of sources) {
      const srcSha = after[shas.get(src.path)];
      const trueMirrors = touched.filter((p) => p !== src.path && !testPaths.has(p) && srcSha && after[shas.get(p)] === srcSha);
      const hinted = (groupOf.get(src.path) ?? []).filter((p) => p !== src.path);
      m.truth += trueMirrors.length;
      m.predicted += hinted.length;
      m.hits += hinted.filter((p) => trueMirrors.includes(p)).length;

      const exists = (p) => parentPaths.has(p);
      // "Changed together" line: top-K non-test, non-mirror co-changed files that exist.
      const mirrorSet = new Set(hinted);
      const truthFiles = [...modified].filter((p) => p !== src.path && parentPaths.has(p) && !isLikelyTestFilePath(p) && !mirrorSet.has(p));
      if (diagnose) {
        const cands = coChangeFor(model, src.path, { exists, minCount: 1 }).files.filter((p) => !mirrorSet.has(p.path));
        rows.push({
          half, avail: hi - lo, size: c.changes.length, tf: truthFiles.length, own: model.commitsOf(src.path), cands: cands.map((p) => ({ p: p.path, n: p.count, conf: p.confidence, pc: model.commitsOf(p.path), hit: truthFiles.includes(p.path) })),
        });
      }
      for (const mn of mins) {
        const together = coChangeFor(model, src.path, { exists, minCount: mn }).files
          .filter((p) => !mirrorSet.has(p.path)).slice(0, K).map((p) => p.path);
        for (const g of [tgs[mn][0], tgs[mn][half]]) {
          g.sources += 1;
          if (together.length) g.withLine += 1;
          g.truth += truthFiles.length;
          g.predicted += together.length;
          g.hits += together.filter((p) => truthFiles.includes(p)).length;
        }
      }

      if (!coTests.size) continue;
      const co = coChangeFor(model, src.path, { exists, minCount: coMinCount });
      const stem = stemOf(src.path);
      const common = {
        source: src.path,
        stemMatches: [...testPaths].filter((q) => stemOf(q) === stem),
        importingTests: [],
        mentionCounts: mentionCountsFor(src.path, tokens),
      };
      for (const [name, tuning] of Object.entries(variants)) {
        const top = name === 'base'
          ? rankTestsForSource(common).slice(0, k)
          : rankTestsForSource({ ...common, coTests: co.tests }, tuning).slice(0, k);
        const a = acc[name];
        for (const p of top) predicted[name].add(p);
        const hit = top.filter((p) => coTests.has(p)).length;
        a.sources += 1;
        a.srcTruth += coTests.size;
        a.srcCeil += Math.min(k, coTests.size);
        a.srcHits += hit;
        a.srcPred += top.length;
        if (hit > 0) a.srcAny += 1;
      }
    }
    // Per commit: union of each source's top-K hints vs the co-changed tests.
    if (coTests.size && sources.length) {
      for (const name of Object.keys(variants)) {
        const a = acc[name];
        const hit = [...predicted[name]].filter((p) => coTests.has(p)).length;
        a.commits += 1;
        a.truth += coTests.size;
        a.predicted += predicted[name].size;
        a.hits += hit;
        a.cCeil += Math.min(coTests.size, k * sources.length);
        if (hit > 0) a.commitsWithHit += 1;
      }
    }
  }
  return {
    window,
    mirrors: { commits: m.commits, truth: m.truth, predicted: m.predicted, hits: m.hits, recall: ratio(m.hits, m.truth), precision: ratio(m.hits, m.predicted) },
    tests: finishTests(acc.co, k),
    testsBaseline: finishTests(acc.base, k),
    grid: Object.fromEntries(Object.keys(GRID).map((n) => [n, finishTests(acc[n], k)])),
    together: { k: K, ...finishTg(tgs[togetherMinCount][0]) },
    togetherByMin: Object.fromEntries(mins.map((n) => [n, { all: finishTg(tgs[n][0]), older: finishTg(tgs[n][1]), newer: finishTg(tgs[n][2]) }])),
    ...(diagnose ? { rows } : {}),
    defaults: { strongCo: STRONG_CO, tierOrder: TIER_ORDER, coMinCount, togetherMinCount },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const wi = args.indexOf('--window');
  const window = wi >= 0 ? args[wi + 1] : DEFAULT_WINDOW;
  const ki = args.indexOf('--k');
  const result = await runBench({ window, ...(ki >= 0 ? { k: Number(args[ki + 1]) } : {}) });
  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const f = (v) => (v === null ? 'n/a' : v.toFixed(2));
    const kk = result.tests.k;
    console.log(`window: ${result.window}`);
    console.log(`mirrors: recall ${result.mirrors.hits}/${result.mirrors.truth} (${f(result.mirrors.recall)}), precision ${result.mirrors.hits}/${result.mirrors.predicted} (${f(result.mirrors.precision)})`);
    console.log('tests evidence: stem match + whole-token mentions (shipped matcher) [+ co-change mined strictly before each commit]; importing-tests evidence is NOT replayed');
    const line = (label, t) => `tests@${kk} ${label}: per-source recall ${f(t.perSourceRecall)}, any-hit ${f(t.perSourceAnyHit)}, precision ${f(t.perSourcePrecision)}; per-commit recall ${f(t.recall)}, precision ${f(t.precision)}, any hit ${t.commitsWithHit}/${t.commits} (${f(t.anyHit)})`;
    console.log(line('old (no co-change)', result.testsBaseline));
    console.log(line('new (with co-change)', result.tests));
    console.log(`tests@${kk} recall ceilings (oracle names min(K, true tests)): per-source ${f(result.tests.perSourceCeiling)}, per-commit ${f(result.tests.perCommitCeiling)}`);
    for (const [n, t] of Object.entries(result.grid)) console.log(line(`variant ${n}`, t));
    const g = result.together;
    console.log(`changed-together@${g.k} (min count ${result.defaults.togetherMinCount}): line on ${g.withLine}/${g.sources} sources (${f(g.coverage)}), precision ${g.hits}/${g.predicted} (${f(g.precision)}), recall ${g.hits}/${g.truth} (${f(g.recall)})`);
    for (const [n, h] of Object.entries(result.togetherByMin)) {
      console.log(`  together min=${n}: precision all ${f(h.all.precision)}, older half ${f(h.older.precision)}, newer half ${f(h.newer.precision)}; sources with a line ${f(h.all.coverage)}`);
    }
  }
}
