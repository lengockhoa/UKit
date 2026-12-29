import crypto from 'node:crypto';
import { compactContextBlock, recordCompaction } from '../compact/index.js';
import { readCompactPressureState } from '../compact/threshold.js';
import {
  buildCompactMachineKey,
  readPromptCacheEntry,
  writePromptCacheEntry,
} from '../token/index.js';
import { listMemoryItems } from './store.js';
import { loadV2Records } from './storeV2Loader.js';
import { POLICY_VERSION, eligible, resolveEffectiveScope } from './policy.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { resolveMemoryStage, appendRolloutReceipt, latencyBandForMs } from './memoryFlags.js';
import { buildMemoryHit, rankHitsDetailed } from './memoryHit.js';
import { foldAccents, loadMarkdownDocs, normalizeMemorySources, redactRecallDocs, renderMarkdownDoc } from './recallEngine.js';
import { loadTopicDocs, topicsRecallEnabled } from './topicPages.js';
import { loadBm25Cache } from './bm25Cache.js';
import { applyRecallLanes } from './recallLanes.js';
import { resolveRecordFreshness } from './memoryFreshness.js';
import { getHeadSha } from '../codeintel/freshness.js';
import { emitRetrievalQuery, emitMemoryRetrieved } from './memoryEmit.js';
import { withValidity } from '../../../template_project/.claude/ukit/runtime/memory-validity.mjs';
import { STALE_MARKER } from './recallEngine.js';

// Legacy-lane tokenizer (v1 items); the v2/markdown lane uses recallEngine.js.
const STOPWORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'with', 'in', 'on', 'is', 'are',
  'this', 'that', 'it', 'as', 'by', 'be', 'use', 'using', 'implement', 'fix', 'task',
  'cần', 'và', 'là', 'cho', 'một', 'những', 'dùng',
]);

