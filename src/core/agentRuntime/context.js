// Bounded runtime-context compiler (G5 / TASK-002) + subagent context
// manifest builder (C89-006 / SPEC §7).
// Pure module: no I/O, no runtimeConfig reads, no adapter/gate imports.
// Compiles goal / verified state / evidence / memory records into a frozen
// BoundedContext under a hard byte budget that includes framing and
// provenance labels. Every included item carries {source, ref, bytes, age?};
// every dropped item is listed in omitted[] with {source, ref, reason} —
// omission is always visible, never silent.
//
// Memory records pass through src/core/memory/policy.js eligible();
// ineligible records are excluded (omitted with the policy reason), and
// eligible-but-unverified records are labeled 'unverified' and quoted —
// never injected as instruction.
import crypto from 'node:crypto';

import { validateTaskContract } from './contract.js';
import { eligible } from '../memory/policy.js';
import { isSensitivePath } from '../../index/sensitivePath.js';

const STALE_MS = 15 * 60 * 1000; // default freshness window for evidence

const HEADER = '# UKit runtime context';
const FOOTER = '# end context';

function byteLen(s) {
  return Buffer.byteLength(s, 'utf8');
}

function oneLine(text) {
  return String(text).split('\n').join(' ');
}

// Each candidate: { source, ref, label|null, age?, line, required }
function renderLine(c) {
  const label = c.label ? ` ${c.label}` : '';
  const age = c.age != null ? ` age=${c.age}ms` : '';
  const prefix = c.label === 'unverified' ? '> ' : '';
  return `${prefix}[${c.source}${label} ref=${oneLine(c.ref)}${age}] ${oneLine(c.text)}`;
}

export function compileRuntimeContext({
  task,
  verifiedState,
  evidence,
  memoryRecords,
  budget,
  now,
} = {}) {
  const nowMs = typeof now === 'number' ? now : Date.now();

  if (typeof budget !== 'number' || !Number.isFinite(budget) || budget <= 0) {
    return { ok: false, code: 'malformed_input' };
  }
  if (task == null || typeof task !== 'object' || typeof task.goal !== 'string' || task.goal.length === 0) {
    return { ok: false, code: 'malformed_input' };
  }
  if (evidence != null && !Array.isArray(evidence)) {
    return { ok: false, code: 'malformed_input' };
  }
  if (memoryRecords != null && !Array.isArray(memoryRecords)) {
    return { ok: false, code: 'malformed_input' };
  }

  const candidates = [];
  const omitted = [];
  const push = (c, required = false) => candidates.push({ ...c, required });
  const omit = (source, ref, reason) =>
    omitted.push(Object.freeze({ source, ref, reason }));

  // Goal is always required — a context with no goal is not a context.
  push({ source: 'task', ref: task.id != null ? String(task.id) : 'task', text: `goal: ${task.goal}` }, true);

  if (verifiedState != null) {
    const text = typeof verifiedState === 'string' ? verifiedState : verifiedState.summary;
    if (typeof text === 'string' && text.length > 0) {
      push({ source: 'verified-state', ref: verifiedState.ref != null ? String(verifiedState.ref) : 'state', text }, true);
    }
  }

  for (const ev of evidence || []) {
    if (ev == null || typeof ev !== 'object' || typeof ev.content !== 'string') {
      omit('evidence', ev && ev.ref != null ? String(ev.ref) : 'unknown', 'malformed_input');
      continue;
    }
    const source = typeof ev.source === 'string' ? ev.source : 'evidence';
    const ref = ev.ref != null ? String(ev.ref) : 'unknown';
    const ttl = Number.isFinite(ev.ttlMs) ? ev.ttlMs : STALE_MS;
    const age = typeof ev.observedAt === 'number' ? nowMs - ev.observedAt : null;
    if (age != null && age > ttl) {
      omit(source, ref, 'stale');
      continue;
    }
    push({ source, ref, text: ev.content, age });
  }

  const memContext = {
    projectId:
      (verifiedState && typeof verifiedState.projectId === 'string' ? verifiedState.projectId : null)
      ?? (typeof task.projectId === 'string' ? task.projectId : null),
    now: nowMs,
  };

  for (const rec of memoryRecords || []) {
    const ref = rec && rec.id != null ? String(rec.id) : 'memory';
    const verdict = eligible(rec, memContext);
    if (!verdict.ok) {
      omit('memory', ref, verdict.reason);
      continue;
    }
    const text = typeof rec.content === 'string' ? rec.content
      : typeof rec.text === 'string' ? rec.text
      : null;
    if (text == null) {
      omit('memory', ref, 'malformed_input');
      continue;
    }
    const unverified = rec.verified !== true && rec.trust_tier !== 'verified';
    push({ source: 'memory', ref, text, label: unverified ? 'unverified' : null });
  }

  const framingBytes = byteLen(`${HEADER}\n\n${FOOTER}\n`);
  let used = framingBytes;
  const includedLines = [];
  const included = [];

  for (const c of candidates) {
    const line = renderLine(c);
    const lineBytes = byteLen(line) + 1; // trailing newline
    if (used + lineBytes <= budget) {
      used += lineBytes;
      includedLines.push(line);
      const item = { source: c.source, ref: c.ref, bytes: lineBytes };
      if (c.age != null) item.age = c.age;
      if (c.label) item.label = c.label;
      included.push(Object.freeze(item));
    } else if (c.required) {
      // A required element cannot fit: nothing useful can be emitted.
      return { ok: false, code: 'over_budget' };
    } else {
      omit(c.source, c.ref, 'over_budget');
    }
  }

  const packet = `${HEADER}\n${includedLines.join('\n')}\n${FOOTER}\n`;
  return {
    ok: true,
    context: Object.freeze({
      packet,
      included: Object.freeze(included),
      omitted: Object.freeze(omitted),
    }),
  };
}

