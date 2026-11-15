#!/usr/bin/env node
// Source-index gold bench (repo-only; scripts/bench/** is excluded from the npm package).
//
// Runs every query in scripts/bench/indexGold.json through the code path the
// `ukit index query` CLI uses, in-process:
//   queryCodeIndex({ rootDir, query, limit: 5 })   from src/index/queryIndex.js
//   getFileOutline({ rootDir, filePath, limit: Infinity }) for the top 3 files
// This is the same pair of functions (same names, same arguments) that
// template_project/.claude/ukit/index/query-index.mjs calls from its own copy
// in lib/index-core.mjs. The "rendered result" is rebuilt here with the exact
// line format of that script (rank line, tests/reasons lines, outline of at
// most 12 symbols for the top 3 files) so its byte size is what an agent reads.
//
// Metrics (per category and overall):
//   top1 / top3 / mrr  strict: only the `expect` files count
//   lenient*           also accepts `alsoAccept` mirrors (template_project copies)
//   lineHit            a rendered outline line of an expected file lies inside the
//                      expected range (queries that carry a range only)
//   mirrorOverOriginal queries where a mirror ranked above every original
//   latency / size     median and p95 ms; median rendered bytes (timing is NOT
//                      deterministic and is kept under `timing`)
// Also: declared-function coverage under src/ (see measureCoverage).
//
// Usage: node scripts/bench/index-gold.mjs [--root <dir>] [--json <path>] [--no-build]

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const GOLD_PATH = path.join(REPO_ROOT, 'scripts/bench/indexGold.json');
const LIMIT = 5;
const OUTLINE_TOP_FILES_LIMIT = 3;
const OUTLINE_SYMBOLS_LIMIT = 12;

export function loadGold(goldPath = GOLD_PATH) {
  return JSON.parse(fs.readFileSync(goldPath, 'utf8'));
}

const round = (n, d = 4) => Number(n.toFixed(d));
const median = (xs) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const percentile = (xs, p) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
};

