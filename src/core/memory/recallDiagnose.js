// Sanitized "why was this recalled" diagnosis (V5-17). Reuses search() for the
// ranking itself and eligible() for the exclusion reasons - no ranking is
// duplicated. Output carries ids, scope/identity verdicts, freshness, score
// components and a project-relative source link. Record text appears only as the
// existing 160-char snippet, redacted. Archived/forgotten/superseded records
// contribute counts and ids, never content.
import path from 'node:path';
import { search } from './retrieval.js';
import { loadV2Records } from './storeV2Loader.js';
import { eligible } from './policy.js';
import { loadRuntimeConfig } from '../runtimeConfig.js';
import { redactWritePayload } from './writeGuard.js';
import { loadMarkdownDocs, normalizeMemorySources, TYPE_PRIOR } from './recallEngine.js';

const MAX_EXCLUDED_IDS = 20;
// Exclusion reasons whose record is still live, so naming its id helps diagnosis and reveals nothing removed.
// eligible() reports these BEFORE it checks scope/project, so the reason alone does not prove the record is ours:
// an id is named only when the record is also bound to THIS project (match/alias, never user scope or unbound).
// Forgotten/archived ('status'), other-project, unbound and user-scope records stay counts only.
const NAMEABLE_EXCLUSIONS = new Set(['task-mismatch', 'expired', 'pending-approval', 'unverified-provenance', 'non-authority-trust-tier']);

