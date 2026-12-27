// Optional recall lanes (3.5.5), CLI path only, both off unless enabled.
//
//   vector  - embedding cosine over the eligible docs, fused with the BM25
//             order by RRF (recallEngine.fuseRanked). Provider = the
//             codeIntel.embedding seam (hashed by default, `auto` takes a loader).
//   rerank  - the top BM25 candidates are put to `unic-decision` (the owner's
//             local decision model, reached through the decision-plane client)
//             as one yes/no relevance question each; confirmed candidates move
//             up, nothing is dropped. Hard timeout, any failure keeps the BM25
//             order.
//
// Neither lane can turn an abstention into a result: both run only on a
// non-empty BM25 result. Neither runs on a hook path: the hook engine
// (recallEngine.js / memory-recall.mjs) never imports this file, so no network
// code can sit inside an armed hook deadline. Never throws.

import { cosineSimilarity, createEmbeddingProvider } from '../codeintel/vectorProvider.js';
import { createDecisionClient } from '../../decision/client.js';
import { resolveConfigStage } from '../runtimeConfig.js';
import { fuseRanked } from './recallEngine.js';
import { hitForDoc } from './memoryHit.js';

export const VECTOR_WEIGHT = 0.6;
export const VECTOR_TOP_K = 10;
export const VECTOR_MIN_COSINE = 0.2;
export const RERANK_TOP_N = 6;
export const RERANK_TIMEOUT_MS = 1500;
export const RERANK_DECISION_KEY = 'memory.relevance.v1';
const SNIPPET_CHARS = 200;
const QUERY_CHARS = 200;

const envFlag = (name) => {
  const raw = process.env[name];
  return raw === '1' ? true : raw === '0' ? false : null;
};

export function resolveLaneFlags(config) {
  const recall = config?.memory?.recall ?? {};
  const vectorEnv = envFlag('UKIT_MEMORY_VECTOR');
  const rerankEnv = envFlag('UKIT_MEMORY_RERANK');
  const rerankStage = resolveConfigStage(config, 'memory.recall.rerank.stage');
  return {
    vector: vectorEnv ?? recall.vector?.enabled === true,
    rerank: rerankEnv ?? (rerankStage === 'canary' || rerankStage === 'default'),
    rerankStage,
    vectorWeight: Number.isFinite(recall.vector?.weight) ? recall.vector.weight : VECTOR_WEIGHT,
    vectorMinCosine: Number.isFinite(recall.vector?.minCosine) ? recall.vector.minCosine : VECTOR_MIN_COSINE,
    rerankTopN: Number.isInteger(recall.rerank?.topN) && recall.rerank.topN > 0
      ? Math.min(recall.rerank.topN, 8) : RERANK_TOP_N,
    rerankTimeoutMs: Number.isFinite(recall.rerank?.timeoutMs) && recall.rerank.timeoutMs > 0
      ? recall.rerank.timeoutMs : RERANK_TIMEOUT_MS,
  };
}

const providers = new Map();
function providerFor(projectRoot, config) {
  const embedding = config?.codeIntel?.embedding;
  const key = `${projectRoot}\n${embedding?.provider ?? 'hashed'}\n${embedding?.dimensions ?? ''}`;
  let provider = providers.get(key);
  if (!provider) {
    provider = createEmbeddingProvider({ projectRoot, config });
    providers.set(key, provider);
  }
  return provider;
}

const docText = (doc) => String(doc?.text ?? doc?.summary ?? '');

// Ids of the docs nearest the query by cosine, best first (floor + top-K).
export async function vectorRanking(docs, query, { provider, minCosine = VECTOR_MIN_COSINE, topK = VECTOR_TOP_K } = {}) {
  try {
    if (!provider || typeof provider.embed !== 'function') return [];
    const queryVec = await provider.embed(String(query ?? ''));
    const scored = [];
    for (const doc of docs) {
      const cos = cosineSimilarity(queryVec, await provider.embed(docText(doc)));
      if (cos >= minCosine) scored.push({ id: doc.id, cos });
    }
    scored.sort((a, b) => b.cos - a.cos || String(a.id).localeCompare(String(b.id)));
    return scored.slice(0, topK).map((entry) => entry.id);
  } catch {
    return [];
  }
}