// Corpus resolution. The anchor text is the source of truth; stored `range` / `siteLine`
// numbers are hints only. Each anchor is located in the current expect[0] file and the
// range/siteLine are shifted by (found line - hint line), preserving range length.
// Optional `occurrence` (0-based) disambiguates an anchor that appears several times.
// Defects: missing-file, anchor-not-found, anchor-ambiguous (>1 match, no `occurrence`),
// anchor-occurrence-out-of-range.
export function resolveCorpus(gold, root) {
  const defects = [];
  const lines = new Map();
  const read = (f) => {
    if (!lines.has(f)) {
      const abs = path.join(root, f);
      lines.set(f, fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8').split('\n') : null);
    }
    return lines.get(f);
  };
  const queries = gold.queries.map((q) => {
    const files = [...q.expect, ...(q.alsoAccept ?? []).map((a) => a.file)];
    for (const f of files) {
      if (!read(f)) defects.push({ id: q.id, defect: 'missing-file', file: f });
    }
    if (!q.anchor) return q;
    const L = read(q.expect[0]);
    if (!L) return q;
    const matches = [];
    L.forEach((text, i) => { if (text.includes(q.anchor)) matches.push(i + 1); });
    if (matches.length === 0) {
      defects.push({ id: q.id, defect: 'anchor-not-found', file: q.expect[0], anchor: q.anchor });
      return q;
    }
    let found;
    if (q.occurrence !== undefined) {
      found = matches[q.occurrence];
      if (found === undefined) {
        defects.push({ id: q.id, defect: 'anchor-occurrence-out-of-range', file: q.expect[0], anchor: q.anchor, matches: matches.length });
        return q;
      }
    } else if (matches.length > 1) {
      defects.push({ id: q.id, defect: 'anchor-ambiguous', file: q.expect[0], anchor: q.anchor, lines: matches });
      return q;
    } else {
      found = matches[0];
    }
    const hint = q.siteLine ?? q.range?.[0];
    if (hint === undefined) return q;
    const delta = found - hint;
    return {
      ...q,
      ...(q.siteLine !== undefined ? { siteLine: q.siteLine + delta } : {}),
      ...(q.range ? { range: [q.range[0] + delta, q.range[1] + delta] } : {}),
    };
  });
  return { queries, defects };
}

export function checkCorpus(gold, root) {
  return resolveCorpus(gold, root).defects;
}

function renderResult(query, results, outlines) {
  const out = [`[ukit:index:query] top ${results.length} matches for: ${query}`];
  results.forEach((item, idx) => {
    out.push(`${idx + 1}. ${item.filePath} (score=${item.score})`);
    if ((item.tests ?? []).length > 0) out.push(`   tests: ${item.tests.slice(0, 2).join(', ')}`);
    if ((item.reasons ?? []).length > 0) out.push(`   reasons: ${item.reasons.join(', ')}`);
    const outline = idx < OUTLINE_TOP_FILES_LIMIT ? outlines[idx] : [];
    if (outline.length > 0) {
      const shown = outline.slice(0, OUTLINE_SYMBOLS_LIMIT);
      const remaining = outline.length - shown.length;
      const labels = shown.map((o) => String(o.line));
      if (remaining > 0) labels.push(`+${remaining}`);
      const w = Math.max(...labels.map((l) => l.length)) + 1;
      out.push('   outline:');
      for (const o of shown) out.push(`   ${String(o.line).padStart(w)}: ${o.signature ?? o.name}`);
      if (remaining > 0) out.push(`   ${`+${remaining}`.padStart(w)} more symbols`);
    }
  });
  return out.join('\n') + '\n';
}

function summarize(rows) {
  const n = rows.length;
  const frac = (k) => (n === 0 ? 0 : round(rows.filter((r) => r[k]).length / n));
  const rr = (key) => (n === 0 ? 0 : round(rows.reduce((s, r) => s + (r[key] ? 1 / r[key] : 0), 0) / n));
  const lineRows = rows.filter((r) => r.hasRange);
  const mirrorRows = rows.filter((r) => r.hasMirror);
  return {
    queries: n,
    top1: frac('top1'),
    top3: frac('top3'),
    mrr: rr('rank'),
    lenientTop1: frac('lTop1'),
    lenientTop3: frac('lTop3'),
    lenientMrr: rr('lRank'),
    lineHit: lineRows.length === 0 ? null : round(lineRows.filter((r) => r.lineHit).length / lineRows.length),
    lineHitQueries: lineRows.length,
    mirrorQueries: mirrorRows.length,
    mirrorOverOriginal: mirrorRows.filter((r) => r.mirrorOver).length,
  };
}

// Declared-function coverage. Independent of the index: a line-based regex count of
//   (a) `function name(` declarations (export/default/async/generator allowed, any indent)
//   (b) class methods: an indented `[static] [async] [*] name(args) {` line inside a file
//       that contains a `class` keyword, excluding control-flow keywords.
// Arrow-function consts and object-literal methods are NOT counted. Unit = distinct
// (file, name) pair under src/. Covered = the pair appears in .cache/index/symbols.json
// (any type); outlineVisible = also returned by getFileOutline (what an agent sees).
export async function measureCoverage(root, { getFileOutline }) {
  const srcFiles = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else if (/\.(js|mjs|cjs)$/.test(e.name)) srcFiles.push(f);
    }
  };
  walk(path.join(root, 'src'));
  srcFiles.sort();
  const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'with', 'constructor']);
  const declared = new Set();
  for (const abs of srcFiles) {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    const text = fs.readFileSync(abs, 'utf8');
    const hasClass = /^\s*(export\s+)?(default\s+)?class\s/m.test(text);
    for (const line of text.split('\n')) {
      const fn = line.match(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/);
      if (fn) { declared.add(`${rel}\0${fn[1]}`); continue; }
      if (hasClass) {
        const m = line.match(/^\s+(?:static\s+)?(?:async\s+)?\*?\s*([A-Za-z_$#][\w$]*)\s*\([^)]*\)\s*\{\s*$/);
        if (m && !KEYWORDS.has(m[1])) declared.add(`${rel}\0${m[1]}`);
      }
    }
  }
  const symbols = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/symbols.json'), 'utf8'));
  const indexed = new Set((symbols.items ?? []).map((i) => `${i.filePath}\0${i.name}`));
  const outlineByFile = new Map();
  let covered = 0;
  let visible = 0;
  for (const key of declared) {
    const [file, name] = key.split('\0');
    if (indexed.has(key)) covered += 1;
    if (!outlineByFile.has(file)) {
      outlineByFile.set(file, new Set((await getFileOutline({ rootDir: root, filePath: file, limit: Infinity })).map((o) => o.name)));
    }
    if (outlineByFile.get(file).has(name)) visible += 1;
  }
  const total = declared.size;
  return {
    method: 'distinct (file,name) pairs under src/ from regex over `function name(` declarations and indented class-method lines; arrow consts excluded; covered = pair present in symbols.json; outlineVisible = pair returned by getFileOutline',
    sourceFiles: srcFiles.length,
    declared: total,
    covered,
    coverage: total === 0 ? 0 : round(covered / total),
    outlineVisible: visible,
    outlineVisibleCoverage: total === 0 ? 0 : round(visible / total),
  };
}

export async function runGold({ root = REPO_ROOT, goldPath = GOLD_PATH, build = true } = {}) {
  const gold = loadGold(goldPath);
  const imp = (rel) => import(pathToFileURL(path.join(REPO_ROOT, rel)).href);
  const { queryCodeIndex, getFileOutline, queryMatchedSymbolNames } = await imp('src/index/queryIndex.js');
  if (build) {
    const { buildCodeIndex } = await imp('src/index/buildIndex.js');
    await buildCodeIndex({ rootDir: root });
  }
  const { queries: resolvedQueries, defects } = resolveCorpus(gold, root);
  const bad = new Set(defects.map((d) => d.id));

  // Warm module/artifact caches so latency reflects steady-state queries.
  await queryCodeIndex({ rootDir: root, query: 'warmup', limit: LIMIT });

  const rows = [];
  const detail = [];
  const latencies = [];
  const sizes = [];
  for (const q of resolvedQueries) {
    if (bad.has(q.id)) continue;
    const t0 = process.hrtime.bigint();
    const results = [...(await queryCodeIndex({ rootDir: root, query: q.query, limit: LIMIT }))];
    const outlines = [];
    for (const [idx, item] of results.entries()) {
      outlines.push(idx < OUTLINE_TOP_FILES_LIMIT
        ? await getFileOutline({ rootDir: root, filePath: item.filePath, limit: Infinity, focus: queryMatchedSymbolNames(item) })
        : []);
    }
    const rendered = renderResult(q.query, results, outlines);
    latencies.push(Number(process.hrtime.bigint() - t0) / 1e6);
    sizes.push(Buffer.byteLength(rendered));

    const files = results.map((r) => r.filePath);
    const mirrors = (q.alsoAccept ?? []).map((a) => a.file);
    const origIdx = files.findIndex((f) => q.expect.includes(f));
    const mirrorIdx = files.findIndex((f) => mirrors.includes(f));
    const rank = origIdx < 0 ? 0 : origIdx + 1;
    const lRankIdx = files.findIndex((f) => q.expect.includes(f) || mirrors.includes(f));
    const lRank = lRankIdx < 0 ? 0 : lRankIdx + 1;

    let lineHit = false;
    if (q.range && origIdx >= 0 && origIdx < OUTLINE_TOP_FILES_LIMIT) {
      const shown = outlines[origIdx].slice(0, OUTLINE_SYMBOLS_LIMIT);
      lineHit = shown.some((o) => o.line >= q.range[0] && o.line <= q.range[1]);
    }
    const row = {
      category: q.category,
      rank,
      lRank,
      top1: rank === 1,
      top3: rank >= 1 && rank <= 3,
      lTop1: lRank === 1,
      lTop3: lRank >= 1 && lRank <= 3,
      hasRange: Boolean(q.range),
      lineHit,
      hasMirror: mirrors.length > 0,
      mirrorOver: mirrors.length > 0 && mirrorIdx >= 0 && (origIdx < 0 || mirrorIdx < origIdx),
    };
    rows.push(row);
    detail.push({
      id: q.id,
      category: q.category,
      query: q.query,
      expect: q.expect,
      rank,
      lenientRank: lRank,
      lineHit: q.range ? lineHit : null,
      mirrorOverOriginal: row.mirrorOver,
      top3Files: files.slice(0, 3),
    });
  }

  const categories = {};
  for (const c of gold.categories) categories[c] = summarize(rows.filter((r) => r.category === c));
  const coverage = await measureCoverage(root, { getFileOutline });
  return {
    gold: 'scripts/bench/indexGold.json',
    pinnedCommit: gold.pinnedCommit,
    queryLimit: LIMIT,
    entryPoint: 'src/index/queryIndex.js: queryCodeIndex + getFileOutline (same calls as template query-index.mjs)',
    defects,
    overall: summarize(rows),
    categories,
    coverage,
    timing: {
      note: 'wall-clock; informational only, never asserted',
      latencyMsMedian: round(median(latencies), 2),
      latencyMsP95: round(percentile(latencies, 0.95), 2),
    },
    resultBytesMedian: median(sizes),
    queries: detail,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const val = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
  const root = val('--root') ? path.resolve(val('--root')) : REPO_ROOT;
  const report = await runGold({ root, build: !args.includes('--no-build') });
  const pct = (x) => (x === null ? '  n/a' : `${(x * 100).toFixed(1).padStart(5)}%`);
  console.log('category            n   top1   top3    mrr  lineHit  lenTop1 lenTop3');
  for (const [c, s] of [...Object.entries(report.categories), ['OVERALL', report.overall]]) {
    console.log(`${c.padEnd(18)} ${String(s.queries).padStart(2)} ${pct(s.top1)} ${pct(s.top3)} ${s.mrr.toFixed(3).padStart(6)} ${pct(s.lineHit)}  ${pct(s.lenientTop1)} ${pct(s.lenientTop3)}`);
  }
  console.log(`mirror-over-original: ${report.overall.mirrorOverOriginal}/${report.overall.mirrorQueries} queries with a mirror`);
  console.log(`latency median ${report.timing.latencyMsMedian}ms p95 ${report.timing.latencyMsP95}ms; median result ${report.resultBytesMedian} bytes`);
  console.log(`coverage: ${report.coverage.covered}/${report.coverage.declared} = ${pct(report.coverage.coverage)} (outline-visible ${pct(report.coverage.outlineVisibleCoverage)})`);
  if (report.defects.length) console.log('CORPUS DEFECTS:', JSON.stringify(report.defects));
  const out = val('--json');
  if (out) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(path.resolve(out), `${JSON.stringify(report, null, 2)}\n`);
  }
  if (report.defects.length) process.exitCode = 3;
}

const invoked = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : null;
if (invoked === import.meta.url) {
  main().catch((error) => { console.error(error); process.exit(2); });
}
