// Task Router v1 (SPEC §6) — rule-based gate, no model calls.
// First-match wins, top→bottom. Output: { mode, reasons[], budget, depth }.

const DEFAULT_BUDGETS = Object.freeze({
  none: 0,
  peek: 500,
  targeted: 2000,
  impact: 3000,
  explore: 4000,
  deep_flow: 6000,
  analogy: 4000,
});

const DEFAULT_DEPTHS = Object.freeze({
  none: 0,
  peek: 1,
  targeted: 1,
  impact: 2,
  explore: 2,
  deep_flow: 3,
  analogy: 2,
});

export const ROUTER_MODES = Object.freeze([
  'none',
  'peek',
  'targeted',
  'explore',
  'impact',
  'deep_flow',
  'analogy',
]);

const TRIVIAL_RE = /\b(typo|label|rename|spacing|toggle|whitespace|comment fix|small tweak)\b/i;
const ERROR_RE = /\b(error|exception|stack ?trace|bug|crash|failing|fails|failure|regression|TypeError|ReferenceError|SyntaxError|ENOENT|segfault)\b/i;
const EXPLORE_RE = /\b(where|how does|how do|find|explore|understand|what does|which file|locate|handled)\b/i;
const DEEP_FLOW_RE = /\b(refactor|migrate|migration|flow|end[- ]?to[- ]?end|trace|across|pipeline|lifecycle)\b/i;
// C92-F-09: bare `like\b` matched the most common English filler verb ("I
// would like to…"), misrouting everyday prompts to analogy. Keep only
// comparative uses: quantifier + like ("something/anything like X") and
// behaviour-verb + like ("behaves/looks/works like X"). "like <determiner>"
// is deliberately excluded — "I'd like the docs updated" is a polite request,
// not a similarity probe.
const ANALOGY_RE = /\b(similar to|analogy|same as|pattern|equivalent)\b|\b(?:something|anything|nothing) like\b|\b(?:looks?|behav(?:e|es)|acts?|works?|performs?|functions?|feels?) like\b/i;
const PATH_RE = /(?:[\w.-]+\/)+[\w.-]+|[\w.-]+\.(?:js|ts|mjs|cjs|jsx|tsx|py|rb|go|rs|java|md|json|yml|yaml|css|html|sh)\b/gi;

// English slash-words that look like paths to PATH_RE but never are —
// "and/or", "n/a" etc. must not trigger the explicit-target rule.
const SLASH_WORD_STOPLIST = new Set([
  'and/or', 'n/a', 'yes/no', 'true/false', 'on/off', 'either/or', 'w/o', 'w/', 'b/c',
]);

function hasPathMention(prompt) {
  const text = String(prompt ?? '');
  for (const match of text.matchAll(PATH_RE)) {
    if (!SLASH_WORD_STOPLIST.has(match[0].toLowerCase())) return true;
  }
  return false;
}

function resolveBudgets(options) {
  const configured = options?.config?.codeIntel?.budgets ?? options?.budgets;
  const budgets = { ...DEFAULT_BUDGETS };
  if (configured && typeof configured === 'object') {
    for (const mode of ROUTER_MODES) {
      const value = configured[mode];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
        budgets[mode] = value;
      }
    }
  }
  return budgets;
}

function decide(prompt, { hasError = false, filesHinted } = {}) {
  const hintedFiles = Array.isArray(filesHinted) ? filesHinted : [];
  const reasons = [];

  // Rule 2 — trivial signals: typo/label/rename/toggle, <=1 hinted file, no error.
  if (!hasError && hintedFiles.length <= 1 && TRIVIAL_RE.test(prompt)) {
    reasons.push('trivial signal matched (typo/label/rename/toggle) with no error context');
    return { mode: 'none', reasons };
  }

  // Rule 3 — explicit path/symbol mention, clear scope, no error.
  const hasExplicitTarget = hintedFiles.length > 0 || hasPathMention(prompt);
  const errorSignalled = hasError || ERROR_RE.test(prompt);
  if (!errorSignalled && hasExplicitTarget) {
    reasons.push('explicit path or symbol mention with clear scope');
    return { mode: 'targeted', reasons };
  }

  // Rule 4 — error signature / stack / bug wording.
  if (errorSignalled) {
    reasons.push('error signature or failure wording detected');
    return { mode: 'impact', reasons };
  }

  // Rule 5 — analogy / pattern-search wording (C92-F-09): similarity intent is
  // the more specific signal, so it wins over generic explore/find wording and
  // over cross-cutting deep_flow wording. The regex no longer matches a bare
  // verb "like" — only comparative idioms ("similar to", "same as", "something
  // like X", "behaves like X").
  if (ANALOGY_RE.test(prompt)) {
    reasons.push('similar-to / analogy pattern-search wording');
    return { mode: 'analogy', reasons };
  }

  // Rule 6 — open-ended exploration wording.
  if (EXPLORE_RE.test(prompt)) {
    reasons.push('open-ended where/how/find/explore wording');
    return { mode: 'explore', reasons };
  }

  // Rule 7 — cross-cutting refactor/migrate/flow wording.
  if (DEEP_FLOW_RE.test(prompt)) {
    reasons.push('cross-cutting refactor/migrate/flow wording');
    return { mode: 'deep_flow', reasons };
  }

  // Rule 8 — fallback: single-file verb (single hinted file or lone path mention).
  if (hintedFiles.length === 1 || hasPathMention(prompt)) {
    reasons.push('fallback: single-file hint');
    return { mode: 'peek', reasons };
  }

  // Rule 9 — fallback otherwise.
  reasons.push('fallback: no rule matched');
  return { mode: 'explore', reasons };
}

/**
 * routeTask({ prompt, hasError?, filesHinted?, flags? }, options?)
 * options: { config } (runtime config — uses config.codeIntel.budgets) or { budgets }.
 * Returns { mode, reasons, budget, depth }.
 */
export function routeTask(input = {}, options = {}) {
  const safeInput = input && typeof input === 'object' ? input : {};
  const prompt = typeof safeInput.prompt === 'string' ? safeInput.prompt : '';
  const flags = safeInput.flags && typeof safeInput.flags === 'object' ? safeInput.flags : {};
  const budgets = resolveBudgets(options);

  // Rule 1 — forced mode wins; unknown forced mode falls back to explore gracefully.
  if (typeof flags.mode === 'string' && flags.mode.trim() !== '') {
    const forced = flags.mode.trim();
    if (ROUTER_MODES.includes(forced)) {
      return {
        mode: forced,
        reasons: [`flags.mode forced to '${forced}'`],
        budget: budgets[forced],
        depth: DEFAULT_DEPTHS[forced],
      };
    }
    return {
      mode: 'explore',
      reasons: [`flags.mode '${forced}' is not a valid mode; graceful fallback to explore`],
      budget: budgets.explore,
      depth: DEFAULT_DEPTHS.explore,
    };
  }

  const { mode, reasons } = decide(prompt, {
    hasError: safeInput.hasError === true,
    filesHinted: safeInput.filesHinted,
  });

  return {
    mode,
    reasons,
    budget: budgets[mode],
    depth: DEFAULT_DEPTHS[mode],
  };
}
