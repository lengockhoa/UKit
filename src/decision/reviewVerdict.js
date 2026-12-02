/**
 * reviewVerdict.js (S2 / UNIC_DECISION_MIGRATION)
 *
 * Review-verdict producer for the `review` decision family. Reviewers (the
 * general-LLM code-reviewer agents) still generate findings; when
 * `decisionPlane.families.review.stage` is promoted past 'off', the FINAL
 * verdict and per-finding bucket pass runs through unic-decision instead.
 * Deterministic severity aggregation stays authoritative on 'off' and on
 * every failure path — never another LLM for the verdict.
 *
 * Registered keys (src/decision/registry.js):
 *   review.verdict.v1        — solo reviewer verdict (choice)
 *   review.finding-bucket.v1 — per-finding triage bucket (choice; asked once
 *                              per finding, wire name carries `#<id>`)
 *   review.panel-verdict.v1  — aggregated panel verdict (choice)
 *
 * Transport discipline (C13/statePacket conventions): only whitelisted,
 * truncated finding fields cross the wire — {id, severity, location, claim}.
 * No diff hunks, no prose, no secrets. Everything below is pure — no I/O —
 * and never throws (client.js precedent).
 */

export const VERDICT_CANDIDATES = Object.freeze([
  'APPROVED',
  'APPROVED-WITH-MINOR',
  'CHANGES-REQUESTED',
  'CRITICAL',
]);

export const BUCKET_CANDIDATES = Object.freeze([
  'Act on',
  'Consider',
  'Noted',
  'Dismissed',
]);

export const REVIEW_VERDICT_KEYS = Object.freeze({
  solo: 'review.verdict.v1',
  bucket: 'review.finding-bucket.v1',
  panel: 'review.panel-verdict.v1',
});

// Bounds keep the batch inside the state budget and the tool list small.
// MAX_FINDINGS mirrors statePacket.js MAX_ARRAY_ITEMS (24); a question plus a
// verdict slot means at most MAX_FINDINGS bucket questions per batch.
export const MAX_FINDINGS = 24;
export const MAX_CLAIM_LENGTH = 160;
const MAX_LOCATION_LENGTH = 160;
const MAX_ID_LENGTH = 64;
const MAX_SEVERITY_LENGTH = 24;

const KNOWN_SEVERITIES = new Set(['critical', 'important', 'minor']);