function normalize(text) {
  return String(text ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s./:_-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(text) {
  return normalize(text)
    .split(/\s+/)
    .filter((token) => token && !STOPWORDS.has(token) && token.length > 1);
}


function compactPhraseList(values, { limit = 1, fallback = 'n/a' } = {}) {
  const normalized = [...new Set(
    (values ?? [])
      .map((value) => String(value ?? '').trim())
      .filter(Boolean),
  )];

  if (normalized.length === 0) {
    return fallback;
  }

  const shown = normalized.slice(0, limit);
  const remaining = normalized.length - shown.length;
  return remaining > 0
    ? `${shown.join('; ')} (+${remaining} more)`
    : shown.join('; ');
}

function buildSegments(item) {
  const content = item.content ?? {};

  if (item.type === 'user') {
    return [
      { text: item.summary, weight: 2 },
      { text: JSON.stringify(content.preferences ?? {}), weight: 1 },
      { text: (content.rules ?? []).join(' '), weight: 2 },
    ];
  }

  if (item.type === 'project') {
    return [
      { text: item.summary, weight: 2 },
      { text: content.name, weight: 2 },
      { text: content.architecture, weight: 3 },
      { text: (content.techStack ?? []).join(' '), weight: 2 },
      { text: (content.activeRules ?? []).join(' '), weight: 2 },
      { text: (content.conventions ?? []).join(' '), weight: 1 },
      { text: (content.decisions ?? []).map((decision) => `${decision.what} ${decision.why}`).join(' '), weight: 7 },
    ];
  }

  return [
    { text: item.summary, weight: 2 },
    { text: content.taskDescription, weight: 4 },
    { text: content.outcome, weight: 1 },
    { text: (content.keyActions ?? []).join(' '), weight: 3 },
    { text: (content.nextSteps ?? []).join(' '), weight: 2 },
    { text: (content.filesChanged ?? []).join(' '), weight: 1 },
    { text: (content.decisionsMade ?? []).map((decision) => `${decision.what} ${decision.why}`).join(' '), weight: 4 },
  ];
}

function getTimestamp(item) {
  return item.content?.updatedAt
    ?? item.content?.endedAt
    ?? item.content?.startedAt
    ?? item.created_at
    ?? 0;
}

function summarizeForSearch(item) {
  const content = item.content ?? {};

  if (item.type === 'project') {
    const decisions = (content.decisions ?? []).map((decision) => decision.what).slice(0, 3).join('; ');
    return decisions ? `${item.summary} — ${decisions}` : item.summary;
  }

  if (item.type === 'session') {
    const actions = (content.keyActions ?? []).slice(0, 2).join('; ');
    return actions ? `${item.summary} — ${actions}` : item.summary;
  }

  return item.summary;
}

function scoreItem(item, queryTokens) {
  if (queryTokens.length === 0) {
    return 1;
  }

  let score = 0;
  const segments = buildSegments(item);

  for (const segment of segments) {
    const segmentTokens = new Set(tokenize(segment.text));
    for (const token of queryTokens) {
      if (segmentTokens.has(token)) {
        score += segment.weight;
      }
    }
  }

  if (score === 0) {
    return 0;
  }

  const recencyBonus = getTimestamp(item) > 0 ? Math.min(1, getTimestamp(item) / Date.now()) : 0;
  return score + recencyBonus;
}

// Vietnamese typed without accents, used only when no item matched as written, so
// the legacy lane's other results are unchanged. At least half of the query words
// (and two, when there are two) must be met by an accented stored word.
function scoreItemUnaccented(item, queryTokens) {
  const wanted = queryTokens.filter((token) => /^[a-z]+$/.test(token));
  const matched = new Set();
  let score = 0;
  for (const segment of buildSegments(item)) {
    const folded = new Set();
    for (const token of tokenize(segment.text)) {
      const plain = foldAccents(token);
      if (plain !== token) folded.add(plain);
    }
    for (const token of wanted) {
      if (folded.has(token)) {
        score += segment.weight;
        matched.add(token);
      }
    }
  }
  const needed = Math.max(Math.min(2, queryTokens.length), Math.ceil(queryTokens.length / 2));
  return matched.size > 0 && matched.size >= needed ? score : 0;
}

// projectId + registry-attested aliases (legacy display names recorded at
// mint time) — migrated v1 records keep the name as project_id (M01-05).
function boundProjectIds(projectId, projectAliases) {
  const ids = new Set();
  if (typeof projectId === 'string' && projectId) ids.add(projectId);
  for (const alias of projectAliases ?? []) {
    if (typeof alias === 'string' && alias) ids.add(alias);
  }
  return ids;
}

function withinScope(item, scope, projectId, projectAliases) {
  if (scope !== 'all' && item.type !== scope) {
    return false;
  }

  const boundIds = boundProjectIds(projectId, projectAliases);
  if (boundIds.size === 0) {
    return true;
  }

  if (item.type === 'project') {
    return boundIds.has(item.content?.id);
  }

  if (item.type === 'session') {
    return boundIds.has(item.content?.projectId);
  }

  return true;
}

function buildSearchResult(item, relevanceScore) {
  return {
    id: item.id,
    summary: summarizeForSearch(item),
    relevanceScore,
    source: item.type,
    timestamp: getTimestamp(item),
    sourcePath: item.sourcePath,
  };
}

// ---- Memory v2 records path (SPEC §2–§3) ----

export const RECORD_TYPE_WEIGHTS = Object.freeze({
  project_rule: 7,
  derived_fact: 5,
  procedure: 5,
  episode: 3,
});

// Lazy import: storeV2.js is owned by TASK-002; the loader reports a typed
// {state, records} result. Legacy fallback is allowed ONLY on 'missing' or
// 'empty' — 'corrupt'|'disabled'|'migrating' mean the v2 lane is authoritative
// and empty (FR-008). queryRecords itself triggers ensureMigrated on the real
// store — no explicit migration here.
async function queryV2Records(projectRoot, { projectId, homeDir } = {}) {
  let policy = {};
  let config = null;
  try {
    config = await loadRuntimeConfig(projectRoot, { homeDir });
    if (config?.memoryV2?.enabled === false) {
    return { state: 'disabled', records: [], policy, generation: 0, config };
    }
    if (config?.memoryV2?.policy && typeof config.memoryV2.policy === 'object') {
      policy = config.memoryV2.policy;
    }
  } catch {
    // unreadable config → default enabled, default policy, keep going
  }
  // M06 rollout flag (SPEC §5 FR-003): eligibility stage gates the v2 read
  // lane. 'off' (incl. killSwitch / unlisted canary) → legacy lane output,
  // byte-identical. 'shadow' runs the v2 load for measurement, discards it,
  // emits a receipt, and still serves the legacy lane.
  const eligibilityStage = config
    ? resolveMemoryStage(config, 'eligibility', { projectId })
    : 'default';
  if (eligibilityStage === 'off') {
    return { state: 'missing', records: [], policy, generation: 0, config };
  }
  if (eligibilityStage === 'shadow') {
    const startedAt = Date.now();
    const probe = await loadV2Records(projectRoot, {}, { config, projectId, homeDir });
    await appendRolloutReceipt(projectRoot, {
      plane: 'eligibility',
      stage: 'shadow',
      outcome: probe.state === 'ok' ? 'ok' : 'error',
      code: probe.state,
      latencyBand: latencyBandForMs(Date.now() - startedAt),
    });
    return { state: 'missing', records: [], policy, generation: 0, config };
  }
  const { state, records, generation } = await loadV2Records(projectRoot, {}, { config, projectId, homeDir });
  // Index plane (FR-003): 'off' → linear scan; 'shadow' → indexed path runs
  // for measurement only, linear result is served; live → indexed path.
  const indexStage = config
    ? resolveMemoryStage(config, 'index', { projectId })
    : 'default';
  // Reads only: a secret stored before the write guard (or edited in by hand) is masked in every result.
  const safeRecords = await redactRecallDocs(records, config);
  return { state, records: safeRecords, policy, generation: generation ?? 0, indexStage, config };
}

// 'missing'|'empty' → legacy compat lane; every other state keeps the v2 lane
// authoritative (deny-by-default, no silent legacy injection).
function v2AllowsLegacyFallback(state) {
  return state === 'missing' || state === 'empty';
}

// Legacy scope names ('user'|'project'|'session') map onto v2 scope/type:
// 'project' ↔ scope 'repo'/'task', 'session' ↔ type 'episode'.
export const LEGACY_SCOPE_MATCH = {
  user: (record) => record.scope === 'user',
  project: (record) => record.scope === 'repo' || record.scope === 'task',
  session: (record) => record.type === 'episode' || record.scope === 'session',
};

// Freshness is resolved post-limit only (≤ limit × MAX_EVIDENCE stats per
// call). Watermarks are caller-supplied; when omitted and a hit carries
// non-file evidence, `command` is filled lazily via getHeadSha (one bounded
// git spawn per call, never per record). Resolver errors degrade to
// 'unknown' and never break search.
async function attachFreshness(hits, records, { projectRoot, watermarks, now } = {}) {
  if (!Array.isArray(hits) || hits.length === 0) return hits;
  const recordById = new Map((records ?? []).map((record) => [record.id, record]));
  const needsCommand = watermarks?.command == null && hits.some((hit) => {
    const record = recordById.get(hit.id);
    return Array.isArray(record?.evidence)
      && record.evidence.some((entry) => entry != null && entry.kind !== 'file');
  });
  const resolvedWatermarks = { ...(watermarks ?? {}) };
  if (needsCommand) {
    try {
      resolvedWatermarks.command = getHeadSha(projectRoot);
    } catch { /* absent → unknown */ }
  }
  await Promise.all(hits.map(async (hit) => {
    const record = recordById.get(hit.id);
    if (!record) return; // markdown-source hits carry no record evidence
    hit.freshness = await resolveRecordFreshness(record, {
      projectRoot,
      watermarks: resolvedWatermarks,
      now,
    });
  }));
  return hits;
}

// Legacy requested scopes map onto policy scopes: 'project' is repo-bound.
const REQUESTED_SCOPE_TO_POLICY = { project: 'repo' };

// TASK-003 (FR-006/FR-007): module-scoped inverted index, in-process only,
// never persisted. Cache key = projectRoot + project identity + POLICY_VERSION;
// validity additionally requires index.generation === store generation. Any
// mismatch, absence, or error falls back to the lexical scan — the index
// narrows candidates, rankHits re-gates + scores (identical output either
// path: the index candidate pool is exactly the score>0 set the scan uses).
// 3.5.1: the persistent-less inverted index path was removed with the move to
// one BM25 engine (IDF needs the whole eligible set anyway). Kept as a no-op
// so existing test imports keep working.
export function resetRecordIndexForTests() {}

// `v2Query` = an already-loaded queryV2Records() result for the same
// projectRoot/projectId/homeDir (getContextInjection passes its own so one
// recall reads config + store once, not twice).
export async function search(query, scope = 'all', limit = 10, { projectRoot, projectId, projectAliases, index = true, watermarks, homeDir, now, v2Query, taskId } = {}) {
  const startedAt = Date.now();
  const { state, records, policy, generation, indexStage, config } = v2Query ?? await queryV2Records(projectRoot, { projectId, homeDir });
  const effective = resolveEffectiveScope(
    { projectId: projectId ?? null },
    REQUESTED_SCOPE_TO_POLICY[scope] ?? scope,
  );

  // TASK-007 (DF2-FR08): every search() exits through emitQuery once —
  // one retrieval.query + one memory.retrieved per returned hit, metadata
  // only. Stage-off short-circuits inside the helpers before any hashing.
  const emitQuery = ({ lane, indexed, candidateCount, results }) => {
    const freshness = {};
    for (const hit of results) {
      const bucket = hit?.freshness?.state;
      if (typeof bucket === 'string') freshness[bucket] = (freshness[bucket] ?? 0) + 1;
    }
    emitRetrievalQuery({
      projectRoot,
      config,
      lane,
      scope,
      indexed,
      candidateCount,
      returnedCount: results.length,
      durationMs: Date.now() - startedAt,
      freshness,
    });
    emitMemoryRetrieved({ projectRoot, config, hits: results });
  };

  if (effective.denied) {
    emitQuery({ lane: 'v2', indexed: false, candidateCount: 0, results: [] });
    return [];
  }
  const eligibleCtx = {
    projectId: effective.projectId,
    projectAliases: projectAliases ?? [],
    includeUser: effective.includeUser,
    ...(typeof taskId === 'string' && taskId ? { taskId } : {}),
  };

  // Markdown source (docs/MEMORY.md bullets by default): read-only documents,
  // never copied into records.json. Missing file => no documents, no error.
  const markdownDocs = scope === 'all' || scope === 'project' || scope === 'repo'
    ? await loadMarkdownDocs(projectRoot, normalizeMemorySources(config), { config }).catch(() => [])
    : [];
  // 3.5.5 topic pages: recall documents of their own kind, only when enabled
  // (memory.topics.recall / UKIT_MEMORY_TOPICS); a stale page carries validity.
  if (markdownDocs.length > 0 && topicsRecallEnabled(config)) {
    markdownDocs.push(...await loadTopicDocs(projectRoot).catch(() => []));
  }

  if (!v2AllowsLegacyFallback(state)) {
    // One engine (recallEngine.js BM25): eligibility first, then IDF over the
    // eligible set + markdown bullets, floor, explicit empty result.
    // Source validity (3.5.3): anchored items whose file changed/vanished are
    // demoted and labelled. The CLI is the lazy-capture point for never-seen items.
    const anchored = await withValidity(projectRoot, [...records, ...markdownDocs], { capture: true });
    // Persisted BM25 forward index (bm25Cache.js): same scores as a rebuild.
    const bm25 = process.env.UKIT_MEMORY_BM25_CACHE === '0' ? null : await loadBm25Cache(projectRoot);
    const ranked = rankHitsDetailed(anchored.slice(0, records.length), {
      query, eligibleCtx, policy, scope, limit, now, extraDocs: anchored.slice(records.length),
      statsOf: bm25?.statsOf,
    });
    // V5-17: a forgotten (archived) record is not live — its terms leave the derived index too.
    await bm25?.flush(new Set(anchored.filter((doc) => doc.status !== 'archived').map((doc) => doc.id)));
    // Optional vector / rerank lanes (3.5.5, off by default, CLI path only; an
    // empty BM25 result stays empty so abstention is untouched).
    const laned = await applyRecallLanes({
      config, query, docs: ranked.docs, hits: ranked.hits, limit, projectRoot,
    });
    const results = await attachFreshness(laned.hits, records, { projectRoot, watermarks, now });
    emitQuery({ lane: 'v2', indexed: false, candidateCount: ranked.candidateCount, results });
    return results;
  }

  const items = await redactRecallDocs(await listMemoryItems(projectRoot, { homeDir }), config);
  // Distinct tokens: a repeated query word must not multiply a legacy item's score.
  const queryTokens = [...new Set(tokenize(query))];
  const inScope = items.filter((item) => withinScope(item, scope, projectId, projectAliases));
  const scoredWith = (scoreOf) => inScope
    .map((item) => ({ item, score: scoreOf(item, queryTokens) }))
    .filter((entry) => entry.score > 0);
  let scored = scoredWith(scoreItem);
  if (scored.length === 0) scored = scoredWith(scoreItemUnaccented);
  const legacyResults = scored
    .sort((left, right) => (
      right.score - left.score
      || getTimestamp(right.item) - getTimestamp(left.item)
      || right.item.summary.localeCompare(left.item.summary)
    ))
    .slice(0, limit)
    .map((entry) => buildSearchResult(entry.item, entry.score));
  let markdownRanked = [];
  if (markdownDocs.length > 0) {
    const bm25 = process.env.UKIT_MEMORY_BM25_CACHE === '0' ? null : await loadBm25Cache(projectRoot);
    markdownRanked = rankHitsDetailed([], {
      query, limit, now, extraDocs: markdownDocs, statsOf: bm25?.statsOf,
    }).hits;
    await bm25?.flush(new Set(markdownDocs.map((doc) => doc.id)));
  }
  const results = [...markdownRanked, ...legacyResults].slice(0, limit);
  emitQuery({ lane: 'legacy', indexed: false, candidateCount: inScope.length, results });
  return results;
}

function findRelatedItemIds(targetItem, allItems) {
  if (targetItem.type === 'session') {
    const projectId = targetItem.content?.projectId;
    return allItems
      .filter((item) => item.id !== targetItem.id)
      .filter((item) => (
        (item.type === 'project' && item.content?.id === projectId)
        || (item.type === 'session' && item.content?.projectId === projectId)
      ))
      .map((item) => item.id)
      .slice(0, 5);
  }

  if (targetItem.type === 'project') {
    const projectId = targetItem.content?.id;
    return allItems
      .filter((item) => item.id !== targetItem.id)
      .filter((item) => item.type === 'session' && item.content?.projectId === projectId)
      .map((item) => item.id)
      .slice(0, 5);
  }

  return allItems
    .filter((item) => item.id !== targetItem.id && item.type !== 'user')
    .map((item) => item.id)
    .slice(0, 5);
}

export async function expand(id, { projectRoot, projectId, projectAliases, homeDir, taskId } = {}) {
  const { state, records, policy, config } = await queryV2Records(projectRoot, { projectId, homeDir });
  if (!v2AllowsLegacyFallback(state)) {
    const effective = resolveEffectiveScope({ projectId: projectId ?? null }, 'all');
    const eligibleCtx = {
      projectId: effective.projectId,
      projectAliases: projectAliases ?? [],
      includeUser: effective.includeUser,
    };
    // Resolve legacy item ids too: 'session:<legacyId>' → episode with
    // meta.legacyId, 'project:<projectId>' → records of that project.
    const colonIdx = String(id).indexOf(':');
    const legacyKind = colonIdx > 0 ? String(id).slice(0, colonIdx) : null;
    const legacyId = colonIdx > 0 ? String(id).slice(colonIdx + 1) : id;
    const target = records.find((record) => record.id === id)
      ?? (legacyKind === 'session'
        ? records.find((record) => record.type === 'episode' && record.meta?.legacyId === legacyId)
        : legacyKind === 'project'
          ? records.find((record) => record.project_id === legacyId)
          : null);
    // V5-17 access limits: expand serves superseded history but never crosses a project binding
    // or another task's scope, and never serves back a forgotten (archived, not superseded) record.
    const foreignProject = target && effective.projectId != null && target.project_id != null
      && target.project_id !== effective.projectId && !(projectAliases ?? []).includes(target.project_id);
    const foreignTask = target && target.scope === 'task' && typeof taskId === 'string' && taskId
      && typeof target.meta?.taskId === 'string' && target.meta.taskId !== taskId;
    const forgotten = target && target.status === 'archived' && (!target.superseded_by || target.reason === 'forgotten');
    if (!target || foreignProject || foreignTask || forgotten) {
      return { id, fullContent: '', relatedItems: [] };
    }
    const [hit] = await attachFreshness([buildMemoryHit(target)], [target], { projectRoot });
    return {
      id: target.id,
      hit,
      fullContent: JSON.stringify(target, null, 2),
      relatedItems: records
        .filter((record) => record.id !== target.id)
        .filter((record) => record.type === target.type || record.project_id === target.project_id)
        .filter((record) => eligible(record, eligibleCtx, policy).ok)
        .map((record) => record.id)
        .slice(0, 5),
    };
  }

  const items = await redactRecallDocs(await listMemoryItems(projectRoot, { homeDir }), config);
  const target = items.find((item) => item.id === id);
  if (!target) {
    return { id, fullContent: '', relatedItems: [] };
  }

  return {
    id: target.id,
    fullContent: JSON.stringify(target.content, null, 2),
    relatedItems: findRelatedItemIds(target, items),
  };
}

function buildDetailedInjectionSnippet(item) {
  const content = item.content ?? {};
  if (item.type === 'project') {
    const decisions = compactPhraseList(
      (content.decisions ?? []).map((decision) => `${decision.what} (${decision.why ?? 'no reason'})`),
      { limit: 2 },
    );
    const rules = compactPhraseList(content.activeRules ?? [], { limit: 2 });
    const stack = (content.techStack ?? []).slice(0, 3).join(', ');
    return `${content.name ?? content.id ?? 'Project'} — architecture: ${content.architecture ?? 'n/a'} — stack: ${stack || 'n/a'} — decisions: ${decisions || 'n/a'}${rules ? ` — rules: ${rules}` : ''}`;
  }

  if (item.type === 'session') {
    const actions = compactPhraseList(content.keyActions ?? [], { limit: 2 });
    const nextSteps = compactPhraseList(content.nextSteps ?? [], { limit: 1 });
    const files = (content.filesChanged ?? []).slice(0, 3).join(', ');
    return `${content.taskDescription ?? item.id} — outcome: ${content.outcome ?? 'unknown'}${actions ? ` — actions: ${actions}` : ''}${files ? ` — files: ${files}` : ''}${nextSteps ? ` — next: ${nextSteps}` : ''}`;
  }

  return `User memory — rules: ${(content.rules ?? []).slice(0, 3).join('; ') || 'n/a'} — preferences: ${JSON.stringify(content.preferences ?? {})}`;
}

function buildInjectionSnippet(item) {
  const content = item.content ?? {};
  if (item.type === 'project') {
    const decisions = compactPhraseList((content.decisions ?? []).map((decision) => decision.what), { limit: 1 });
    const rules = compactPhraseList(content.activeRules ?? [], { limit: 1 });
    return `project=${content.name ?? content.id ?? 'Project'}: decisions=${decisions || 'n/a'}${rules ? `: rules=${rules}` : ''}`;
  }

  if (item.type === 'session') {
    const actions = compactPhraseList(content.keyActions ?? [], { limit: 1 });
    const nextSteps = compactPhraseList(content.nextSteps ?? [], { limit: 1 });
    return `session=${content.taskDescription ?? item.id}: outcome=${content.outcome ?? 'unknown'}${actions ? `: actions=${actions}` : ''}${nextSteps ? `: next=${nextSteps}` : ''}`;
  }

  return `user-rules=${(content.rules ?? []).slice(0, 3).join('; ') || 'n/a'}`;
}


function buildRecordSnippet(record) {
  if (record.type === 'markdown') return renderMarkdownDoc(record);
  const text = String(record.text ?? '').trim();
  // V5-17: task-local data is labelled with its task so it never reads as
  // project policy; unreviewed (non-verified) text keeps its real trust tier.
  const tier = record.trust_tier && record.trust_tier !== 'verified' ? ` (${record.trust_tier})` : '';
  const task = record.scope === 'task'
    ? ` (task${typeof record.meta?.taskId === 'string' ? ` ${record.meta.taskId}` : ''})`
    : '';
  return `${record.type}=${text.length > 160 ? `${text.slice(0, 157).replace(/[\uD800-\uDBFF]$/, '')}...` : text}${task}${tier}`;
}

function normalizePressurePhase(phase) {
  const normalized = String(phase ?? '').trim().toLowerCase();
  return ['monitor', 'soft', 'hard'].includes(normalized) ? normalized : 'monitor';
}

function resolveRecallPressurePlan({
  maxTokens = 1000,
  limit = 5,
  pressureState = null,
} = {}) {
  const phase = normalizePressurePhase(pressureState?.phase);
  if (phase === 'hard') {
    return {
      phase,
      maxTokens: Math.min(maxTokens, Math.max(96, Math.round(maxTokens * 0.72))),
      limit: Math.max(1, Math.min(limit, 3)),
      includeUserMemory: false,
    };
  }


  return {
    phase,
    maxTokens,
    limit: Math.max(1, limit),
    includeUserMemory: true,
  };
}

function isProjectAnchor(item, boundIds) {
  return Boolean(item && item.type === 'project'
    && (boundIds.size === 0 || boundIds.has(item.content?.id)));
}

function isSessionAnchor(item, boundIds) {
  return Boolean(item && item.type === 'session'
    && (boundIds.size === 0 || boundIds.has(item.content?.projectId)));
}


function dedupeItemsById(items) {
  const seen = new Set();
  const unique = [];
  for (const item of items ?? []) {
    if (!item?.id || seen.has(item.id)) {
      continue;
    }
    seen.add(item.id);
    unique.push(item);
  }
  return unique;
}

function selectContextItems({
  items = [],
  rankedItems = [],
  projectId,
  projectAliases = [],
  limit = 5,
  includeUserMemory = true,
  allowProjectFallback = false,
} = {}) {
  const boundIds = boundProjectIds(projectId, projectAliases);
  const itemById = new Map(items.map((item) => [item.id, item]));
  const rankedSelection = rankedItems
    .map((entry) => itemById.get(entry.id))
    .filter(Boolean)
    .filter((item) => includeUserMemory || item.type !== 'user');
  if (rankedSelection.length === 0 && !allowProjectFallback) {
    return [];
  }
  const projectAnchor = boundIds.size > 0
    ? items.find((item) => item.type === 'project' && boundIds.has(item.content?.id))
    : rankedSelection.find((item) => item.type === 'project');
  const prioritized = dedupeItemsById([
    rankedSelection.length > 0 || allowProjectFallback ? projectAnchor : null,
    ...rankedSelection.filter((item) => isSessionAnchor(item, boundIds)),
    ...rankedSelection.filter((item) => isProjectAnchor(item, boundIds) && item.id !== projectAnchor?.id),
    ...rankedSelection.filter((item) => item.type !== 'session' && item.type !== 'project'),
  ]);

  return prioritized.slice(0, Math.max(1, limit));
}

function buildContextRequestKey({
  currentTask,
  projectId,
  maxTokens,
  limit,
  inputCompression,
  selectedItems,
  pressurePhase,
  freshnessById,
}) {
  return buildCompactMachineKey('memory-recall-v1', {
    currentTask: normalize(currentTask),
    projectId: projectId ?? null,
    maxTokens,
    limit,
    inputCompression,
    pressurePhase,
    policyVersion: POLICY_VERSION,
    items: selectedItems.map((item) => ({
      id: item.id,
      timestamp: getTimestamp(item),
      // v2 records and markdown bullets carry no content timestamp (markdown is 0,
      // an edited record keeps created_at): the text itself must bust the cache.
      ...(typeof item.text === 'string'
        ? { text: crypto.createHash('sha1').update(item.text).digest('hex') }
        : {}),
    })),
    // FR-006: freshness signature — a stale transition changes the key so a
    // cached "fresh" block is never served after evidence changed.
    freshness: selectedItems.map((item) => ({
      id: item.id,
      state: freshnessById?.get(item.id)?.state ?? null,
    })),
  });
}

export async function getContextInjection(
  currentTask,
  projectId,
  {
    projectRoot,
    maxTokens = 1000,
    limit = 5,
    promptCache = false,
    inputCompression = true,
    projectAliases = [],
    homeDir,
    taskId,
  } = {},
) {
  const v2Query = await queryV2Records(projectRoot, { projectId, homeDir });
  const { state, records, policy } = v2Query;
  const v2Active = !v2AllowsLegacyFallback(state);
  const items = v2Active
    ? []
    : await redactRecallDocs(await listMemoryItems(projectRoot, { homeDir }), v2Query.config);
  const pressureState = await readCompactPressureState(projectRoot);
  const recallPlan = resolveRecallPressurePlan({
    maxTokens,
    limit,
    pressureState,
  });
  const rankedItems = await search(currentTask, 'all', Math.max(limit * 3, 8), { projectRoot, projectId, projectAliases, homeDir, v2Query, taskId });
  const eligibleCtx = {
    projectId: projectId ?? null, projectAliases, includeUser: recallPlan.includeUserMemory,
    ...(typeof taskId === 'string' && taskId ? { taskId } : {}),
  };
  // Markdown-source hits (read-only bullets) are cited data with provenance
  // `path:line`; they are never records and carry no evidence/freshness.
  const markdownRecord = (entry) => ({
    id: entry.id, type: 'markdown', text: entry.snippet, provenance: entry.provenance, evidence: [],
    ...(entry.validity ? { validity: entry.validity } : {}),
  });
  const validityOf = new Map(rankedItems.filter((entry) => entry.validity).map((entry) => [entry.id, entry.validity]));
  const markdownSelected = rankedItems.filter((entry) => entry.type === 'markdown').map(markdownRecord);
  const selectedItems = v2Active
    ? dedupeItemsById(rankedItems
        .map((entry) => (entry.type === 'markdown'
          ? markdownRecord(entry)
          : records.find((record) => record.id === entry.id)))
        .filter(Boolean)
        .map((record) => (validityOf.has(record.id) && !record.validity ? { ...record, validity: validityOf.get(record.id) } : record))
        .filter((record) => record.type === 'markdown' || eligible(record, eligibleCtx, policy).ok))
        .slice(0, Math.max(1, recallPlan.limit))
    : [
        ...markdownSelected,
        ...selectContextItems({
          items,
          rankedItems: rankedItems.filter((entry) => entry.type !== 'markdown'),
          projectId,
          projectAliases,
          limit: recallPlan.limit,
          includeUserMemory: recallPlan.includeUserMemory,
          allowProjectFallback: !String(currentTask ?? '').trim(),
        }),
      ].slice(0, Math.max(1, recallPlan.limit));

  if (selectedItems.length === 0) {
    return '';
  }

  // FR-005/FR-006: freshness resolved post-selection only (≤ limit records),
  // before the request key so a stale transition busts the prompt cache.
  // Watermarks: command → getHeadSha once per call (bounded, never-throw);
  // no cheap ledger-generation accessor exists → ledger omitted → unknown.
  const freshnessById = new Map();
  if (v2Active) {
    const needsCommand = selectedItems.some((record) => Array.isArray(record?.evidence)
      && record.evidence.some((entry) => entry != null && entry.kind !== 'file'));
    const watermarks = {};
    if (needsCommand) {
      try {
        watermarks.command = getHeadSha(projectRoot);
      } catch { /* absent → unknown */ }
    }
    await Promise.all(selectedItems.map(async (record) => {
      freshnessById.set(record.id, await resolveRecordFreshness(record, {
        projectRoot,
        watermarks,
      }));
    }));
  }

  const requestKey = buildContextRequestKey({
    currentTask,
    projectId,
    maxTokens: recallPlan.maxTokens,
    limit: recallPlan.limit,
    inputCompression,
    selectedItems,
    pressurePhase: recallPlan.phase,
    freshnessById,
  });

  if (promptCache) {
    const cached = await readPromptCacheEntry(projectRoot, requestKey, { touch: true });
    if (cached?.content) {
      return cached.content;
    }
  }

  // FR-005: ' [stale]' appended only when freshness resolves stale; unknown
  // adds no token.
  const staleTag = (record) => (freshnessById.get(record.id)?.state === 'stale' ? ' [stale]' : '')
    + (record.validity && record.type !== 'markdown' ? ` ${STALE_MARKER}` : '');
  const rawBodyLines = v2Active
    ? selectedItems.map((record) => `- [${record.type}] ${buildRecordSnippet(record)}${staleTag(record)}`)
    : selectedItems.map((item) => (item.type === 'markdown'
      ? `- [markdown] ${renderMarkdownDoc(item)}`
      : `- [${item.type}] ${buildDetailedInjectionSnippet(item)}`));
  const bodyLines = v2Active
    ? selectedItems.map((record) => `- ${buildRecordSnippet(record)}${staleTag(record)}`)
    : selectedItems.map((item) => (item.type === 'markdown'
      ? `- ${renderMarkdownDoc(item)}`
      : `- ${buildInjectionSnippet(item)}`));
  const rawLines = ['## Previous Context', ...rawBodyLines];
  const rawText = rawLines.join('\n');
  const conciseText = ['## Previous Context', ...bodyLines].join('\n');
  const compacted = inputCompression
    ? compactContextBlock(bodyLines, {
        header: '## Previous Context',
        maxTokens: recallPlan.maxTokens,
        maxLines: Math.max(4, recallPlan.limit + 2),
        anchorLines: bodyLines.slice(0, 2),
        maxAnchors: 2,
      })
    : {
        text: conciseText,
        tokensBefore: 0,
        tokensAfter: 0,
        savedTokens: 0,
      };

  const output = compacted.text || conciseText;

  if (promptCache) {
    await writePromptCacheEntry(projectRoot, {
      requestKey,
      kind: 'memory-recall',
      updatedAt: Date.now(),
      tokensBefore: compacted.tokensBefore,
      tokensAfter: compacted.tokensAfter,
      savedTokens: compacted.savedTokens,
      content: output,
      metadata: {
        projectId,
        limit: recallPlan.limit,
        pressurePhase: recallPlan.phase,
        selectedIds: selectedItems.map((item) => item.id),
      },
    });
  }

  if (inputCompression) {
    await recordCompaction(projectRoot, {
      source: 'memory-recall',
      beforeText: rawText,
      afterText: output,
      metadata: {
        projectId,
        limit: recallPlan.limit,
        pressurePhase: recallPlan.phase,
        selectedIds: selectedItems.map((item) => item.id),
      },
    });
  }

  return output;
}
