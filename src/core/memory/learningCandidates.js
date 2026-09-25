// learningCandidates.js — M04.2 learning candidates (SPEC §5 FR-016, FR-018; C11).
//
// Normalizes repeated corrections/suppressions/escalations/verification-gaps
// into observation records, then promotes them to LearningCandidate records
// (C11) only after configured recurrence AND cross-session evidence.
//
// Contracts:
//   * Gated by `learning.candidates.stage` — 'off' (default) means zero
//     writes: observeLearningSignal is a no-op, maybeCreateCandidate returns
//     null. At 'shadow'/'canary'/'default' everything is still REPORT-ONLY:
//     candidates are created with meta.status 'proposed' and promotion stays
//     manual via the existing pending-candidate flow in store.js.
//   * Observations are memoryV2 records (provenance 'learning-observation');
//     candidates are memoryV2 records (provenance 'learning-candidate').
//     No second store.
//   * Scope classification is conservative: any session-scoped signal pins
//     the candidate to 'session' — session signals never leak to
//     project/user.
//   * Conflict detection prefers conditional refinement; project constraints
//     outrank user preferences (C11).
//   * NEVER THROWS on malformed signals — they are skipped, not fatal.

import crypto from 'node:crypto';
import { loadRuntimeConfig, resolveConfigStage } from '../runtimeConfig.js';
import { queryRecords } from './storeV2.js';
import { mutateMemory } from './mutateMemory.js';

export const OBSERVATION_PROVENANCE = 'learning-observation';
export const CANDIDATE_PROVENANCE = 'learning-candidate';

const SIGNAL_KINDS = new Set([
  'correction',
  'suppression',
  'escalation',
  'verification-gap',
]);

// C11 proposalType per signal kind.
const PROPOSAL_TYPE_BY_KIND = {
  correction: 'preference',
  suppression: 'constraint',
  escalation: 'knowledge',
  'verification-gap': 'overlay',
};

// C11 candidate scopes → memoryV2 record scopes.
const CANDIDATE_TO_RECORD_SCOPE = {
  session: 'session',
  project: 'repo',
  user: 'user',
};

const DEFAULT_MIN_OCCURRENCES = 3;
const DEFAULT_MIN_SESSIONS = 2;
const MAX_EVIDENCE_REFS = 24;
// Records live in the single records.json document — bound every field that
// carries caller-controlled text so a signal can never grow it unboundedly.
const MAX_SIGNAL_TEXT = 512;
const MAX_META_FIELD = 512;

function boundText(value, max = MAX_META_FIELD) {
  if (value == null) return null;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return typeof text === 'string' ? text.slice(0, max) : null;
}

// Like boundText but preserves non-string scalars (numbers/booleans) so a
// proposedDelta value keeps its type for downstream overlay conversion.
function boundField(value, max = MAX_META_FIELD) {
  if (value == null) return null;
  if (typeof value !== 'string') return value;
  return value.slice(0, max);
}

// Bounds a proposedDelta in place-shape: {field, value} stay typed fields —
// stringifying the whole object would break detectCandidateConflicts and
// overlayFromCandidate, which read delta.field/delta.value.
function boundDelta(delta) {
  if (delta == null || typeof delta !== 'object') return boundText(delta);
  return {
    ...delta,
    field: boundField(delta.field),
    value: boundField(delta.value),
  };
}

