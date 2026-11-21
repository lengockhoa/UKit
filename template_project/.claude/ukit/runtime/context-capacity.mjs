// Negotiated context capacity (H22) — UKit must never assume one fixed model window.
//
// The advisory context guard and compact thresholds used to hard-code a 500k cap. That
// number was tuned for a 1M-class window: on a smaller model the cap sat ABOVE the real
// window, so the gate was dead code in exactly the situation it exists to prevent. This
// module instead NEGOTIATES the capacity from the best evidence available, in a fixed,
// documented precedence, and reports where the number came from so diagnostics can show
// it:
//
//   1. env.UKIT_CONTEXT_WINDOW_TOKENS   — operator override for this session/route.
//   2. config.compact.contextWindowTokens — operator override in .ukit/storage/config.json.
//   3. verified model metadata          — exact-prefix lookup in the verified window table.
//   4. conservative default             — smallest verified window, source `default`.
//
// Rules this module enforces:
//   - Never infer capacity from a provider name alone. A model id must match a verified
//     table entry by prefix (so dated suffixes like `-20250929` still match); anything
//     else — including an explicit `verified: false` — uses the conservative fallback.
//   - Malformed values skip ONE source and fall through to the next; they never poison
//     the resolution and never throw.
//   - Verified capacities are clamped to [MIN_CAPACITY_TOKENS, MAX_CAPACITY_TOKENS] so a
//     typo cannot produce a zero-token session or an unbounded one.

export const CAPACITY_ENV_VAR = 'UKIT_CONTEXT_WINDOW_TOKENS';
// Unverified fallback CAP: what the guard assumes when nothing is known about the route.
// Deliberately BELOW every verified window (smallest is gpt-4o, 128k), so an unknown route
// is warned before its provider limit, not after — the old 500k sat above a 128k/200k
// window and gave such a route no warning at all until the API rejected the request. A
// known bigger-but-unlisted route is raised via UKIT_CONTEXT_WINDOW_TOKENS.
export const DEFAULT_CAPACITY_TOKENS = 100_000;
// The shipped operator ceiling (compact.hardCapTokens) — only ever an UPPER bound; negotiated
// capacity can tighten it but never raise it.
export const SHIPPED_HARD_CAP_TOKENS = 185_000;
// A verified window is only ever usable as an estimate: the response itself plus the
// char/token estimator's own undercount must fit too, so only half the window becomes
// the advisory cap (500k cap from a 1M window — the original tuning, made explicit).
export const CAPACITY_TO_CAP_RATIO = 0.5;
export const MIN_CAPACITY_TOKENS = 1_000;
export const MAX_CAPACITY_TOKENS = 2_000_000;

// Verified model context windows. Longest-prefix match on the lowercased model id; a
// bare provider prefix ("gpt", "claude", "gemini") is deliberately NOT a table entry.
const VERIFIED_MODEL_CONTEXT_WINDOWS = [
  ['claude-opus-4-1', 200_000],
  ['claude-opus-4', 200_000],
  ['claude-sonnet-4-5', 200_000],
  ['claude-sonnet-4', 200_000],
  ['claude-haiku-4-5', 200_000],
  ['claude-haiku-4', 200_000],
  ['claude-3-7-sonnet', 200_000],
  ['claude-3-5-sonnet', 200_000],
  ['claude-3-5-haiku', 200_000],
  ['claude-3-opus', 200_000],
  ['claude-3-haiku', 200_000],
  ['gpt-4.1', 1_000_000],
  ['gpt-4o', 128_000],
  ['o4-mini', 200_000],
  ['o3', 200_000],
  ['gemini-2.5-pro', 1_000_000],
  ['gemini-2.5-flash', 1_000_000],
];

// Env vars are always strings: only strict digit strings count as evidence.
// Anything else (floats, scientific notation, signed/garbage strings) returns null so
// the resolver falls through to the next source.
function parseEnvTokenCount(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return parsed > 0 ? parsed : null;
}