// --- C89-006: subagent ContextManifest (SPEC §7, FR-05) ---------------------
// `buildSubagentContext` selects isolated/curated context for a delegated
// role from caller-supplied candidates and emits a traceable manifest:
// every include/exclude carries reason + provenance + a deterministic token
// estimate, required contract fields are never dropped by size pressure,
// sensitive/secret refs are redacted before any retrieval runs, exact
// duplicates collapse while keeping lineage (sourceRefs), and a requested
// `fork` is honestly labeled `fork_unavailable` until a host probe proves
// real state inheritance — a summary copy is never a fork.
//
// The builder stays pure: it performs no fs/config/adapter access itself.
// Optional original verification is injected through `resolveOriginal`
// (wired to eventStore.resolveRunArtifact by callers that need it);
// persistence is eventStore.persistContextManifestRef, not this module.

const MANIFEST_VERSION = 1;
export const CONTEXT_MANIFEST_POLICY_VERSION = 'context-selection.v1';

// Deterministic local estimator (chars/4, min 1) — matches the codebase
// convention without importing the I/O-bearing token module.
function estimateTokens(value) {
  const text = String(value ?? '');
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

const isNonEmptyStr = (v) => typeof v === 'string' && v.length > 0;
const isPlainRec = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Fingerprint an item's content exactly (SPEC §7: exact dedupe only first —
// semantic pruning is deferred). Items with no content fall back to the ref.
function fingerprintOf(ref, text) {
  const payload = text != null && text !== '' ? text : `<no-content:${ref}>`;
  return crypto.createHash('sha256').update(payload).digest('hex');
}

const KNOWN_MODES = Object.freeze(['isolated', 'curated', 'fork']);

function forkCellStatus(hostCapabilities) {
  return hostCapabilities?.capabilities?.fork?.status ?? null;
}

/**
 * Assemble a subagent ContextManifest (SPEC §7).
 *
 * @param {object} args
 * @param {object} args.taskContract TaskContract v1 (validateTaskContract
 *   enforced at this boundary — a malformed contract gets no context).
 * @param {string} args.role child role; defaults to taskContract.role.
 * @param {string} [args.mode] 'isolated'|'curated'|'fork'; defaults to
 *   taskContract.contextMode then 'curated'. 'fork' resolves
 *   'fork_unavailable' unless hostCapabilities proves real inheritance.
 * @param {Array<object>} [args.candidates] parent state/evidence/memory
 *   candidates. Fields: ref, content|text, required, kind, audience,
 *   sensitivity ('sensitive' → redacted), provenance, observedAt, ttlMs,
 *   memoryRecord (routed through memory/policy eligible()), artifactRef
 *   (resolved via resolveOriginal when supplied).
 * @param {object} [args.hostCapabilities] probeSubagentCapabilities result.
 * @param {object} [args.policyContext] {projectId, projectAliases,
 *   includeUser} for memory eligible().
 * @param {Function} [args.resolveOriginal] async (artifactRef) →
 *   {ok:true,sha256?}|{status:'unavailable',reason} — injected resolver;
 *   availability checks run AFTER sensitivity eligibility so secrets are
 *   never fetched.
 * @param {number} [args.budgetTokens] advisory cap: optional items that do
 *   not fit are excluded 'over_budget'; required items are never dropped —
 *   an exceedance flips manifest.overBudget instead (quality > budget).
 * @param {string} [args.runId] parent run id; defaults taskContract.id.
 * @param {number} [args.now] clock for staleness checks.
 * @returns {Promise<{ok:true, mode:'isolated'|'curated'|'fork_unavailable'|'fork',
 *   manifest:object, contextRefs:string[]}|{ok:false, code:string, errors?:string[]}>}
 */
export async function buildSubagentContext({
  taskContract,
  role,
  mode,
  candidates,
  hostCapabilities,
  policyContext = {},
  resolveOriginal = null,
  budgetTokens = null,
  runId,
  now,
} = {}) {
  if (taskContract === undefined || taskContract === null) {
    return { ok: false, code: 'malformed_input' };
  }
  const contractVerdict = validateTaskContract(taskContract);
  if (!contractVerdict.valid) {
    return { ok: false, code: 'invalid_contract', errors: contractVerdict.errors };
  }
  if (candidates != null && !Array.isArray(candidates)) {
    return { ok: false, code: 'malformed_input' };
  }

  const effectiveRole = isNonEmptyStr(role) ? role : taskContract.role;
  const requestedMode = mode ?? taskContract.contextMode ?? 'curated';
  if (!KNOWN_MODES.includes(requestedMode)) {
    return { ok: false, code: 'malformed_input' };
  }

  // Fork honesty (SPEC §7): a real fork exists only where a host probe proves
  // state inheritance; everything else is the curated fallback labeled
  // 'fork_unavailable' — copying a short summary is never labeled fork.
  const effectiveMode = requestedMode === 'fork'
    ? (forkCellStatus(hostCapabilities) === 'supported' ? 'fork' : 'fork_unavailable')
    : requestedMode;

  const effectiveRunId = isNonEmptyStr(runId) ? runId : taskContract.id;
  const nowMs = typeof now === 'number' ? now : Date.now();
  const budget = Number.isInteger(budgetTokens) && budgetTokens >= 0
    ? budgetTokens
    : null;

  const items = [];
  const pushItem = (entry) => {
    items.push(Object.freeze(entry));
    return entry;
  };
  const exclude = (ref, reason, extra = {}) =>
    pushItem({
      ref,
      included: false,
      reason,
      tokenEstimate: estimateTokens(extra.text ?? ref),
      provenance: extra.provenance ?? 'unknown',
      ...(extra.detail != null ? { detail: extra.detail } : {}),
    });

  // Required contract-derived items first: objective / scope / constraints /
  // expectedOutput / stopConditions / evidenceRequirement / knownFacts are
  // the acceptance boundary and are never droppable by size pressure.
  const contractItem = (ref, text, provenance = 'task-contract') =>
    pushItem({
      ref,
      included: true,
      reason: 'required_contract',
      tokenEstimate: estimateTokens(text),
      provenance,
      fingerprint: fingerprintOf(ref, text),
    });

  contractItem('contract:objective', taskContract.objective);
  for (const [i, p] of (taskContract.scope?.include ?? []).entries()) {
    contractItem(`contract:scope-include:${i}`, `scope include: ${p}`);
  }
  for (const [i, p] of (taskContract.scope?.exclude ?? []).entries()) {
    contractItem(`contract:scope-exclude:${i}`, `scope exclude: ${p}`);
  }
  (taskContract.constraints ?? []).forEach((c, i) => {
    contractItem(`contract:constraint:${i}`, `constraint: ${c}`);
  });
  contractItem('contract:expected-output', taskContract.expectedOutput);
  if (taskContract.evidenceRequirement != null) {
    contractItem('contract:evidence-requirement', taskContract.evidenceRequirement);
  }
  (taskContract.stopConditions ?? []).forEach((s, i) => {
    contractItem(`contract:stop-condition:${i}`, `stop: ${s}`);
  });
  (taskContract.knownFacts ?? []).forEach((f, i) => {
    contractItem(`contract:known-fact:${i}`, f.statement, f.source);
  });

  const memContext = {
    projectId: isNonEmptyStr(policyContext.projectId) ? policyContext.projectId : null,
    projectAliases: Array.isArray(policyContext.projectAliases)
      ? policyContext.projectAliases
      : undefined,
    includeUser: policyContext.includeUser === true,
    now: nowMs,
  };

  const seenFingerprints = new Map(); // fingerprint → first ref (lineage)
  let tokensUsed = items.reduce((n, i) => n + i.tokenEstimate, 0);
  let overBudget = budget != null && tokensUsed > budget;

  for (const [idx, cand] of (candidates ?? []).entries()) {
    const ref = isNonEmptyStr(cand?.ref) ? cand.ref : `candidate:${idx}`;
    const provenance = isNonEmptyStr(cand?.provenance)
      ? cand.provenance
      : isNonEmptyStr(cand?.source) ? cand.source : 'unknown';
    const text = typeof cand?.content === 'string' ? cand.content
      : typeof cand?.text === 'string' ? cand.text : null;
    const tokenEstimate = estimateTokens(text ?? ref);

    if (!isPlainRec(cand) || !isNonEmptyStr(cand.ref)) {
      exclude(ref, 'malformed_candidate', { text, provenance });
      continue;
    }
    // Secrets never reach the child — redact before any original resolution
    // so the resolver never fetches bytes it must not see.
    if (cand.sensitivity === 'sensitive' || cand.artifactRef?.sensitivity === 'sensitive') {
      exclude(ref, 'redacted', { text, provenance });
      continue;
    }
    if (cand.memoryRecord != null) {
      const verdict = eligible(cand.memoryRecord, memContext);
      if (!verdict.ok) {
        exclude(ref, verdict.reason, { text, provenance });
        continue;
      }
    }
    // Cross-run refs are out of scope for this child — deny before resolve.
    if (isNonEmptyStr(cand.artifactRef?.runId) && cand.artifactRef.runId !== effectiveRunId) {
      exclude(ref, 'cross_run', { text, provenance });
      continue;
    }
    // Verify the original when a resolver is wired: a missing or
    // checksum-changed original is marked invalid, never presented as
    // current, and never silently omitted.
    if (typeof resolveOriginal === 'function' && isPlainRec(cand.artifactRef)) {
      let resolved = null;
      try {
        resolved = await resolveOriginal(cand.artifactRef);
      } catch {
        resolved = null;
      }
      if (resolved == null || resolved.status === 'unavailable') {
        const reason = resolved?.reason;
        const marked = reason === 'checksum_mismatch' || reason === 'bytes_mismatch'
          ? 'stale_original'
          : 'original_unavailable';
        exclude(ref, marked, { text, provenance, detail: reason ?? 'unresolved' });
        continue;
      }
    }
    if (typeof cand.observedAt === 'number') {
      const ttl = Number.isFinite(cand.ttlMs) ? cand.ttlMs : STALE_MS;
      if (nowMs - cand.observedAt > ttl) {
        exclude(ref, 'stale', { text, provenance });
        continue;
      }
    }
    if (cand.audience != null) {
      const aud = Array.isArray(cand.audience) ? cand.audience : [cand.audience];
      if (!aud.includes(effectiveRole)) {
        exclude(ref, 'audience_mismatch', { text, provenance });
        continue;
      }
    }
    // Isolated lanes (SPEC §6 reviewer default) receive requirements / diffs /
    // tests / evidence — implementer narrative is out by construction.
    if (effectiveMode === 'isolated' && cand.kind === 'narrative' && cand.required !== true) {
      exclude(ref, 'isolated_excludes_narrative', { text, provenance });
      continue;
    }

    const fingerprint = fingerprintOf(ref, text);

    if (cand.required === true) {
      pushItem({
        ref,
        included: true,
        reason: 'required',
        tokenEstimate,
        provenance,
        fingerprint,
      });
      tokensUsed += tokenEstimate;
      if (budget != null && tokensUsed > budget) overBudget = true;
      seenFingerprints.set(fingerprint, ref);
      continue;
    }

    // Unknown relevance preserves the item (SPEC §7): the default action is
    // include, so ambiguous candidates are carried with provenance intact.
    const prior = seenFingerprints.get(fingerprint);
    if (prior != null) {
      // Exact-duplicate collapse — lineage kept on both sides.
      const kept = items.find((i) => i.ref === prior);
      const merged = {
        ...kept,
        sourceRefs: Object.freeze([...(kept.sourceRefs ?? []), ref]),
      };
      items[items.indexOf(kept)] = Object.freeze(merged);
      exclude(ref, 'duplicate', { text, provenance, detail: `of:${prior}` });
      continue;
    }
    if (budget != null && tokensUsed + tokenEstimate > budget) {
      exclude(ref, 'over_budget', { text, provenance });
      continue;
    }
    const entry = {
      ref,
      included: true,
      reason: 'relevant',
      tokenEstimate,
      provenance,
      fingerprint,
    };
    if (cand.memoryRecord != null
      && cand.memoryRecord.verified !== true
      && cand.memoryRecord.trust_tier !== 'verified') {
      entry.label = 'unverified';
    }
    pushItem(entry);
    seenFingerprints.set(fingerprint, ref);
    tokensUsed += tokenEstimate;
  }

  const contextRefs = Object.freeze(
    items.filter((i) => i.included).map((i) => i.ref),
  );
  const excludedCandidates = Object.freeze(
    items.filter((i) => !i.included).map((i) => i.ref),
  );

  // Source fingerprint: deterministic over what was fed in — requested mode,
  // run binding, and the candidate ref set — so manifests can be compared
  // across identical inputs without trusting a regenerated build.
  const sourceFingerprint = crypto.createHash('sha256').update(JSON.stringify({
    runId: effectiveRunId,
    requestedMode,
    refs: (candidates ?? []).map((c, i) =>
      isNonEmptyStr(c?.ref) ? c.ref : `candidate:${i}`),
  })).digest('hex');

  const manifest = {
    version: MANIFEST_VERSION,
    runId: effectiveRunId,
    mode: effectiveMode,
    policyVersion: CONTEXT_MANIFEST_POLICY_VERSION,
    // No shipped host exposes prompt-assembly control — the manifest is an
    // advisory selection, never a claim about the child's actual prompt.
    enforcement: 'advisory',
    items: Object.freeze(items),
    excludedCandidates,
    tokensUsed,
    overBudget,
    sourceFingerprint,
  };
  if (effectiveMode !== requestedMode) manifest.requestedMode = requestedMode;

  return {
    ok: true,
    mode: effectiveMode,
    manifest: Object.freeze(manifest),
    contextRefs,
  };
}

// --- TASK-B3 (PLAN-ENDUR-B §B3): context pack → delegation candidates -------
// Pure mapping from a buildContextPack result (TASK-B2, plain data) into
// candidates for buildSubagentContext. No fs/config/network/LLM access here —
// the pack is supplied by the caller; this module stays I/O-free.
//
// Freshness honesty (documented choice, TASK-B3 Discussion): the pack carries
// no generation timestamp (B2 is clock-free), so "not fresh" is expressed via
// the EXISTING observedAt/ttlMs staleness path of buildSubagentContext —
// no new exclusion machinery, no change to its output shape:
// - fresh pack (stale:false, fallback:null): observedAt = mapping `now`,
//   ttlMs = STALE_MS → included while within the default evidence window.
// - degraded pack (stale:true OR fallback set): observedAt = 0, ttlMs = 0 →
//   excluded 'stale' by any real downstream clock (nowMs > 0). Candidates are
//   still mapped (visible as excluded manifest items), never fresh-labeled.
// Sensitive paths use the shared pure predicate src/index/sensitivePath.js
// (same one contextPack.js uses — no mirrored copy) and map with
// sensitivity:'sensitive' so the existing redaction path excludes them.

// Deterministic content text over path/reason/outline only. Outline order is
// authoritative from the pack (B2 emits line-sorted outlines).
function packEntryText(entry) {
  const lines = [
    `path: ${entry.path}`,
    `reason: ${isNonEmptyStr(entry.reason) ? entry.reason : 'unknown'}`,
  ];
  for (const symbol of Array.isArray(entry.outline) ? entry.outline : []) {
    if (symbol == null || typeof symbol !== 'object' || !isNonEmptyStr(symbol.name)) {
      continue;
    }
    const type = isNonEmptyStr(symbol.type) ? symbol.type : 'symbol';
    const signature = isNonEmptyStr(symbol.signature) ? ` ${symbol.signature}` : '';
    lines.push(`symbol: ${symbol.name} (${type})${signature}`);
  }
  return lines.join('\n');
}

/**
 * Map a buildContextPack result to buildSubagentContext candidates (pure).
 *
 * @param {object|null} pack buildContextPack result; malformed input maps to [].
 * @param {object} [options]
 * @param {number} [options.now] Mapping clock; anchors fresh candidates'
 *   observedAt (default Date.now(), matching module convention).
 * @returns {Array<object>} One candidate per pack file: ref `pack:<path>`,
 *   kind 'evidence', provenance 'context-pack', required:false, deterministic
 *   content; degraded packs (stale/fallback) carry observedAt:0/ttlMs:0 so the
 *   existing staleness path excludes them; sensitive paths carry
 *   sensitivity:'sensitive' for the existing redaction path.
 */
export function contextPackToCandidates(pack, { now } = {}) {
  const nowMs = typeof now === 'number' && Number.isFinite(now) ? now : Date.now();
  const files = pack != null && typeof pack === 'object' && Array.isArray(pack.files)
    ? pack.files
    : [];
  const degraded = pack?.stale === true || pack?.fallback != null;
  const observedAt = degraded ? 0 : nowMs;
  const ttlMs = degraded ? 0 : STALE_MS;

  const candidates = [];
  for (const entry of files) {
    if (entry == null || typeof entry !== 'object' || !isNonEmptyStr(entry.path)) {
      continue;
    }
    candidates.push({
      ref: `pack:${entry.path}`,
      content: packEntryText(entry),
      required: false,
      kind: 'evidence',
      provenance: 'context-pack',
      observedAt,
      ttlMs,
      ...(isSensitivePath(entry.path) ? { sensitivity: 'sensitive' } : {}),
    });
  }
  return candidates;
}
