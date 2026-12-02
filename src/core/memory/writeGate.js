// writeGate.js — deterministic admission gate for record writes (3.5.4).
// No LLM. Called by mutateMemory on `add` / `update` after the schema build and
// the secret guard; returns a typed rejection with a one-line reason.
//
//   code            reason prefix        rule
//   too-large       too-large:           record text over RECORD_TEXT_MAX chars
//   no-evidence     no-evidence:         no source evidence (see hasSourceEvidence)
//   near-duplicate  near-duplicate:      lexical near-duplicate of a live record
//
// (schema -> `invalid-record`, secret -> `secret-detected` stay where they were
// in mutateMemory; the codes above are the gate's own.) Stored items are never
// rejected retroactively: the gate only looks at the incoming write.
//
// Source evidence (project lane), any one of:
//   - evidence[] entry kind 'file'   whose locator is an existing path inside the project
//   - evidence[] entry kind 'ledger' whose locator is an existing episode id (store or archive)
//   - evidence[] entry kind 'command' whose locator names a commit: `commit:<sha>` or a bare 7-40 hex sha
//   - an observation with meta.evidence.episodes that validateObservationEvidence accepts
// kinds 'manual' and 'import' are claims, not evidence, and do not count.
// Machine-generated writers (GENERATED_CREATORS) skip evidence and duplicate
// checks (their text is templated from a ledger); size still applies.
import fsp from 'node:fs/promises';
import path from 'node:path';

import { GENERATED_CREATORS, RECORD_TEXT_MAX, findNearDuplicate } from './memoryCheck.js';
import { tokenize } from './recallEngine.js';
import { guardWritePayload } from './writeGuard.js';
import { loadEpisodeIdsFor, validateObservationEvidence } from './observations.js';

const COMMIT_RE = /^(?:commit:)?[0-9a-f]{7,40}$/i;

async function fileExists(projectRoot, locator) {
  if (typeof projectRoot !== 'string' || typeof locator !== 'string' || !locator) return false;
  const root = path.resolve(projectRoot);
  const abs = path.resolve(root, locator);
  if (abs !== root && !abs.startsWith(root + path.sep)) return false;
  try {
    await fsp.stat(abs);
    // A symlink (or symlinked directory) inside the project may point outside
    // it: such a target is not project evidence.
    const real = await fsp.realpath(abs);
    const realRoot = await fsp.realpath(root).catch(() => root);
    const inside = (r, base) => r === base || r.startsWith(base + path.sep);
    return inside(real, realRoot) || inside(real, root);
  } catch {
    return false;
  }
}

/** hasSourceEvidence(record, {projectRoot}) -> Promise<{ok, detail?}> */
export async function hasSourceEvidence(record, { projectRoot } = {}) {
  if (record?.type === 'observation') {
    const res = await validateObservationEvidence(record, { projectRoot });
    return res.ok ? { ok: true } : { ok: false, detail: res.reason };
  }
  let episodeIds = null;
  for (const ev of Array.isArray(record?.evidence) ? record.evidence : []) {
    if (!ev || typeof ev.locator !== 'string') continue;
    if (ev.kind === 'file' && await fileExists(projectRoot, ev.locator)) return { ok: true };
    if (ev.kind === 'command' && COMMIT_RE.test(ev.locator)) return { ok: true };
    if (ev.kind === 'ledger') {
      episodeIds ??= await loadEpisodeIdsFor(projectRoot).catch(() => new Set());
      if (episodeIds.has(ev.locator)) return { ok: true };
    }
  }
  return { ok: false, detail: 'add evidence: a file path that exists, a commit sha, or an episode id' };
}

/**
 * checkProposalText({ text, existing, config, projectId }) -> { ok: true } | { ok, code, reason, labels? }
 * Text-only gate for `ukit memory propose` (a human approves candidates, so no
 * evidence rule): size cap, secret scan, near-duplicate of `existing` ([{id,text}],
 * pending + approved candidates). Honours memory.writeGate 'off'.
 */
export function checkProposalText({ text, existing = [], config = null, projectId = null } = {}) {
  const mode = config?.memory?.writeGate;
  if (mode === false || mode === 'off') return { ok: true };
  const body = String(text ?? '');
  if (body.length > RECORD_TEXT_MAX) {
    return {
      ok: false, code: 'too-large',
      reason: `too-large: text is ${body.length} chars (max ${RECORD_TEXT_MAX}); move the detail to docs/memory/ and keep one line here`,
    };
  }
  const guarded = guardWritePayload({ text: body }, { config, projectId });
  if (guarded?.ok === false) {
    return { ok: false, code: 'secret-detected', reason: guarded.reason ?? 'secret-detected', labels: guarded.labels };
  }
  const dup = findNearDuplicate(body, existing, tokenize);
  if (dup) {
    return {
      ok: false, code: 'near-duplicate',
      reason: `near-duplicate: ${Math.round(dup.similarity * 100)}% lexical overlap with ${dup.id}; approve or reject that candidate instead`,
    };
  }
  return { ok: true };
}

const isLive = (r) => r && r.status !== 'archived' && !r.superseded_by;

/**
 * checkRecordWrite({ record, records, projectRoot, op, replaces }) ->
 *   { ok: true } | { ok: false, code, reason }
 * record: the built (validated) record or, for update, the would-be merged record.
 * records: current store contents. replaces: ids this write supersedes or updates
 * (excluded from the duplicate comparison). op 'update' only enforces the rules
 * the patch can break (size, duplicate of changed text, evidence it supplies).
 */
export async function checkRecordWrite({
  record, records = [], projectRoot = null, op = 'add', replaces = [], patch = null, strict = false,
} = {}) {
  const text = String(record?.text ?? '');
  const touchesText = op === 'add' || (patch && 'text' in patch);
  if (touchesText && text.length > RECORD_TEXT_MAX) {
    return {
      ok: false, code: 'too-large',
      reason: `too-large: text is ${text.length} chars (max ${RECORD_TEXT_MAX}); move the detail to docs/memory/ and keep one line here`,
    };
  }
  // Evidence and near-duplicate rules are for agent-authored notes (strict).
  // Legacy callers that write bare records (tests, tools, restore flows) pass
  // the size cap only; generated writers are exempt even when strict.
  if (!strict || GENERATED_CREATORS.has(record?.created_by)) return { ok: true };

  const touchesEvidence = op === 'add' || (patch && ('evidence' in patch || 'meta' in patch || patch.type === 'observation'));
  if (touchesEvidence && projectRoot) {
    const res = await hasSourceEvidence(record, { projectRoot });
    if (!res.ok) return { ok: false, code: 'no-evidence', reason: `no-evidence: ${res.detail}` };
  }

  if (touchesText) {
    const skip = new Set([record.id, ...replaces, ...(Array.isArray(record.supersedes) ? record.supersedes : [])]);
    const dup = findNearDuplicate(text, records.filter((r) => isLive(r) && !skip.has(r.id)), tokenize);
    if (dup) {
      return {
        ok: false, code: 'near-duplicate',
        reason: `near-duplicate: ${Math.round(dup.similarity * 100)}% lexical overlap with ${dup.id}; update it, or pass supersedes: ["${dup.id}"] to replace it`,
      };
    }
  }
  return { ok: true };
}