// Config values are typed JSON: mirror compact-threshold.mjs's number-only contract so a
// string that happens to look numeric can never silently become a real ceiling.
function parseConfigTokenCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0
    ? value
    : null;
}

function clampCapacity(tokens) {
  return Math.min(MAX_CAPACITY_TOKENS, Math.max(MIN_CAPACITY_TOKENS, tokens));
}

function lookupVerifiedModelWindow(model) {
  if (typeof model !== 'string') return null;
  const normalized = model.trim().toLowerCase();
  if (!normalized) return null;
  let best = null;
  for (const entry of VERIFIED_MODEL_CONTEXT_WINDOWS) {
    const [prefix, windowTokens] = entry;
    if (normalized.startsWith(prefix) && (!best || prefix.length > best[0].length)) {
      best = entry;
    }
  }
  return best ? best[1] : null;
}

// Resolve the model context capacity from the best available evidence.
// Returns `{tokens, source, confidence}`:
//   source     — 'env' | 'config' | 'model' | 'default'
//   confidence — 'verified' for the first three, 'fallback' for the default.
export function resolveContextCapacity({ env = {}, config = {}, modelMetadata = {} } = {}) {
  const fromEnv = parseEnvTokenCount(env?.[CAPACITY_ENV_VAR]);
  if (fromEnv !== null) {
    return { tokens: clampCapacity(fromEnv), source: 'env', confidence: 'verified' };
  }
  const fromConfig = parseConfigTokenCount(config?.compact?.contextWindowTokens);
  if (fromConfig !== null) {
    return { tokens: clampCapacity(fromConfig), source: 'config', confidence: 'verified' };
  }
  // An explicit `verified: false` on the route metadata means the caller already knows
  // this route is unverified — do not even try the table.
  if (modelMetadata?.verified === false) {
    return { tokens: DEFAULT_CAPACITY_TOKENS, source: 'default', confidence: 'fallback' };
  }
  const fromModel = lookupVerifiedModelWindow(modelMetadata?.model);
  if (fromModel !== null) {
    return { tokens: fromModel, source: 'model', confidence: 'verified' };
  }
  return { tokens: DEFAULT_CAPACITY_TOKENS, source: 'default', confidence: 'fallback' };
}

// Compose the advisory cap for the context guard from the negotiated capacity plus the
// operator's absolute ceiling (compact.hardCapTokens). The derived cap never exceeds the
// operator ceiling and never lands at zero.
//
// An explicit compact.hardCapTokens IS a capacity declaration (an operator who wrote
// 120_000 for their 200k model knows their window), so the conservative fallback only
// applies when NOTHING is declared — no env, no contextWindowTokens, no hardCapTokens and
// no verified model. Anything verified is halved (CAPACITY_TO_CAP_RATIO).
export function resolveContextCapTokens({ env, config, modelMetadata } = {}) {
  const capacity = resolveContextCapacity({ env, config, modelMetadata });
  const operatorHardCap = parseConfigTokenCount(config?.compact?.hardCapTokens);
  // Upgrade safety: an old operator hard cap (500k) never outranks a declared smaller window.
  const declaredWindow = parseConfigTokenCount(config?.compact?.contextWindowTokens);
  const baseCeiling = operatorHardCap ?? SHIPPED_HARD_CAP_TOKENS;
  const ceiling = declaredWindow !== null ? Math.min(baseCeiling, declaredWindow) : baseCeiling;
  // compact.contextWindowTokens is an operator declaration made together with hardCapTokens
  // (the shipped pair is 250k window / 235k cap), so it is NOT halved: halving it would
  // silently drop the gate to 125k and block tools long before Claude Code auto-compacts.
  // Only env / model-table evidence keeps the conservative half-window estimate.
  const derived = capacity.source === 'default' || (capacity.source === 'config' && operatorHardCap !== null)
    ? (operatorHardCap ?? capacity.tokens)
    : Math.round(capacity.tokens * CAPACITY_TO_CAP_RATIO);
  return {
    capacity,
    capTokens: Math.max(1, Math.min(ceiling, derived)),
  };
}
