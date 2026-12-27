// lessonClass.js — is a mined pattern a real recurring lesson, or noise?
//
// Deterministic rules are the floor and the fallback. For the candidates the
// rules leave 'ambiguous', the decision plane (`unic-decision`, the owner's
// local decision model, reached through src/decision/client.js) is asked one
// yes/no question each. Its answer can only DOWNGRADE a candidate to 'noise';
// it never approves or promotes anything. Stage off, provider unreachable,
// malformed answer, timeout or throw -> the floor result stands.
//
// Call sites: `ukit memory learn` and the session-end self-improve pass only.
// Never from a deadline-armed hook.

import { resolveConfigStage } from '../core/runtimeConfig.js';
import { createDecisionClient } from '../decision/client.js';

export const LESSON_DECISION_KEY = 'learn.candidate-class.v1';
export const LESSON_TIMEOUT_MS = 2000;
const MAX_ASKED = 8;
const TEXT_CHARS = 200;

export function resolveLessonStage(config) {
  return resolveConfigStage(config, 'decisionPlane.families.learn.stage');
}

// Failure patterns: runners that verify work are lessons; shell navigation is noise.
const RUNNER_RE = /^(yarn|npm|pnpm|npx|vitest|jest|pytest|cargo|go|make|tsc|eslint)\b/;
const TRIVIA_RE = /^(cd|ls|pwd|echo|cat|head|tail|grep|find|which|true|false)\b/;

export function classifyPattern(pattern) {
  const sig = String(pattern?.signature ?? '').trim().toLowerCase();
  if (!sig || TRIVIA_RE.test(sig)) return 'noise';
  return RUNNER_RE.test(sig) ? 'lesson' : 'ambiguous';
}

// Re-edited files: product source is a lesson, data files are noise, the rest is unclear.
// Current layout: src/, bin/, scripts/ and the shipped template runtime. (The old
// templates/.claude/** layout is gone and is dropped by dropMissingFiles first.)
const SOURCE_RE = /^(src|lib|bin|scripts|template_project\/\.claude\/(hooks|ukit))\/.*\.(js|mjs|cjs|ts|tsx|sh|py)$/;
const DATA_RE = /\.(json|ya?ml|lock|txt|csv|svg|png)$/;

export function classifyReedit(reedit) {
  const file = String(reedit?.file ?? '');
  if (!file || DATA_RE.test(file)) return 'noise';
  return SOURCE_RE.test(file) ? 'lesson' : 'ambiguous';
}

const oneLine = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, TEXT_CHARS).replace(/[\uD800-\uDBFF]$/, '');

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve({ status: 'timeout', answers: [] }), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// Constant instruction: the candidate text is DATA in the state packet
// (`items[].text`), never part of the tool description (R-62e89dda).
export const LESSON_INSTRUCTION = 'Is the item in state.items with this key a real recurring problem worth remembering for future edits?';

// The untrusted text lives only here, in the user-message data.
export function buildLessonStatePacket(items) {
  return {
    task: 'learn-candidate-class',
    candidateCount: items.length,
    items: items.map((item, i) => ({ key: `c${i + 1}`, text: oneLine(item?.text) })),
  };
}

// One yes/no question per ambiguous candidate (index i → decisionKey #c<i+1>).
export function buildLessonQuestion(item, i) {
  return {
    decisionKey: `${LESSON_DECISION_KEY}#c${i + 1}`,
    schemaVersion: 1,
    family: 'learn',
    owner: 'lessonClass',
    kind: 'noul',
    instruction: `${LESSON_INSTRUCTION} key=c${i + 1}`,
    candidates: [],
  };
}

/**
 * @param {Array<{id:string, text:string, cls:'lesson'|'noise'|'ambiguous'}>} items
 * @returns {Promise<{items: Array, meta: {stage, asked, answered, changed, applied, status}}>}
 *   `answered` counts real valid provider responses, so callers can tell a run
 *   that used the decision plane from one that fell back.
 */
export async function refineWithDecision(items, {
  client, stage = 'off', timeoutMs = LESSON_TIMEOUT_MS,
} = {}) {
  const meta = { stage, asked: 0, answered: 0, changed: 0, applied: false, status: 'skipped' };
  const list = Array.isArray(items) ? items : [];
  try {
    if (stage === 'off' || !client) return { items: list, meta };
    const ambiguous = list.filter((item) => item?.cls === 'ambiguous').slice(0, MAX_ASKED);
    if (ambiguous.length === 0) return { items: list, meta };
    meta.asked = ambiguous.length;
    const result = await withTimeout(client.requestBatch({
      statePacket: buildLessonStatePacket(ambiguous),
      questions: ambiguous.map(buildLessonQuestion),
      deadlineMs: timeoutMs,
    }), timeoutMs);
    meta.status = result?.status ?? 'invalid';
    const downgrade = new Set();
    for (const answer of result?.answers ?? []) {
      if (answer?.validationStatus !== 'valid' || !Number.isFinite(answer.value)) continue;
      const idx = Number(String(answer.decisionKey).split('#c')[1]);
      if (!Number.isInteger(idx) || idx < 1 || idx > ambiguous.length) continue;
      meta.answered += 1;
      if (answer.value < 0.5) downgrade.add(ambiguous[idx - 1]);
    }
    if (stage === 'shadow' || downgrade.size === 0) return { items: list, meta };
    meta.changed = downgrade.size;
    meta.applied = true;
    return { items: list.map((item) => (downgrade.has(item) ? { ...item, cls: 'noise' } : item)), meta };
  } catch {
    meta.status = 'error';
    return { items: list, meta };
  }
}

export function createLessonClient({ config, projectRoot, homeDir, transport } = {}) {
  if (resolveLessonStage(config) === 'off') return null;
  try {
    return createDecisionClient({ config, projectRoot, homeDir, transport });
  } catch {
    return null;
  }
}