// RRF fusion of the BM25 hit order with the vector order. Vector-only docs
// enter as hits; BM25 hits keep their own score.
export function fuseVector(hits, vectorIds, docsById, { weight = VECTOR_WEIGHT, limit = 10 } = {}) {
  if (!Array.isArray(vectorIds) || vectorIds.length === 0) return hits;
  const byId = new Map(hits.map((hit) => [hit.id, hit]));
  const fused = fuseRanked([hits.map((h) => h.id), vectorIds], { weights: [1, weight] });
  const out = [];
  for (const { id } of fused) {
    const hit = byId.get(id) ?? (docsById.get(id) ? hitForDoc(docsById.get(id), 0, ['vector']) : null);
    if (hit) out.push(hit);
  }
  return out.slice(0, Math.max(limit, 1));
}

const oneLine = (text, max) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[\uD800-\uDBFF]$/, '');

export function buildRerankBatch(query, hits) {
  const questions = hits.map((hit, i) => ({
    decisionKey: `${RERANK_DECISION_KEY}#c${i + 1}`,
    schemaVersion: 1,
    family: 'memory',
    owner: 'memoryRecall',
    kind: 'noul',
    instruction: `Does this project note answer the question? Question: ${oneLine(query, QUERY_CHARS)} | Note: ${oneLine(hit.snippet ?? hit.summary, SNIPPET_CHARS)}`,
    candidates: [],
  }));
  return { statePacket: { task: 'memory-relevance', candidateCount: hits.length }, questions };
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ status: 'timeout', answers: [] }), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Stable partition: candidates the model confirms first, the rest in their
// BM25 order, everything past topN untouched. `meta.status` is the client's
// batch status; `meta.applied` is true only when a valid answer moved something.
export async function rerankHits(hits, query, {
  client, topN = RERANK_TOP_N, timeoutMs = RERANK_TIMEOUT_MS,
} = {}) {
  const meta = { status: 'skipped', applied: false };
  try {
    if (!client || !Array.isArray(hits) || hits.length < 2) return { hits, meta };
    const head = hits.slice(0, topN);
    const batch = buildRerankBatch(query, head);
    const result = await withTimeout(
      client.requestBatch({ ...batch, deadlineMs: timeoutMs }),
      timeoutMs,
    );
    meta.status = result?.status ?? 'invalid';
    const verdict = new Map();
    for (const answer of result?.answers ?? []) {
      // noul answers decode to P(true) in [0,1]; >= 0.5 confirms the candidate.
      if (answer?.validationStatus !== 'valid' || !Number.isFinite(answer.value)) continue;
      const idx = Number(String(answer.decisionKey).split('#c')[1]);
      if (Number.isInteger(idx) && idx >= 1 && idx <= head.length) verdict.set(idx - 1, answer.value >= 0.5);
    }
    if (verdict.size === 0) return { hits, meta };
    const yes = head.filter((_, i) => verdict.get(i) === true);
    const rest = head.filter((_, i) => verdict.get(i) !== true);
    const reordered = [...yes, ...rest, ...hits.slice(topN)];
    meta.applied = reordered.some((hit, i) => hit !== hits[i]);
    return { hits: reordered, meta };
  } catch {
    meta.status = 'error';
    return { hits, meta };
  }
}

// Entry point for retrieval.search(). `hits` is the BM25 result; empty stays empty.
export async function applyRecallLanes({
  config, query, docs, hits, limit = 10, projectRoot, deps = {},
} = {}) {
  const flags = resolveLaneFlags(config);
  if ((!flags.vector && !flags.rerank) || !Array.isArray(hits) || hits.length === 0) {
    return { hits, lanes: {} };
  }
  const lanes = {};
  let out = hits;
  if (flags.vector) {
    const provider = deps.provider ?? providerFor(projectRoot, config);
    const ids = await vectorRanking(docs ?? [], query, { provider, minCosine: flags.vectorMinCosine });
    const docsById = new Map((docs ?? []).map((doc) => [doc.id, doc]));
    out = fuseVector(out, ids, docsById, { weight: flags.vectorWeight, limit });
    lanes.vector = { candidates: ids.length };
  }
  if (flags.rerank) {
    const client = deps.client ?? createDecisionClient({ config, projectRoot, transport: deps.transport });
    const reranked = await rerankHits(out, query, {
      client, topN: flags.rerankTopN, timeoutMs: flags.rerankTimeoutMs,
    });
    out = reranked.hits;
    lanes.rerank = reranked.meta;
  }
  return { hits: out, lanes };
}
