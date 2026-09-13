/**
 * Offline solution-discipline metric protocol (roadmap PT-01 / §7.4).
 *
 * Pure, dependency-free Node stdlib only. No I/O, no network, no model calls,
 * no CLI. Deterministic output: no timestamps, no random IDs.
 *
 * Contracts (binding — consumers import exactly these):
 *   validateRecord(raw) -> { ok: true, record } | { ok: false, reasons: string[] }
 *   normalizeUsage(usage) -> { buckets, provenance } | { unavailable: true, reason }
 *   aggregateRecords(records) -> {
 *     denominator, accepted, byOutcome, usage, complete, notes
 *   }
 */

/** Terminal outcome enum (roadmap §7.4). */
export const OUTCOMES = Object.freeze([
  'success',
  'correctness-fail',
  'safety-fail',
  'incomplete',
  'timeout',
  'infrastructure-error',
  'cancelled',
]);

const OUTCOME_SET = new Set(OUTCOMES);

const USAGE_KINDS = Object.freeze(['delta', 'cumulative']);

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Read a recognized numeric usage field.
 *
 * Absent fields are a legitimate 0 (e.g. Anthropic omits cache buckets when
 * unused). A field that is PRESENT but not a finite number is unusable data —
 * it must never be silently coerced to 0, so it is reported via `ok:false`.
 */
function pickNumber(source, names) {
  for (const name of names) {
    if (!Object.prototype.hasOwnProperty.call(source, name)) continue;
    const value = source[name];
    if (value === undefined) continue; // explicitly undefined counts as absent
    if (typeof value === 'number' && Number.isFinite(value)) return { ok: true, value };
    return { ok: false, name };
  }
  return { ok: true, value: 0 };
}

function pickNestedNumber(source, containerName, fieldName) {
  const container = source[containerName];
  if (container === undefined || container === null) return { ok: true, value: 0 };
  if (!isPlainObject(container)) return { ok: false, name: containerName };
  return pickNumber(container, [fieldName]);
}

function unusable(name) {
  return { unavailable: true, reason: `usage field ${name} is not a finite number` };
}

function emptyBuckets() {
  return {
    uncachedInput: 0,
    cacheRead: 0,
    cacheWrite: 0,
    output: 0,
    reasoning: 0,
    total: 0,
  };
}

function finalizeBuckets(b) {
  // reasoning can be a subset of output; never add it into total twice.
  return {
    uncachedInput: b.uncachedInput,
    cacheRead: b.cacheRead,
    cacheWrite: b.cacheWrite,
    output: b.output,
    reasoning: b.reasoning,
    total: b.uncachedInput + b.cacheRead + b.cacheWrite + b.output,
  };
}

function detectSchema(usage) {
  if (isPlainObject(usage.buckets)) return 'normalized';
  if (usage.unavailable === true) return 'unavailable';
  const hasAnthropic =
    'input_tokens' in usage ||
    'output_tokens' in usage ||
    'cache_read_input_tokens' in usage ||
    'cache_creation_input_tokens' in usage;
  if (hasAnthropic) return 'anthropic';
  const hasOpenAi =
    'prompt_tokens' in usage ||
    'completion_tokens' in usage ||
    'prompt_tokens_details' in usage ||
    'completion_tokens_details' in usage;
  if (hasOpenAi) return 'openai';
  return null;
}

/**
 * Normalize reported usage into additive buckets with provenance.
 *
 * Missing usage is `{ unavailable: true, reason }` — NEVER zero.
 *
 * @param {unknown} usage
 * @returns {{ buckets: object, provenance: string } | { unavailable: true, reason: string }}
 */
