#!/usr/bin/env node
// Retrieval benchmark for the index query lanes — this repo, labelled queries.
//
// Compares three modes on the same queries:
//   lexical  — queryCodeIndex({ semantic: false })   (no network)
//   semantic — semanticCandidates() only              (one query embedding per query)
//   fused    — queryCodeIndex({ semantic: true })     (what `ukit index query` runs)
// A query counts as a hit at K when any expected file is in the top K.
// Uses the EXISTING vector store in .cache/index (never builds or re-indexes);
// sends only the query text. Never prints keys or responses.
//
// Usage: node scripts/bench/embed-retrieval-eval.mjs [--split tune|holdout|all] [--root DIR] [--k 5]

import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { queryCodeIndex } from '../../src/index/queryIndex.js';
import { embedConfig, looksLikeQuestion, semanticCandidates } from '../../src/index/semanticLane.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const split = flag('--split', 'all');
const rootDir = path.resolve(flag('--root', path.join(here, '../..')));
const K = Math.max(1, Number.parseInt(flag('--k', '5'), 10) || 5);

// kind: exact (symbol/path) | feature | bug | reuse | docs ; lang: en | vi | mixed
const q = (text, expect, kind, lang, set = 'tune') => ({ text, expect: [].concat(expect), kind, lang, set });
const CASES = [
  q('resolveDecisionBaseUrl', 'src/core/gatewayProbe.js', 'exact', 'en'),
  q('expandCombinedCalls', 'src/decision/protocol.js', 'exact', 'en'),
  q('buildSemanticVectors', 'src/index/semanticLane.js', 'exact', 'en'),
  q('scanText', 'src/core/sensitiveValueScanner.js', 'exact', 'en'),
  q('where is the decision gateway base url and api key resolved', 'src/core/gatewayProbe.js', 'feature', 'en'),
  q('how are batched decision questions encoded into one tool call', 'src/decision/protocol.js', 'feature', 'en'),
  q('which code embeds file descriptors and stores the vectors', 'src/index/semanticLane.js', 'feature', 'en'),
  q('how does the learner classify a candidate lesson with the decision model', 'src/learning/lessonClass.js', 'feature', 'en'),
  q('is there a helper that detects secrets in text before sending it out', 'src/core/sensitiveValueScanner.js', 'reuse', 'en'),
  q('the decision request times out and the circuit breaker opens', 'src/decision/client.js', 'bug', 'en'),
  q('npm publish is refused because the release receipt is missing', ['scripts/release/publish-guard-core.mjs', 'scripts/release/publish-guard.mjs'], 'bug', 'en'),
  q('cấu hình gateway cho decision được đọc ở đâu', 'src/core/gatewayProbe.js', 'feature', 'vi'),
  q('mã nào phân loại bài học bằng mô hình quyết định', 'src/learning/lessonClass.js', 'feature', 'vi'),
  q('có hàm nào phát hiện bí mật trong văn bản không', 'src/core/sensitiveValueScanner.js', 'reuse', 'vi'),
  q('quy tắc của unic-decision được mô tả trong tài liệu nào', 'docs/pstack/UNIC_DECISION_SPEC.md', 'docs', 'vi'),
  q('git hook refresh index sau khi commit được cài ở đâu', 'src/index/gitHooks.js', 'feature', 'mixed'),
  // holdout — never used to tune anything
  q('createDecisionClient', 'src/decision/client.js', 'exact', 'en', 'holdout'),
  q('how does memory recall rerank notes with the decision model', 'src/core/memory/recallLanes.js', 'feature', 'en', 'holdout'),
  q('review findings get triaged into act on, consider or dismissed', ['src/decision/reviewVerdict.js', 'template_project/.claude/ukit/index/review-verdict.mjs'], 'feature', 'en', 'holdout'),
  q('fix loop lặp lại nhiều lần thì escalate lên lane khác ở đâu', 'src/index/fixLoopEscalation.js', 'feature', 'mixed', 'holdout'),
  q('which package manager does the project use, detect yarn or npm', 'src/core/packageManager.js', 'reuse', 'en', 'holdout'),
  q('đặc tả giao thức decision batch nằm ở đâu', 'docs/pstack/UNIC_DECISION_SPEC.md', 'docs', 'vi', 'holdout'),
  q('gitignore entries for ukit folders are added during install', 'src/core/ensureGitignore.js', 'feature', 'en', 'holdout'),
  q('backup of the memory store before a migration', 'src/core/memory/storeBackup.js', 'reuse', 'en', 'holdout'),
];

