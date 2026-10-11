/**
 * protocol.js (TASK-002 / M07)
 *
 * Pure, offline-testable encoders/decoders for the UNIC Decision Agent
 * (docs/pstack/UNIC_DECISION_SPEC.md §8/§9, CONTRACTS.md C13/C14).
 *
 * A question is encoded as an OpenAI `tools[]` item — a function *schema*, never
 * a callable. `parseBatchResponse` reads `choices[0].message.tool_calls` as data
 * exactly once; it NEVER dispatches a call, never feeds a tool result back, and
 * never continues an agent tool loop. Invalid/missing/duplicate/out-of-enum/
 * non-finite answers invalidate only their own question.
 */

const VALID_KINDS = new Set(['choice', 'noul', 'score']);

/**
 * Encode one decision question as an OpenAI function-tool schema item.
 *
 * kind mapping (UNIC_DECISION_SPEC §8):
 *   choice → string enum over `candidates`
 *   noul   → boolean (interpreted as P(true))
 *   score  → integer with an ordered legend derived from `candidates`
 *
 * Exactly one decision-bearing property (`value`) per question.
 *
 * @param {{decisionKey: string, kind: 'choice'|'noul'|'score',
 *          instruction: string, candidates?: string[]}} question
 * @returns {{type:'function', function: object}}
 */
export function encodeQuestion(question) {
  if (!question || typeof question !== 'object') {
    throw new TypeError('question must be an object.');
  }
  const { decisionKey, kind, instruction, candidates } = question;
  if (typeof decisionKey !== 'string' || decisionKey.length === 0) {
    throw new TypeError('question.decisionKey must be a non-empty string.');
  }
  if (!VALID_KINDS.has(kind)) {
    throw new TypeError(`question.kind must be one of ${[...VALID_KINDS].join('|')}.`);
  }

  let value;
  if (kind === 'choice') {
    if (!Array.isArray(candidates) || candidates.length === 0) {
      throw new TypeError('choice question requires a non-empty candidates array.');
    }
    value = { type: 'string', enum: [...candidates] };
  } else if (kind === 'noul') {
    value = {
      type: 'boolean',
      description: 'true iff the proposition holds; interpreted as P(true).',
    };
  } else {
    if (!Array.isArray(candidates) || candidates.length === 0
        || candidates.some(label => typeof label !== 'string' || !label.trim())
        || new Set(candidates).size !== candidates.length) {
      throw new TypeError('score requires unique non-empty ordinal labels.');
    }
    value = { type: 'string', enum: [...candidates] };
  }

  return {
    type: 'function',
    function: {
      name: decisionKey,
      description: String(instruction ?? '') + (kind === 'score'
        ? `\nOrdered ordinal rubric: ${candidates.map((label, i) => `${i + 1}=${JSON.stringify(label)}`).join(', ')}. Choose exactly one label; do not return an expected numeric score.` : ''),
      parameters: {
        type: 'object',
        properties: { value },
        required: ['value'],
      },
    },
  };
}