function makeScrubber(projectRoot) {
  const root = projectRoot ? path.resolve(projectRoot) : null;
  return (value) => {
    let text = String(value ?? '');
    if (root) text = text.split(root).join('.');
    return text.replace(/(?:[A-Za-z]:)?(?:\/(?:Users|home|private|tmp|var|Volumes)|\\Users)[^\s'"`)\]]*/g, '<path>');
  };
}

function projectMatchOf(record, projectId, aliases) {
  if (!record) return 'n/a';
  if (record.scope === 'user') return 'user-scope';
  if (record.project_id == null) return 'unbound';
  if (record.project_id === projectId) return 'match';
  if (aliases.includes(record.project_id)) return 'alias';
  return 'mismatch';
}

function sourceOf(hit, record, scrub) {
  const locator = hit.citation?.locator ?? hit.provenance ?? null;
  if (locator) return { kind: hit.citation?.kind ?? 'file', ref: scrub(locator) };
  if (record?.type === 'episode') return { kind: 'episode', ref: record.id };
  return { kind: 'record', ref: hit.id };
}

export async function diagnoseRecall(query, {
  projectRoot, projectId = null, projectAliases = [], homeDir, limit = 5, now, taskId,
} = {}) {
  const scrub = makeScrubber(projectRoot);
  const config = await loadRuntimeConfig(projectRoot, { homeDir }).catch(() => null);
  const policy = config?.memoryV2?.policy && typeof config.memoryV2.policy === 'object' ? config.memoryV2.policy : {};
  const { state, records } = await loadV2Records(projectRoot, {}, { config, projectId, homeDir });
  const byId = new Map(records.map((r) => [r.id, r]));
  const hits = await search(query, 'all', limit, { projectRoot, projectId, projectAliases, homeDir, now, taskId });

  const entries = hits.map((hit) => {
    const record = byId.get(hit.id) ?? null;
    const projectMatch = projectMatchOf(record, projectId, projectAliases);
    const prior = TYPE_PRIOR[hit.type] ?? 1;
    const redacted = redactWritePayload({ text: hit.snippet ?? '' }, { config }).payload.text;
    return {
      id: hit.id,
      type: hit.type,
      scope: hit.scope,
      projectMatch,
      wrongScope: projectMatch === 'mismatch' || projectMatch === 'unbound' || projectMatch === 'user-scope',
      status: record?.status ?? 'markdown',
      supersededBy: record?.superseded_by ?? null,
      supersedes: record?.supersedes ?? [],
      trustTier: hit.trustTier ?? null,
      authority: hit.authority ?? null,
      validUntil: hit.validUntil ?? null,
      freshness: hit.freshness?.state ?? null,
      validity: hit.validity ?? null,
      score: {
        total: Number((hit.relevanceScore ?? 0).toFixed(4)),
        typePrior: prior,
        bm25: Number(((hit.relevanceScore ?? 0) / prior).toFixed(4)),
      },
      reasons: hit.reasons ?? [],
      source: sourceOf(hit, record, scrub),
      snippet: scrub(redacted),
    };
  });

  // Excluded: counts by eligibility reason; superseded/forgotten as ids/counts only.
  const ctx = {
    projectId, projectAliases, includeUser: false, now: typeof now === 'number' ? now : Date.now(),
    ...(typeof taskId === 'string' && taskId ? { taskId } : {}),
  };
  const excludedByReason = {};
  const excludedIds = {}; // reason -> ids (capped), so an excluded record is named, never shown
  const superseded = [];
  let forgottenOrArchived = 0;
  // A note in docs/MEMORY.md may retire a stored record by id: name that note as the replacement.
  const notes = await loadMarkdownDocs(projectRoot, normalizeMemorySources(config), { config }).catch(() => []);
  const retiredBy = new Map(notes.flatMap((doc) => (doc.supersedes ?? []).map((id) => [id, doc.id])));
  for (const record of records) {
    if (!record.superseded_by && record.status === 'active' && retiredBy.has(record.id)) {
      superseded.push({ id: record.id, supersededBy: retiredBy.get(record.id), reason: 'project-note', replacedByCreator: null });
    }
    if (record.superseded_by) {
      // V5-17: the replacement's source identity (creator) and the reason the
      // old record left the current view travel with the supersession entry.
      const replacement = byId.get(record.superseded_by);
      superseded.push({
        id: record.id,
        supersededBy: record.superseded_by,
        reason: record.reason ?? null,
        replacedByCreator: replacement?.created_by ?? null,
      });
    } else if (record.status === 'archived') {
      forgottenOrArchived += 1;
    }
    const verdict = eligible(record, ctx, policy);
    if (!verdict.ok) {
      excludedByReason[verdict.reason] = (excludedByReason[verdict.reason] ?? 0) + 1;
      const ours = ['match', 'alias'].includes(projectMatchOf(record, projectId, projectAliases));
      if (NAMEABLE_EXCLUSIONS.has(verdict.reason) && ours && record.id) {
        const ids = (excludedIds[verdict.reason] ??= []);
        if (ids.length < MAX_EXCLUDED_IDS) ids.push(record.id);
      }
    }
  }
  return {
    query: scrub(redactWritePayload({ text: String(query ?? '') }, { config }).payload.text),
    projectId,
    store: state,
    returned: entries.length,
    hits: entries,
    excluded: {
      byReason: excludedByReason,
      idsByReason: excludedIds,
      forgottenOrArchived,
      supersededCount: superseded.length,
      superseded: superseded.slice(0, MAX_EXCLUDED_IDS),
    },
  };
}

export function formatRecallDiagnosis(diag) {
  const lines = [`[UKit] recall diagnosis: ${diag.returned} hit(s), project=${diag.projectId ?? 'none'}, store=${diag.store}`];
  diag.hits.forEach((h, i) => {
    lines.push(`#${i + 1} ${h.id} type=${h.type} scope=${h.scope} project=${h.projectMatch}${h.wrongScope ? ' WRONG-SCOPE' : ''}`);
    lines.push(`   status=${h.status} supersededBy=${h.supersededBy ?? 'none'} freshness=${h.freshness ?? 'n/a'} validity=${h.validity ?? 'n/a'}`);
    lines.push(`   score=${h.score.total} (bm25=${h.score.bm25} x typePrior=${h.score.typePrior}) reasons=${h.reasons.join(',') || 'none'}`);
    lines.push(`   source=${h.source.kind}:${h.source.ref}`);
    if (h.supersedes?.length) lines.push(`   supersedes=${h.supersedes.join(',')}`);
    lines.push(`   preview: ${h.snippet}`);
  });
  const ex = diag.excluded;
  lines.push(`excluded: forgotten/archived=${ex.forgottenOrArchived} superseded=${ex.supersededCount} byReason=${JSON.stringify(ex.byReason)}`);
  for (const s of ex.superseded) lines.push(`   superseded ${s.id} -> ${s.supersededBy}${s.reason ? ` reason=${s.reason}` : ''}${s.replacedByCreator ? ` replacedBy=${s.replacedByCreator}` : ''}`);
  for (const [reason, ids] of Object.entries(ex.idsByReason ?? {})) {
    for (const id of ids) lines.push(`   excluded ${id} reason=${reason}`);
  }
  return lines.join('\n');
}
