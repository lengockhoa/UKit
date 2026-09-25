/**
 * optimizationKnowledge.js (TASK-013, SPEC §5 DF-FR02/DF-FR12, §7, §8) —
 * append-only optimization knowledge base.
 *
 *   createOptimizationStore({ root, clock? })
 *     → { recordOptimization(entry): { id }, listOptimizations(filter?), storePath }
 *
 * Persists the evidence-linked optimization lineage — hypothesis →
 * pre-registered experiment → guardrails → decision → rollback — as an
 * append-only JSONL file under the observability storage root. Records are
 * immutable once written: a reversal is a NEW record linked via
 * `supersedes`, never a rewrite, and negative results are never erased.
 *
 * Provenance layers (DF-FR02) stay separate: `provenance.source` must name
 * one of PROVENANCE_SOURCES. A finding with no evidence refs or an unknown
 * provenance source is stored with `decision: 'unsupported'` — evaluator
 * opinion is recorded, never promoted to fact or policy.
 *
 * Invariants (SPEC §12, DF-FR12):
 *   - `decision: 'promoted'` or `applied: true` REQUIRE
 *     `controlled_rollout.evidence_refs` AND a non-empty
 *     `alternative_explanations` list — no promotion from token
 *     reduction alone; violating entries throw TypeError.
 *   - `decision: 'unsupported'` records can never carry `applied: true`.
 *   - This module writes ONLY inside `root` — no runtime config, no
 *     learning artifacts, no automatic application of anything.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const OPTIMIZATION_STORE_FILE = 'optimization-kb.jsonl';

export const DECISIONS = Object.freeze([
  'hypothesis',
  'promoted',
  'rejected',
  'rolled_back',
  'unsupported',
]);

/** The four provenance layers of DF-FR02 — anything else is unsupported. */
export const PROVENANCE_SOURCES = Object.freeze([
  'observed_fact',
  'derived_metric',
  'evaluated_judgment',
  'optimization_decision',
]);

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function stringList(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((v) => typeof v === 'string' && v.length > 0))].sort();
}

function dataCopy(value, fallback) {
  if (value === undefined) return fallback;
  return JSON.parse(JSON.stringify(value));
}

function hasControlledRolloutEvidence(entry) {
  return (
    isPlainObject(entry.controlled_rollout) &&
    Array.isArray(entry.controlled_rollout.evidence_refs) &&
    entry.controlled_rollout.evidence_refs.some((r) => typeof r === 'string' && r.length > 0)
  );
}

function countExistingLines(storePath) {
  try {
    const text = fs.readFileSync(storePath, 'utf8');
    if (text.length === 0) return 0;
    return text.endsWith('\n') ? text.split('\n').length - 1 : text.split('\n').length;
  } catch {
    return 0;
  }
}

export function createOptimizationStore({ root, clock } = {}) {
  if (typeof root !== 'string' || root.length === 0) {
    throw new TypeError('createOptimizationStore: root must be a non-empty directory path');
  }
  const storePath = path.join(root, OPTIMIZATION_STORE_FILE);
  const now = typeof clock === 'function' ? clock : () => new Date().toISOString();

  function recordOptimization(entry) {
    if (!isPlainObject(entry)) {
      throw new TypeError('recordOptimization: entry must be an object');
    }

    const evidenceRefs = stringList(entry.evidence_refs);
    const provenanceSource =
      isPlainObject(entry.provenance) && typeof entry.provenance.source === 'string'
        ? entry.provenance.source
        : null;
    const supported = evidenceRefs.length > 0 && PROVENANCE_SOURCES.includes(provenanceSource);

    let decision = DECISIONS.includes(entry.decision) ? entry.decision : 'hypothesis';
    let applied = entry.applied === true;

    if (!supported) {
      // Evaluator opinion without evidence/provenance is stored but can
      // never be promoted or applied — the invariant is enforced here.
      decision = 'unsupported';
      applied = false;
    } else if ((decision === 'promoted' || applied) && !hasControlledRolloutEvidence(entry)) {
      throw new TypeError(
        'recordOptimization: decision promoted / applied requires controlled_rollout.evidence_refs',
      );
    } else if (decision === 'promoted' || applied) {
      const alternatives = stringList(entry.alternative_explanations);
      if (alternatives.length === 0) {
        throw new TypeError(
          'recordOptimization: decision promoted / applied requires alternative_explanations',
        );
      }
    }

    const core = {
      opportunity_id: typeof entry.opportunity_id === 'string' ? entry.opportunity_id : null,
      hypothesis: typeof entry.hypothesis === 'string' ? entry.hypothesis : null,
      baseline: dataCopy(entry.baseline, null),
      variant: dataCopy(entry.variant, null),
      evidence_refs: evidenceRefs,
      guardrail: dataCopy(entry.guardrail, null),
      decision,
      applied,
      controlled_rollout: dataCopy(entry.controlled_rollout, null),
      provenance: { source: provenanceSource },
      versions: dataCopy(entry.versions, {}),
      rollback_criterion:
        typeof entry.rollback_criterion === 'string' ? entry.rollback_criterion : null,
      supersedes: stringList(entry.supersedes),
      alternative_explanations: stringList(entry.alternative_explanations),
      created_at: now(),
    };

    const seq = countExistingLines(storePath) + 1;
    const digest = crypto
      .createHash('sha256')
      .update(`${seq}:${JSON.stringify(core)}`)
      .digest('hex')
      .slice(0, 12);
    const record = { id: `opt-${seq}-${digest}`, ...core };

    fs.mkdirSync(root, { recursive: true });
    fs.appendFileSync(storePath, `${JSON.stringify(record)}\n`, 'utf8');
    return { id: record.id };
  }

  function listOptimizations(filter = {}) {
    let text;
    try {
      text = fs.readFileSync(storePath, 'utf8');
    } catch {
      return [];
    }
    const records = [];
    for (const line of text.split('\n')) {
      if (line.length === 0) continue;
      try {
        const parsed = JSON.parse(line);
        if (isPlainObject(parsed)) records.push(parsed);
      } catch {
        // Corrupt line: skip — the KB degrades, it never throws on read.
      }
    }
    const { decision, opportunity_id } = isPlainObject(filter) ? filter : {};
    return records.filter(
      (r) =>
        (decision === undefined || r.decision === decision) &&
        (opportunity_id === undefined || r.opportunity_id === opportunity_id),
    );
  }

  return { recordOptimization, listOptimizations, storePath };
}