export function normalizeUsage(usage) {
  if (usage === undefined || usage === null) {
    return { unavailable: true, reason: 'usage not reported (missing)' };
  }
  if (!isPlainObject(usage)) {
    return { unavailable: true, reason: 'usage not reported (not an object)' };
  }

  const schema = detectSchema(usage);
  if (schema === 'unavailable') {
    return { unavailable: true, reason: String(usage.reason || 'usage not reported (missing)') };
  }
  if (schema === 'normalized') {
    const b = emptyBuckets();
    const src = usage.buckets;
    for (const key of Object.keys(b)) {
      const picked = pickNumber(src, [key]);
      if (!picked.ok) return unusable(picked.name);
      b[key] = picked.value;
    }
    return { buckets: finalizeBuckets(b), provenance: String(usage.provenance || 'normalized') };
  }
  if (schema === null) {
    return { unavailable: true, reason: 'usage not reported (no recognized fields)' };
  }

  const b = emptyBuckets();

  if (schema === 'anthropic') {
    // Anthropic reports cache-read / cache-write as separate additive buckets.
    const fields = [
      ['uncachedInput', 'input_tokens'],
      ['cacheRead', 'cache_read_input_tokens'],
      ['cacheWrite', 'cache_creation_input_tokens'],
      ['output', 'output_tokens'],
      ['reasoning', ['reasoning_tokens', 'reasoning_output_tokens']],
    ];
    for (const [bucket, names] of fields) {
      const picked = pickNumber(usage, Array.isArray(names) ? names : [names]);
      if (!picked.ok) return unusable(picked.name);
      b[bucket] = picked.value;
    }
    return {
      buckets: finalizeBuckets(b),
      provenance: 'anthropic:separate-cache-buckets',
    };
  }

  // OpenAI: prompt_tokens is inclusive of cached_tokens (subset), and
  // completion_tokens is inclusive of reasoning_tokens (subset).
  const prompt = pickNumber(usage, ['prompt_tokens']);
  if (!prompt.ok) return unusable(prompt.name);
  const cached = pickNestedNumber(usage, 'prompt_tokens_details', 'cached_tokens');
  if (!cached.ok) return unusable(cached.name);
  const output = pickNumber(usage, ['completion_tokens']);
  if (!output.ok) return unusable(output.name);
  const reasoning = pickNestedNumber(usage, 'completion_tokens_details', 'reasoning_tokens');
  if (!reasoning.ok) return unusable(reasoning.name);

  b.uncachedInput = Math.max(0, prompt.value - cached.value);
  b.cacheRead = cached.value;
  b.cacheWrite = 0;
  b.output = output.value;
  b.reasoning = reasoning.value;
  return {
    buckets: finalizeBuckets(b),
    provenance: 'openai:cached-subset-of-prompt',
  };
}

function validateShape(raw) {
  const reasons = [];
  let input = raw;

  if (typeof raw === 'string') {
    try {
      input = JSON.parse(raw);
    } catch (err) {
      return { reasons: [`malformed JSON: ${err && err.message ? err.message : 'parse error'}`] };
    }
  }
  if (!isPlainObject(input)) {
    return { reasons: ['record must be an object or a JSON object string'] };
  }

  const id = input.id ?? input.runId;
  if (typeof id !== 'string' || id.trim() === '') reasons.push('missing/invalid id');
  if (typeof input.taskId !== 'string' || input.taskId.trim() === '') {
    reasons.push('missing/invalid taskId');
  }
  if (typeof input.arm !== 'string' || input.arm.trim() === '') {
    reasons.push('missing/invalid arm');
  }
  if (typeof input.outcome !== 'string' || !OUTCOME_SET.has(input.outcome)) {
    reasons.push(`invalid outcome: ${JSON.stringify(input.outcome)} not in enum`);
  }
  if (!Number.isInteger(input.attempt) || input.attempt < 0) {
    reasons.push('missing/invalid attempt (expected non-negative integer)');
  }

  if (input.usageKind !== undefined && !USAGE_KINDS.includes(input.usageKind)) {
    reasons.push(`invalid usageKind: ${JSON.stringify(input.usageKind)}`);
  }
  const rawExit = input.exitCode;
  if (rawExit !== undefined && rawExit !== null && !Number.isInteger(rawExit)) {
    reasons.push('invalid exitCode (expected integer or null)');
  }
  if (
    input.checksFailed !== undefined &&
    (!Number.isInteger(input.checksFailed) || input.checksFailed < 0)
  ) {
    reasons.push('invalid checksFailed (expected non-negative integer)');
  }

  return { input, id, reasons };
}

/**
 * Validate and normalize a run record.
 *
 * - Accepts an object or a JSON object string (malformed JSON is rejected).
 * - A claimed `success` with failed checks is normalized to `correctness-fail`:
 *   CLI exit 0 does not prove correctness. Exit code is preserved separately.
 *
 * @param {unknown} raw
 * @returns {{ ok: true, record: object } | { ok: false, reasons: string[] }}
 */
export function validateRecord(raw) {
  const shape = validateShape(raw);
  if (shape.reasons.length > 0) {
    return { ok: false, reasons: shape.reasons };
  }

  const input = shape.input;
  const checksFailed = Number.isInteger(input.checksFailed) ? input.checksFailed : 0;
  const exitCode = input.exitCode === undefined ? null : input.exitCode;

  let outcome = input.outcome;
  const derived = [];
  if (outcome === 'success' && checksFailed > 0) {
    outcome = 'correctness-fail';
    derived.push('claimed success but checksFailed > 0 -> correctness-fail');
  }

  const record = {
    id: shape.id,
    runId: typeof input.runId === 'string' ? input.runId : shape.id,
    taskId: input.taskId,
    arm: input.arm,
    outcome,
    claimedOutcome: input.outcome,
    attempt: input.attempt,
    exitCode,
    checksFailed,
    usageKind: input.usageKind,
  };
  if (input.usageKind === undefined) delete record.usageKind;
  if (derived.length > 0) record.derived = derived;

  // normalizeUsage(undefined) already maps a missing usage field to unavailable.
  record.usage = normalizeUsage(input.usage);

  return { ok: true, record };
}

