// writeClassification — deterministic classification of incoming writes
// (SPEC §5 FR-020..FR-022). Pure, no I/O: same candidate + existing set
// always yields the same {action, targetId?, reason}. Wired into
// mutateMemory op:'add' as the default classifyAdd so duplicates,
// enrichments, supersessions, and conflicts resolve predictably; conflicts
// and user-edited records land in a bounded REVIEW queue, never
// auto-authoritative.
//
// Normalization matches store.js normalizePatternText: lowercase +
// whitespace-collapse + trim.

import { MAX_EVIDENCE } from './records.js';

export const REVIEW_QUEUE_MAX = 64;

const USER_WRITERS = new Set(['user', 'cli']);
const NEGATION_PREFIXES = ['not ', 'never '];

function normalizeText(text) {
  return String(text ?? '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();
}

function candidateProjectId(candidate) {
  return candidate?.project_id ?? candidate?.projectId ?? null;
}

function candidateCreatedBy(candidate) {
  return candidate?.created_by ?? candidate?.createdBy ?? null;
}

function candidateEvidence(candidate) {
  return Array.isArray(candidate?.evidence) ? candidate.evidence : [];
}

function evidenceKey(entry) {
  return `${entry?.kind ?? ''}:${entry?.locator ?? ''}`;
}

function hasDelta(candidate, match) {
  const existingKeys = new Set((match.evidence ?? []).map(evidenceKey));
  if (candidateEvidence(candidate).some((e) => !existingKeys.has(evidenceKey(e)))) {
    return true;
  }
  const provenance = candidate?.provenance;
  if (provenance != null && provenance !== match.provenance) return true;
  const confidence = candidate?.confidence;
  if (typeof confidence === 'number' && confidence !== match.confidence) return true;
  return false;
}

function isUserEdited(record) {
  return USER_WRITERS.has(record?.created_by) || record?.meta?.userEdited === true;
}

function stripNegation(text) {
  for (const prefix of NEGATION_PREFIXES) {
    if (text.startsWith(prefix)) return text.slice(prefix.length);
  }
  return text;
}

function isNegationFlip(a, b) {
  if (a === b) return false;
  return stripNegation(a) === b || stripNegation(b) === a;
}

function sameKey(candidate, record) {
  return normalizeText(candidate?.text) === normalizeText(record?.text)
    && (candidate?.scope ?? 'repo') === record?.scope
    && candidateProjectId(candidate) === (record?.project_id ?? null);
}

/**
 * classifyWrite(candidate, existing, {now} = {}) →
 *   {action:'ADD'|'ENRICH'|'SUPERSEDE'|'NOOP'|'REVIEW', targetId?, reason}
 * `existing` is the record list inside the locked write. Pure + deterministic.
 */
export function classifyWrite(candidate, existing = [], { now } = {}) {
  const records = Array.isArray(existing) ? existing : [];
  const active = records.filter((r) => r?.status === 'active');
  const candidateId = candidate?.id ?? candidate?.recordId ?? null;

  // (c) explicit supersession — validated before key matching so a malformed
  // supersedes list can never silently fall through to ADD/ENRICH.
  const supersedes = Array.isArray(candidate?.supersedes) ? candidate.supersedes : [];
  if (supersedes.length > 0) {
    const targets = [];
    for (const id of supersedes) {
      const target = records.find((r) => r.id === id);
      if (!target || target.id === candidateId || target.superseded_by != null
          || target.status === 'archived') {
        return { action: 'REVIEW', reason: 'supersede-invalid' };
      }
      targets.push(target);
    }
    // (f) user-edited targets are never silently superseded.
    const writer = candidateCreatedBy(candidate);
    if (targets.some((t) => isUserEdited(t) && t.created_by !== writer)) {
      return { action: 'REVIEW', reason: 'user-edit-conflict' };
    }
    return { action: 'SUPERSEDE', targetId: targets[0].id, targetIds: targets.map((t) => t.id) };
  }

  const keyMatch = active.find((r) => sameKey(candidate, r));
  if (keyMatch) {
    // (f) same-key writes against a user/cli-authored record from a different
    // writer go to REVIEW — user edits are never silently enriched away.
    const writer = candidateCreatedBy(candidate);
    if (isUserEdited(keyMatch) && writer != null && keyMatch.created_by !== writer) {
      return { action: 'REVIEW', targetId: keyMatch.id, reason: 'user-edit-conflict' };
    }
    // (a) identical key, no new evidence/provenance/confidence → NOOP.
    if (!hasDelta(candidate, keyMatch)) {
      return { action: 'NOOP', targetId: keyMatch.id };
    }
    // (b) same key with new evidence/provenance/confidence → ENRICH.
    return { action: 'ENRICH', targetId: keyMatch.id };
  }

  const candidateText = normalizeText(candidate?.text);
  const sameText = active.filter((r) => normalizeText(r?.text) === candidateText);

  // (d) same normalized text under a different scope/project_id → ambiguous.
  if (sameText.length > 0) {
    return { action: 'REVIEW', reason: 'scope-ambiguous' };
  }

  // (e) contradiction heuristic — same meta.signature/meta.subject with a
  // different value/text, or a negation-only text delta.
  const signature = candidate?.meta?.signature ?? candidate?.signature;
  const subject = candidate?.meta?.subject ?? candidate?.subject;
  for (const record of active) {
    const sameHandle = (signature != null && record?.meta?.signature === signature)
      || (subject != null && record?.meta?.subject === subject);
    if (sameHandle && normalizeText(record.text) !== candidateText) {
      return { action: 'REVIEW', reason: 'contradiction' };
    }
    if (isNegationFlip(candidateText, normalizeText(record?.text))) {
      return { action: 'REVIEW', reason: 'contradiction' };
    }
  }

  return { action: 'ADD' };
}

/**
 * mergeEvidence(existing, incoming) → evidence[] — union by kind:locator,
 * bounded at MAX_EVIDENCE (existing entries keep precedence).
 */
export function mergeEvidence(existing = [], incoming = []) {
  const merged = [...(Array.isArray(existing) ? existing : [])];
  const seen = new Set(merged.map(evidenceKey));
  for (const entry of Array.isArray(incoming) ? incoming : []) {
    const key = evidenceKey(entry);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(entry);
    if (merged.length >= MAX_EVIDENCE) break;
  }
  return merged.slice(0, MAX_EVIDENCE);
}