function normalizeText(text) {
  return String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function normalizeValue(value) {
  if (value == null) return '';
  return normalizeText(typeof value === 'string' ? value : JSON.stringify(value));
}


function signalScopeHint(signal) {
  const hint = signal?.scopeHint ?? signal?.scope;
  return hint === 'project' || hint === 'user' ? hint : 'session';
}

async function candidatesConfig(projectRoot) {
  const config = await loadRuntimeConfig(projectRoot);
  const stage = resolveConfigStage(config, 'learning.candidates.stage');
  const raw = config?.learning?.candidates ?? {};
  return {
    stage,
    minOccurrences: Number.isFinite(raw.minOccurrences) && raw.minOccurrences > 0
      ? raw.minOccurrences
      : DEFAULT_MIN_OCCURRENCES,
    minSessions: Number.isFinite(raw.minSessions) && raw.minSessions > 0
      ? raw.minSessions
      : DEFAULT_MIN_SESSIONS,
  };
}

/**
 * classifyCandidateScope(signal) → 'session' | 'project' | 'user'
 * Conservative: unknown/absent hints resolve to 'session'.
 */
export function classifyCandidateScope(signal) {
  return signalScopeHint(signal);
}

/**
 * detectCandidateConflicts(candidate, existing) → conflicts[]
 * A conflict is a contradiction on the same target: the candidate proposes a
 * different value for a field an existing project_rule/constraint already
 * pins. Project (repo-scoped) constraints outrank user-scoped candidates —
 * the conflict is flagged `outranked` and resolved by conditional refinement
 * rather than silent override.
 */
export function detectCandidateConflicts(candidate, existing = []) {
  const target = normalizeText(candidate?.target ?? candidate?.proposedDelta?.field);
  if (!target) return [];
  const proposedValue = normalizeValue(
    candidate?.proposedDelta?.value ?? candidate?.proposedDelta,
  );

  const conflicts = [];
  for (const record of existing ?? []) {
    if (!record || record.status === 'archived') continue;
    if (record.provenance === CANDIDATE_PROVENANCE
        && record.meta?.status !== 'approved') continue;
    const recordTarget = normalizeText(record.meta?.target ?? record.meta?.constraint);
    if (!recordTarget || recordTarget !== target) continue;
    const recordValue = normalizeValue(record.meta?.value);
    if (!recordValue || recordValue === proposedValue) continue;
    const isProjectConstraint = record.type === 'project_rule' || record.scope === 'repo';
    conflicts.push({
      type: 'contradiction',
      recordId: record.id,
      target,
      existingValue: record.meta?.value ?? null,
      proposedValue: candidate?.proposedDelta?.value ?? null,
      outranked: isProjectConstraint && candidate?.scope === 'user',
      resolution: 'conditional-refinement',
    });
  }
  return conflicts;
}

/**
 * observeLearningSignal(projectRoot, signal) → observation record | null
 * signal: { kind, text, sessionId?, projectId?, scopeHint?, target?,
 *           condition?, proposedDelta?, evidenceRef? }
 * Returns null when the feature stage is 'off' or the signal is malformed.
 */
export async function observeLearningSignal(projectRoot, signal = {}) {
  const { stage } = await candidatesConfig(projectRoot);
  if (stage === 'off') return null;
  if (!SIGNAL_KINDS.has(signal?.kind) || !normalizeText(signal?.text)) return null;

  // Every caller-controlled string is bounded — records.json is a single
  // document, so an unbounded signal would grow it without limit.
  const text = boundText(signal.text, MAX_SIGNAL_TEXT);
  const target = boundText(signal.target);
  const signature = `${signal.kind}:${normalizeText(target ?? text)}`.slice(0, MAX_META_FIELD);
  // Idempotency is per (signature, session): the same signal re-observed in
  // the same session is one record, while distinct sessions still count as
  // separate occurrences for the minSessions promotion gate.
  const signalHash = crypto.createHash('sha1')
    .update(`${signature}|${boundText(signal.sessionId) ?? ''}`)
    .digest('hex');

  try {
    const res = await mutateMemory(
      { kind: 'project', projectRoot },
      {
        op: 'add',
        payload: {
          type: 'derived_fact',
          scope: CANDIDATE_TO_RECORD_SCOPE[signalScopeHint(signal)],
          text: `learning-signal ${signal.kind}: ${String(text).trim()}`,
          provenance: OBSERVATION_PROVENANCE,
          confidence: 0.3,
          createdBy: 'learning-observe',
          projectId: boundText(signal.projectId),
          trustTier: 'observation',
          meta: {
            kind: signal.kind,
            signature,
            sessionId: boundText(signal.sessionId),
            scopeHint: signalScopeHint(signal),
            target,
            condition: boundText(signal.condition),
            proposedDelta: boundDelta(signal.proposedDelta),
            evidenceRef: boundText(signal.evidenceRef),
            observedAt: Date.now(),
          },
        },
        idempotencyKey: `obs:${signalHash}`,
        actor: 'learning',
      },
      // Recurring signals share meta.signature with different text — generic
      // classification would REVIEW-archive them as 'contradiction'. Dedupe
      // here is the idempotency journal, not text classification.
      { classifyAdd: () => ({ action: 'ADD' }) },
    );
    if (res.status === 'ok' || res.status === 'duplicate') return res.record ?? null;
    return null;
  } catch {
    return null;
  }
}

function candidateText(kind, signalText, occurrences, sessions) {
  return `Learning candidate (${kind}): "${String(signalText).trim()}" — observed ${occurrences}× across ${sessions} sessions.`;
}

/**
 * maybeCreateCandidate(projectRoot) → candidate record | null
 * Scans observation records, groups by signature + projectId, and promotes
 * the first eligible group (occurrences >= minOccurrences AND distinct
 * sessions >= minSessions) into a proposed LearningCandidate. Idempotent —
 * an existing proposed/approved candidate for the signature is returned
 * instead of duplicated.
 */
export async function maybeCreateCandidate(projectRoot) {
  const { stage, minOccurrences, minSessions } = await candidatesConfig(projectRoot);
  if (stage === 'off') return null;

  const records = await queryRecords(projectRoot, {});
  const observations = records
    .filter((r) => r.provenance === OBSERVATION_PROVENANCE && r.status !== 'archived')
    .sort((a, b) => (a.meta?.observedAt ?? a.created_at ?? 0) - (b.meta?.observedAt ?? b.created_at ?? 0));
  const existingCandidates = records.filter((r) => r.provenance === CANDIDATE_PROVENANCE);

  const groups = new Map();
  for (const obs of observations) {
    const key = `${obs.project_id ?? ''}|${obs.meta?.signature ?? ''}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(obs);
  }

  let firstExisting = null;
  for (const group of groups.values()) {
    const signature = group[0]?.meta?.signature;
    const projectId = group[0]?.project_id ?? null;

    const existing = existingCandidates.find(
      (r) => r.meta?.signature === signature
        && (r.project_id ?? null) === projectId
        && (r.meta?.status === 'proposed' || r.meta?.status === 'approved'),
    );
    // Remember the first existing candidate but KEEP SCANNING — returning it
    // here starved every later eligible group: group A's candidate blocked
    // group B's from ever being created.
    if (existing) {
      firstExisting ??= existing;
      continue;
    }

    const sessions = new Set(group.map((o) => o.meta?.sessionId ?? null));
    if (group.length < minOccurrences || sessions.size < minSessions) continue;

    const scope = group.reduce(
      (narrowest, o) => {
        const s = o.meta?.scopeHint ?? 'session';
        return s === 'session' ? 'session' : narrowest === 'session' ? 'session' : s === 'project' ? 'project' : narrowest;
      },
      'user',
    );

    const first = group[0];
    const evidenceRefs = group
      .flatMap((o) => [o.meta?.evidenceRef, o.id])
      .filter(Boolean)
      .slice(0, MAX_EVIDENCE_REFS);

    const draft = {
      scope,
      target: first.meta?.target ?? null,
      proposedDelta: first.meta?.proposedDelta ?? { field: first.meta?.target ?? null, value: first.text },
    };
    const conflicts = detectCandidateConflicts(draft, records);

    const candidateId = `lc_${crypto.randomBytes(6).toString('hex')}`;
    try {
      const res = await mutateMemory(
        { kind: 'project', projectRoot },
        {
          op: 'add',
          payload: {
            type: 'derived_fact',
            scope: CANDIDATE_TO_RECORD_SCOPE[scope],
            text: candidateText(first.meta?.kind, first.text, group.length, sessions.size),
            provenance: CANDIDATE_PROVENANCE,
            confidence: Math.min(0.9, 0.4 + group.length * 0.1),
            createdBy: 'learning-candidate',
            projectId,
            trustTier: 'candidate',
            meta: {
              id: candidateId,
              candidateId,
              schemaVersion: 1,
              status: 'proposed',
              signature,
              kind: first.meta?.kind ?? null,
              scope,
              proposalType: PROPOSAL_TYPE_BY_KIND[first.meta?.kind] ?? 'knowledge',
              condition: first.meta?.condition ?? `when ${first.meta?.kind ?? 'signal'} recurs`,
              proposedDelta: draft.proposedDelta,
              target: draft.target,
              evidenceRefs,
              occurrences: group.length,
              sessions: sessions.size,
              conflicts,
            },
          },
          idempotencyKey: `cand:${projectId ?? ''}|${signature}`,
          actor: 'learning',
        },
        // Candidate text differs from its source observations under the same
        // meta.signature — generic classification would REVIEW-archive it as
        // 'contradiction'. Dedupe is the signature scan above + journal.
        { classifyAdd: () => ({ action: 'ADD' }) },
      );
      if (res.status === 'ok' || res.status === 'duplicate') return res.record ?? null;
      return null;
    } catch {
      return null;
    }
  }

  return firstExisting;
}