// Deterministic serialization shared with statePacket.js: sorted keys so the
// same logical packet always produces the same bytes (fingerprint-stable).
function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
    .join(',')}}`;
}

/**
 * Build the OpenAI-compatible `/v1/chat/completions` request body for a batch.
 * `temperature`, `stream`, and `tool_choice` are intentionally omitted — the
 * endpoint ignores them (UNIC_DECISION_SPEC §8).
 *
 * @param {{model: string, statePacket: object|string, questions: object[]}} args
 * @returns {{model: string, messages: object[], tools: object[]}}
 */
export function encodeBatch({ model, statePacket, questions }) {
  if (!Array.isArray(questions) || questions.length === 0) {
    throw new TypeError('encodeBatch requires a non-empty questions array.');
  }
  const content =
    typeof statePacket === 'string' ? statePacket : stableStringify(statePacket);
  return {
    model,
    messages: [{ role: 'user', content }],
    tools: questions.map(encodeQuestion),
  };
}

/**
 * Deterministic language classifier (UNIC_DECISION_SPEC §3). The English
 * checkpoint may only receive state this function proves all-English:
 * any non-ASCII letter (Vietnamese diacritics, CJK, Cyrillic, …) or any
 * non-Latin letter forces 'multilingual'. Text with no letters at all is
 * 'unknown' — never silently promoted to English.
 *
 * @param {string} text
 * @returns {'english'|'multilingual'|'unknown'}
 */
export function classifyLanguage(text) {
  if (typeof text !== 'string' || text.trim().length === 0) return 'unknown';
  let sawLetter = false;
  for (const ch of text) {
    if (/\p{L}/u.test(ch)) {
      sawLetter = true;
      if (ch.codePointAt(0) > 0x7f) return 'multilingual';
    } else if (ch.codePointAt(0) > 0x7f) {
      // Non-letter non-ASCII (emoji, CJK punctuation, …): cannot prove English.
      return 'multilingual';
    }
  }
  return sawLetter ? 'english' : 'unknown';
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function invalidAnswer(question, fallbackCode) {
  return {
    decisionKey: question.decisionKey,
    schemaVersion: question.schemaVersion ?? 1,
    kind: question.kind,
    value: null,
    probabilities: null,
    confidence: null,
    actProbability: null,
    calibration: 'unknown',
    validationStatus: 'invalid',
    fallbackCode,
  };
}

function normalizeProbabilities(raw) {
  if (raw == null) return { probabilities: null, calibration: 'unknown' };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { error: 'non-finite-probabilities' };
  }
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    // Probabilities must be finite AND in [0,1] — an out-of-range value marked
    // calibration 'eligible' is data-quality noise for shadow-agreement analysis.
    if (!isFiniteNumber(v) || v < 0 || v > 1) return { error: 'non-finite-probabilities' };
    out[k] = v;
  }
  return { probabilities: out, calibration: 'eligible' };
}

function validateValue(question, args) {
  // The model answers with its native field names — `choice`/`noul`/`score` —
  // not the schema's `value`; accept both so a live gateway isn't parsed as
  // malformed.
  const value = args?.value ?? args?.choice ?? args?.noul ?? args?.score;
  if (question.kind === 'choice') {
    if (typeof value !== 'string') return 'missing-value';
    if (!Array.isArray(question.candidates) || !question.candidates.includes(value)) return 'out-of-enum';
    return { value };
  }
  if (question.kind === 'noul') {
    // P(true): accept a boolean or a finite probability in [0,1].
    if (typeof value === 'boolean') return { value: value ? 1 : 0 };
    if (isFiniteNumber(value) && value >= 0 && value <= 1) return { value };
    return 'missing-value';
  }
  // Decode an explicit choice losslessly; never reinterpret native expectations.
  const legend = Array.isArray(question.candidates) ? question.candidates : [];
  if (!legend.length || new Set(legend).size !== legend.length) return 'out-of-enum';
  if (typeof value !== 'string') return 'missing-value';
  const ordinal = legend.indexOf(value);
  return ordinal < 0 ? 'out-of-enum' : { value: ordinal + 1 };
}

/**
 * Parse one chat/completions response into a normalized DecisionBatchResult
 * (C14). `arguments` is parsed exactly once per call; calls are data only.
 *
 * Batch status: 'accepted' (all valid) | 'partial' (mixed) | 'abstained'
 * (no tool calls) | 'invalid' (malformed envelope or every answer invalid).
 *
 * @param {object} response parsed response body
 * @param {object[]} questions the questions that were sent
 * @returns {object} DecisionBatchResult
 */
export function parseBatchResponse(response, questions) {
  const message = response?.choices?.[0]?.message;
  const finishReason = response?.choices?.[0]?.finish_reason ?? null;
  const toolCalls = Array.isArray(message?.tool_calls) ? message.tool_calls : null;

  const answers = [];
  let status;

  if (!toolCalls) {
    status = 'invalid';
    for (const q of questions) answers.push(invalidAnswer(q, 'malformed-response'));
  } else if (toolCalls.length === 0) {
    status = 'abstained';
    for (const q of questions) answers.push(invalidAnswer(q, 'missing-answer'));
  } else {
    // Name-based reconciliation: order in the response is not trusted.
    const byName = new Map();
    const duplicates = new Set();
    const unknown = [];
    const questionNames = new Set(questions.map((q) => q.decisionKey));
    for (const call of toolCalls) {
      const name = call?.function?.name;
      if (typeof name !== 'string' || !questionNames.has(name)) {
        unknown.push(name ?? 'unknown');
        continue;
      }
      if (byName.has(name)) {
        duplicates.add(name);
        continue;
      }
      byName.set(name, call);
    }

    for (const q of questions) {
      if (duplicates.has(q.decisionKey)) {
        answers.push(invalidAnswer(q, 'duplicate-answer'));
        continue;
      }
      const call = byName.get(q.decisionKey);
      if (!call) {
        answers.push(invalidAnswer(q, 'missing-answer'));
        continue;
      }
      let args;
      try {
        args = JSON.parse(call.function.arguments);
      } catch {
        answers.push(invalidAnswer(q, 'malformed-arguments'));
        continue;
      }
      if (!args || typeof args !== 'object' || Array.isArray(args)) {
        answers.push(invalidAnswer(q, 'malformed-arguments'));
        continue;
      }
      const checked = validateValue(q, args);
      if (typeof checked === 'string') {
        answers.push(invalidAnswer(q, checked));
        continue;
      }
      const probs = normalizeProbabilities(args.probabilities);
      if (probs.error) {
        answers.push(invalidAnswer(q, probs.error));
        continue;
      }
      answers.push({
        decisionKey: q.decisionKey,
        schemaVersion: q.schemaVersion ?? 1,
        kind: q.kind,
        value: checked.value,
        probabilities: probs.probabilities,
        confidence: isFiniteNumber(args.confidence) && args.confidence >= 0 && args.confidence <= 1
          ? args.confidence
          : null,
        actProbability: isFiniteNumber(args.actProbability) && args.actProbability >= 0 && args.actProbability <= 1
          ? args.actProbability
          : isFiniteNumber(args?.action?.act_probability) && args.action.act_probability >= 0 && args.action.act_probability <= 1
            ? args.action.act_probability
            : null,
        calibration: probs.calibration,
        validationStatus: 'valid',
        fallbackCode: null,
      });
    }

    // Unknown call names are data too — surfaced as invalid answers, never run.
    for (const name of unknown) {
      answers.push({
        decisionKey: name,
        schemaVersion: 1,
        kind: null,
        value: null,
        probabilities: null,
        confidence: null,
        actProbability: null,
        calibration: 'unknown',
        validationStatus: 'invalid',
        fallbackCode: 'unknown-answer',
      });
    }

    const validCount = answers.filter((a) => a.validationStatus === 'valid').length;
    status =
      validCount === answers.length ? 'accepted' : validCount > 0 ? 'partial' : 'invalid';
  }

  return { status, finishReason, answers };
}