const rankOf = (paths, expect) => { const i = paths.findIndex((p) => expect.includes(p)); return i < 0 ? null : i + 1; };
const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : null);

async function run(mode, c) {
  const t = performance.now();
  let paths = [];
  if (mode === 'semantic') {
    const r = await semanticCandidates({ rootDir, query: c.text, limit: 20 });
    paths = (r ?? []).map((x) => x.filePath);
  } else {
    const r = await queryCodeIndex({ rootDir, query: c.text, limit: 20, semantic: mode === 'fused' });
    paths = [...r].map((x) => x.filePath);
  }
  return { rank: rankOf(paths, c.expect), ms: performance.now() - t, empty: paths.length === 0 };
}

const selected = CASES.filter((c) => split === 'all' || c.set === split);
const cfg = embedConfig();
const modes = cfg ? ['lexical', 'semantic', 'fused'] : ['lexical'];
const rssBefore = process.memoryUsage().rss;
const out = { split, root: path.basename(rootDir), k: K, cases: selected.length, embedding: cfg ? { source: cfg.source, model: cfg.model } : 'off (NOT_MEASURED for semantic/fused)', modes: {}, groups: {}, misses: {} };
for (const mode of modes) {
  const rows = [];
  for (const c of selected) rows.push({ c, ...(await run(mode, c)) });
  const lat = rows.map((r) => r.ms).sort((a, b) => a - b);
  const summary = (rs) => ({
    n: rs.length,
    recall1: +(rs.filter((r) => r.rank === 1).length / (rs.length || 1)).toFixed(3),
    [`recall${K}`]: +(rs.filter((r) => r.rank && r.rank <= K).length / (rs.length || 1)).toFixed(3),
    mrr: +(rs.reduce((s, r) => s + (r.rank ? 1 / r.rank : 0), 0) / (rs.length || 1)).toFixed(3),
  });
  out.modes[mode] = { ...summary(rows), p50ms: Math.round(pct(lat, 50)), p95ms: Math.round(pct(lat, 95)), emptyResults: rows.filter((r) => r.empty).length };
  for (const key of ['kind', 'lang']) {
    for (const v of [...new Set(rows.map((r) => r.c[key]))]) {
      (out.groups[`${key}:${v}`] ??= {})[mode] = summary(rows.filter((r) => r.c[key] === v));
    }
  }
  out.misses[mode] = rows.filter((r) => !r.rank || r.rank > K).map((r) => `${r.c.set}/${r.c.kind}/${r.c.lang}: ${r.c.text.slice(0, 60)} (rank ${r.rank ?? '-'})`);
}
// Router evidence: which queries the fused path even considers for the semantic lane.
out.semanticEligible = selected.filter((c) => looksLikeQuestion(c.text)).length;
out.exactRoutedLexicalOnly = selected.filter((c) => c.kind === 'exact' && !looksLikeQuestion(c.text)).length + '/' + selected.filter((c) => c.kind === 'exact').length;
out.queryEmbeddingCalls = cfg ? selected.length + selected.filter((c) => looksLikeQuestion(c.text)).length : 0;
out.rssDeltaMB = +((process.memoryUsage().rss - rssBefore) / 1048576).toFixed(1);
console.log(JSON.stringify(out, null, 2));
