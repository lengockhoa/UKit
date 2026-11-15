#!/usr/bin/env node
// Repo-only bench: replays git history and scores edit-graph hints computed from
// the PARENT tree only (no leakage). Not shipped (scripts/bench/** is excluded).
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

import {
  findTwinGroups, isTestPath as isLikelyTestFilePath, isTestSource, mentionCountsFor, rankTestsForSource, stemOf, tokenCounts,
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

export async function runBench({ window = DEFAULT_WINDOW } = {}) {
  const commits = await listCommits(window);
  const m = { commits: 0, truth: 0, predicted: 0, hits: 0 };
  const t = { sources: 0, truth: 0, predicted: 0, hits: 0, commits: 0, commitsWithHit: 0, srcTruth: 0, srcHits: 0 };
  for (const c of commits) {
    const sources = c.changes.filter((x) => x.status === 'M' && CODE.has(path.posix.extname(x.path)) && !isLikelyTestFilePath(x.path));
    if (!sources.length) continue;
    m.commits += 1;
    const entries = await treeEntries(c.parent);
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
    const after = await blobShas(c.sha, touched);
    const coTests = new Set(c.changes.filter((x) => x.status === 'M' && testPaths.has(x.path)).map((x) => x.path));
    const predictedTests = new Set();
    for (const src of sources) {
      const srcSha = after[shas.get(src.path)];
      const trueMirrors = touched.filter((p) => p !== src.path && !testPaths.has(p) && srcSha && after[shas.get(p)] === srcSha);
      const hinted = (groupOf.get(src.path) ?? []).filter((p) => p !== src.path);
      m.truth += trueMirrors.length;
      m.predicted += hinted.length;
      m.hits += hinted.filter((p) => trueMirrors.includes(p)).length;

      if (!coTests.size) continue;
      const stem = stemOf(src.path);
      const top = rankTestsForSource({
        source: src.path,
        stemMatches: [...testPaths].filter((q) => stemOf(q) === stem),
        importingTests: [],
        mentionCounts: mentionCountsFor(src.path, tokens),
      }).slice(0, K);
      for (const p of top) predictedTests.add(p);
      t.sources += 1;
      t.srcTruth += coTests.size;
      t.srcHits += top.filter((p) => coTests.has(p)).length;
    }
    // Per commit: union of each source's top-K hints vs the co-changed tests.
    if (coTests.size && sources.length) {
      const hit = [...predictedTests].filter((p) => coTests.has(p)).length;
      t.commits += 1;
      t.truth += coTests.size;
      t.predicted += predictedTests.size;
      t.hits += hit;
      if (hit > 0) t.commitsWithHit += 1;
    }
  }
  const ratio = (a, b) => (b ? a / b : null);
  return {
    window,
    mirrors: { commits: m.commits, truth: m.truth, predicted: m.predicted, hits: m.hits, recall: ratio(m.hits, m.truth), precision: ratio(m.hits, m.predicted) },
    tests: {
      k: K, sources: t.sources, truth: t.truth, predicted: t.predicted, hits: t.hits,
      recall: ratio(t.hits, t.truth), precision: ratio(t.hits, t.predicted),
      commits: t.commits, commitsWithHit: t.commitsWithHit, anyHit: ratio(t.commitsWithHit, t.commits),
      perSourceRecall: ratio(t.srcHits, t.srcTruth),
    },
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const wi = args.indexOf('--window');
  const window = wi >= 0 ? args[wi + 1] : DEFAULT_WINDOW;
  const result = await runBench({ window });
  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    const f = (v) => (v === null ? 'n/a' : v.toFixed(2));
    console.log(`window: ${result.window}`);
    console.log(`mirrors: recall ${result.mirrors.hits}/${result.mirrors.truth} (${f(result.mirrors.recall)}), precision ${result.mirrors.hits}/${result.mirrors.predicted} (${f(result.mirrors.precision)})`);
    console.log('tests evidence: stem match + whole-token mentions (shipped matcher); importing-tests evidence is NOT replayed (only adds evidence in the shipped graph)');
    console.log(`tests@${K} per-source-file recall (each source's top ${K} vs ALL co-changed tests; weaker, informational): ${f(result.tests.perSourceRecall)}`);
    console.log(`tests@${K} per-commit: recall ${f(result.tests.recall)}, precision ${f(result.tests.precision)}, commits with any hit ${result.tests.commitsWithHit}/${result.tests.commits} (${f(result.tests.anyHit)})`);
  }
}