function addBuckets(target, b) {
  target.uncachedInput += b.uncachedInput;
  target.cacheRead += b.cacheRead;
  target.cacheWrite += b.cacheWrite;
  target.output += b.output;
  target.reasoning += b.reasoning;
}

function usageKey(record) {
  return record.runId || record.id;
}

/**
 * Aggregate validated run records.
 *
 * - Denominator counts every unique run, including failed/cancelled runs.
 * - `accepted` counts unique runs whose terminal outcome is `success`.
 * - Per-run per-turn deltas and a final cumulative summary are counted once:
 *   cumulative wins when present, otherwise deltas are summed.
 *
 *   CONSUMER CONTRACT: a final cumulative summary MUST be tagged
 *   `usageKind: 'cumulative'`. An untagged final summary is treated as a
 *   per-turn delta and summed alongside the deltas, which re-introduces
 *   double-counting. The TASK-008 driver is responsible for that tagging.
 * - Missing or unusable usage anywhere makes the aggregate `complete: false`;
 *   no run's missing usage is ever estimated as 0.
 *
 * @param {Array<unknown>} records
 * @returns {{ denominator: number, accepted: number, byOutcome: object, usage: object, complete: boolean, notes: string[] }}
 */
export function aggregateRecords(records) {
  const list = Array.isArray(records) ? records : [];
  const notes = [];
  const runs = new Map();

  for (const raw of list) {
    const result = validateRecord(raw);
    if (!result.ok) {
      notes.push(`invalid record excluded: ${result.reasons.join('; ')}`);
      continue;
    }
    const record = result.record;
    const key = usageKey(record);
    if (!runs.has(key)) runs.set(key, { record, usages: [], unavailableReasons: [] });
    const run = runs.get(key);
    run.record = record; // last record wins for terminal identity
    if (record.usage && record.usage.buckets) {
      run.usages.push({ kind: record.usageKind, buckets: record.usage.buckets, provenance: record.usage.provenance });
    } else if (record.usage && record.usage.unavailable) {
      run.unavailableReasons.push(record.usage.reason);
    }
  }

  const denominator = runs.size;
  const byOutcome = {};
  const aggregate = emptyBuckets();
  const provenances = [];
  const unavailableReasons = new Set();
  let accepted = 0;
  let runsWithUsage = 0;

  for (const run of runs.values()) {
    const outcome = run.record.outcome;
    byOutcome[outcome] = (byOutcome[outcome] || 0) + 1;
    if (outcome === 'success') accepted += 1;
    for (const reason of run.unavailableReasons) unavailableReasons.add(reason);

    const runUsage = resolveRunUsage(run.usages);
    if (runUsage) {
      runsWithUsage += 1;
      addBuckets(aggregate, runUsage.buckets);
      if (runUsage.provenance && !provenances.includes(runUsage.provenance)) {
        provenances.push(runUsage.provenance);
      }
    }
  }

  const unusableReasons = [...unavailableReasons].filter((r) => /not a finite number/.test(r));

  let usage;
  let complete = true;
  if (denominator === 0) {
    usage = { unavailable: true, reason: 'no records; usage incomplete' };
    complete = false;
    notes.push('no records: usage incomplete');
  } else if (runsWithUsage === 0) {
    const detail = [...unavailableReasons].join('; ');
    usage = {
      unavailable: true,
      reason: detail || 'usage missing for all runs; totals incomplete',
    };
    complete = false;
    notes.push(`usage unavailable: ${detail || 'missing for all runs'}; totals incomplete`);
  } else {
    usage = {
      ...finalizeBuckets(aggregate),
      provenance: provenances.length > 0 ? provenances.join('+') : 'unknown',
    };
    if (runsWithUsage < denominator) {
      complete = false;
      const detail = unusableReasons.length > 0 ? ` (unusable usage: ${unusableReasons.join('; ')})` : '';
      notes.push(
        `usage incomplete: ${denominator - runsWithUsage} of ${denominator} runs missing usage${detail}`,
      );
    }
  }

  return {
    denominator,
    accepted,
    byOutcome,
    usage,
    complete,
    notes,
  };
}

function resolveRunUsage(usages) {
  if (usages.length === 0) return null;

  const cumulative = usages.filter((u) => u.kind === 'cumulative');
  if (cumulative.length > 0) {
    // Final cumulative summary is authoritative; never add deltas on top.
    const chosen = cumulative[cumulative.length - 1];
    return { buckets: chosen.buckets, provenance: chosen.provenance };
  }

  const total = emptyBuckets();
  for (const u of usages) addBuckets(total, u.buckets);
  const provenances = [...new Set(usages.map((u) => u.provenance).filter(Boolean))];
  return {
    buckets: finalizeBuckets(total),
    provenance: provenances.length > 0 ? provenances.join('+') : undefined,
  };
}