const BUCKET_INSTRUCTION =
  'Triage this review finding by what it claims, not by its severity tag. '
  + '"Act on" = a real defect, security or correctness risk that must be fixed; '
  + '"Consider" = an optional improvement or refactor suggestion; '
  + '"Noted" = cosmetic or wording only (typo, formatting, style), no behaviour impact; '
  + '"Dismissed" = the claim is wrong or already handled.';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function collapseWhitespace(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

function truncate(text, max) {
  if (text.length <= max) return text;
  let end = max - 1;
  // Do not split a surrogate pair at the cut.
  if (/[\ud800-\udbff]/.test(text[end - 1] ?? '') && /[\udc00-\udfff]/.test(text[end] ?? '')) end -= 1;
  return `${text.slice(0, end)}…`;
}

function normalizeSeverity(raw) {
  const severity = typeof raw === 'string'
    ? raw.trim().toLowerCase().slice(0, MAX_SEVERITY_LENGTH)
    : '';
  return KNOWN_SEVERITIES.has(severity) ? severity : 'unknown';
}

// Whitelist one finding down to the exact fields the verdict pass is allowed
// to see. Location collapses file:line into a single label; every other
// field on the input object is dropped silently.
function sanitizeFinding(raw, index, usedIds) {
  const source = isPlainObject(raw) ? raw : {};
  let id = typeof source.id === 'string' && source.id.trim().length > 0
    ? source.id.trim().replace(/[^A-Za-z0-9._-]/g, '_').slice(0, MAX_ID_LENGTH)
    : `F${index + 1}`;
  if (id.length === 0 || usedIds.has(id)) {
    // Collision fallback must itself be unique — two findings both claiming
    // 'F2' must not collapse into one wire name / one bucket row.
    let suffix = '';
    while (usedIds.has(`F${index + 1}${suffix}`)) suffix = `${suffix}x`;
    id = `F${index + 1}${suffix}`;
  }
  usedIds.add(id);

  let file = typeof source.file === 'string' ? collapseWhitespace(source.file) : '';
  const line = Number.isInteger(source.line) && source.line > 0 ? source.line : null;
  if (file.length > 0) file = truncate(file, MAX_LOCATION_LENGTH - 8);
  const location = file.length > 0
    ? (line !== null ? `${file}:${line}` : file)
    : (line !== null ? `line ${line}` : '-');

  const claimSource = [source.claim, source.title, source.summary, source.message]
    .find((v) => typeof v === 'string' && v.trim().length > 0);

  return {
    id,
    severity: normalizeSeverity(source.severity),
    location,
    claim: truncate(collapseWhitespace(claimSource ?? ''), MAX_CLAIM_LENGTH),
  };
}

// Stable short fingerprint for the batch id — same findings → same batchId
// across runs, so receipts and logs reconcile.
function stableBatchId(findings) {
  let h = 0x811c9dc5;
  const text = JSON.stringify(findings.map((f) => [f.id, f.severity, f.location, f.claim]));
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `rv-${(h >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Build the C13 question batch for the review verdict pass.
 *
 * @param {object} [input]
 * @param {Array}  [input.findings]  extracted review findings (whitelisted
 *        fields only: id/severity/file/line/claim|title|summary|message).
 * @param {string} [input.mode]      'solo' → review.verdict.v1 question;
 *        'panel' → review.panel-verdict.v1 instead.
 * @returns {{questions: object[], statePacket: object, batch: object,
 *            findings: object[], verdictDecisionKey: string}}
 *          Never throws — garbage input sanitizes to an empty finding list.
 */
export function buildReviewVerdictBatch({ findings = [], mode = 'solo', maxQuestions = Infinity } = {}) {
  const usedIds = new Set();
  // Sanitize the FULL finding set — MAX_FINDINGS is a display/transport bound
  // for the batch, not a verdict bound. The deterministic verdict and the
  // truncation clamp both run on `fullFindings` (W3-RV1).
  const sanitized = (Array.isArray(findings) ? findings : [])
    .map((raw, index) => sanitizeFinding(raw, index, usedIds));
  const batchFindings = sanitized.slice(0, MAX_FINDINGS);
  const truncated = sanitized.length > batchFindings.length;

  // Request-cap handling (no extra call): when verdict + one bucket question per
  // finding would exceed `maxQuestions`, ask only findings whose bucket the model
  // can actually change. `Act on` is a deterministic floor the model cannot
  // lower, so critical/important/unknown findings carry no semantic value in the
  // batch; the rest keep their deterministic bucket and are reported as skipped.
  const slots = Number.isInteger(maxQuestions) && maxQuestions > 0
    ? maxQuestions - 1 : Infinity;
  const askedFindings = batchFindings.length <= slots
    ? batchFindings
    : batchFindings.filter((f) => deriveDeterministicBucket(f) !== 'Act on').slice(0, slots);
  const askedIds = new Set(askedFindings.map((f) => f.id));
  const skippedFindingIds = batchFindings.filter((f) => !askedIds.has(f.id)).map((f) => f.id);

  const verdictDecisionKey = mode === 'panel'
    ? REVIEW_VERDICT_KEYS.panel
    : REVIEW_VERDICT_KEYS.solo;

  const counts = { critical: 0, important: 0, minor: 0, unknown: 0 };
  for (const f of batchFindings) counts[f.severity] += 1;

  const verdictQuestion = {
    decisionKey: verdictDecisionKey,
    schemaVersion: 1,
    family: 'review',
    owner: 'handoffReview',
    kind: 'choice',
    instruction:
      'Pick the bounded review verdict for this finding set. '
      + 'APPROVED = clean; APPROVED-WITH-MINOR = ship with nits logged; '
      + 'CHANGES-REQUESTED = must fix before merge; CRITICAL = unsafe to ship.',
    candidates: [...VERDICT_CANDIDATES],
    hardConstraintRefs: ['verdict-vocabulary'],
  };

  // One bucket question per finding. The shared registered key cannot repeat
  // in one batch (name-based reconciliation), so each wire name carries
  // `#<findingId>`; parseVerdictAnswer splits it back off.
  const bucketQuestions = askedFindings.map((f) => ({
    decisionKey: `${REVIEW_VERDICT_KEYS.bucket}#${f.id}`,
    schemaVersion: 1,
    family: 'review',
    owner: 'handoffReview',
    kind: 'choice',
    instruction: `${BUCKET_INSTRUCTION} Finding ${f.id} [${f.severity}] ${f.location}: ${f.claim || '(no claim text)'}`,
    candidates: [...BUCKET_CANDIDATES],
    hardConstraintRefs: ['bucket-vocabulary'],
  }));

  const questions = [verdictQuestion, ...bucketQuestions];

  // Producer-owned packet — only sanitized whitelisted fields. `findingCount`
  // is the only aggregate the model needs; severities ride the findings array.
  const statePacket = {
    kind: 'review-verdict',
    mode: mode === 'panel' ? 'panel' : 'solo',
    findingCount: batchFindings.length,
    severityCounts: counts,
    findings: batchFindings,
  };

  const batch = {
    batchVersion: 1,
    batchId: stableBatchId(batchFindings),
    boundary: 'review-verdict',
    questions,
    statePacket,
  };

  return {
    questions,
    statePacket,
    batch,
    findings: batchFindings,
    fullFindings: sanitized,
    truncated,
    skippedFindingIds,
    verdictDecisionKey,
  };
}

/**
 * Deterministic verdict from finding severities — the authoritative path at
 * stage 'off' and the fallback on every failure (unic-decision unavailable,
 * malformed/invalid answers). Rule (documented in review-verdict.mjs):
 *   any critical  → CHANGES-REQUESTED
 *   ≥1 important or ≥1 unclassified → APPROVED-WITH-MINOR
 *   else          → APPROVED
 */
export function deriveDeterministicVerdict(findings) {
  const list = Array.isArray(findings) ? findings : [];
  let importantish = false;
  for (const raw of list) {
    const severity = isPlainObject(raw) ? normalizeSeverity(raw.severity) : 'unknown';
    if (severity === 'critical') return 'CHANGES-REQUESTED';
    if (severity === 'important' || severity === 'unknown') importantish = true;
  }
  return importantish ? 'APPROVED-WITH-MINOR' : 'APPROVED';
}

/**
 * Deterministic per-finding bucket — the fallback the lead reviewer's
 * bucketing judgment replaces only when the family stage is enabled.
 *   critical | important | unclassified → 'Act on'
 *   minor                              → 'Noted'
 * Conservative: an unknown severity feeds the auto-fix loop rather than
 * being silently dismissed.
 */
export function deriveDeterministicBucket(finding) {
  const severity = normalizeSeverity(isPlainObject(finding) ? finding.severity : null);
  return severity === 'minor' ? 'Noted' : 'Act on';
}

// Wire name → {decisionKey, findingId}: 'review.finding-bucket.v1#F3' splits
// into the registered key plus the finding the bucket answer belongs to.
function splitWireName(name) {
  const text = String(name ?? '');
  const hash = text.lastIndexOf('#');
  if (hash > 0 && text.slice(0, hash) === REVIEW_VERDICT_KEYS.bucket) {
    return { decisionKey: REVIEW_VERDICT_KEYS.bucket, findingId: text.slice(hash + 1) };
  }
  return { decisionKey: text, findingId: null };
}

/**
 * Fold a DecisionBatchResult (from client.requestBatch or an offline
 * parseBatchResponse) into the review-verdict shape. Never throws; every
 * invalid/missing answer degrades to `null`/deterministic-bucket so callers
 * can substitute deriveDeterministicVerdict as the authoritative fallback.
 *
 * @param {object} [result] DecisionBatchResult — {status, answers}.
 * @param {object} [opts]
 * @param {Array}  [opts.findings] sanitized or raw findings — supplies the
 *        bucket fold order and per-finding fallback values.
 * @returns {{status: string, verdict: string|null, verdictStatus: string,
 *            buckets: Array<{findingId, bucket, bucketStatus}>}}
 */
export function parseVerdictAnswer(result, { findings = [] } = {}) {
  const status = typeof result?.status === 'string' ? result.status : 'invalid';
  const answers = Array.isArray(result?.answers) ? result.answers : [];
  const list = Array.isArray(findings) ? findings : [];
  let verdict = null;
  let verdictStatus = 'missing';
  // findingId → {bucket, bucketStatus}; 'default' marks the deterministic
  // fallback standing in because the batch never produced an answer for it.
  const bucketByFinding = new Map();
  for (const raw of list) {
    if (!isPlainObject(raw)) continue;
    const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : null;
    if (id === null) continue;
    bucketByFinding.set(id, {
      bucket: deriveDeterministicBucket(raw),
      bucketStatus: 'default',
    });
  }

  for (const answer of answers) {
    if (!isPlainObject(answer)) continue;
    const { decisionKey, findingId } = splitWireName(answer.decisionKey);
    const valid = answer.validationStatus === 'valid'
      && typeof answer.value === 'string';
    if (decisionKey === REVIEW_VERDICT_KEYS.solo
        || decisionKey === REVIEW_VERDICT_KEYS.panel) {
      if (valid && VERDICT_CANDIDATES.includes(answer.value)) {
        verdict = answer.value;
        verdictStatus = 'valid';
      } else {
        // The pair stays consistent: an invalid answer for the verdict key
        // clears any earlier valid verdict — never leave a stale APPROVED
        // standing behind verdictStatus 'invalid' (W3-RV2).
        verdict = null;
        verdictStatus = 'invalid';
      }
      continue;
    }
    if (decisionKey === REVIEW_VERDICT_KEYS.bucket && findingId !== null && bucketByFinding.has(findingId)) {
      bucketByFinding.set(
        findingId,
        valid && BUCKET_CANDIDATES.includes(answer.value)
          ? { bucket: answer.value, bucketStatus: 'valid' }
          : { bucket: deriveDeterministicBucket({ severity: 'unknown' }), bucketStatus: 'invalid' },
      );
    }
  }

  const buckets = [...bucketByFinding.entries()].map(([findingId, entry]) => ({
    findingId,
    bucket: entry.bucket,
    bucketStatus: entry.bucketStatus,
  }));

  return { status, verdict, verdictStatus, buckets };
}

/**
 * Pure receipt fields for the decision-plane audit row (decisions.tsv). Carries
 * only enums/keys/checkpoint — never finding or prompt text. `agreement`
 * compares the model verdict with the deterministic floor over the full finding
 * set ('unknown' when the model gave no usable verdict).
 */
export function buildReviewVerdictReceipt({ emitted, batchResult = null, built } = {}) {
  const stage = emitted?.stage;
  const kind = stage === 'shadow'
    ? 'shadow'
    : (emitted?.verdictSource === 'model' ? 'applied' : 'fallback');
  let agreement = 'unknown';
  try {
    const modelVerdict = parseVerdictAnswer(batchResult, { findings: built.findings }).verdict;
    if (modelVerdict) {
      agreement = modelVerdict === deriveDeterministicVerdict(built.fullFindings ?? built.findings)
        ? 'agree' : 'disagree';
    }
  } catch {
    agreement = 'unknown';
  }
  const status = Number.isFinite(batchResult?.httpStatus) ? `:${batchResult.httpStatus}` : '';
  const code = emitted?.fallbackCode ?? null;
  return {
    kind,
    boundary: 'review-verdict',
    stage,
    outcomeClass: emitted?.outcomeClass,
    checkpoint: batchResult?.checkpoint ?? 'no-checkpoint',
    latencyClass: batchResult?.latencyClass ?? 'unknown',
    decisionKeys: (built?.questions ?? []).map((q) => q.decisionKey),
    agreement,
    fallbackCode: code ? `${code}${status}` : null,
  };
}
