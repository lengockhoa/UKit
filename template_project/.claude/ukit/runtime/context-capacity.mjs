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

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CAPACITY_ENV_VAR = 'UKIT_CONTEXT_WINDOW_TOKENS';
// Unverified fallback CAP: what the guard assumes when nothing is known about the route.
// Deliberately BELOW every verified window (smallest is gpt-4o, 128k), so an unknown route
// is warned before its provider limit, not after — the old 500k sat above a 128k/200k
// window and gave such a route no warning at all until the API rejected the request. A
// known bigger-but-unlisted route is raised via UKIT_CONTEXT_WINDOW_TOKENS.
export const DEFAULT_CAPACITY_TOKENS = 100_000;
// The shipped operator ceiling (compact.hardCapTokens) — only ever an UPPER bound; negotiated
// capacity can tighten it but never raise it.
export const SHIPPED_HARD_CAP_TOKENS = 225_000;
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

// ── UKit-owned context tiers ──
// UKit owns these four numbers (compact.bestTokens / okTokens / mandatoryTokens / stopTokens)
// and they do NOT depend on any model's context window. They are written for the shipped 240k
// window; an owner who sets another compact.contextWindowTokens gets them scaled with it:
//   < best        green   silent
//   best..ok      yellow  one-line advisory (delegate broad reads, short replies)
//   ok..mandatory orange  staying under mandatoryTokens is required: land, persist, delegate
//   mandatory..stop red   over the mandatory line: persist now; new work is blocked at stop
//   >= stop       stop    the hard gate blocks new work except persist-to-disk writes; host
//                         auto-compaction (always automatic) fires and UKit restores the work.
// Legacy keys keep working: compact.hardCapTokens maps to stopTokens and
// compact.tokenThreshold maps to bestTokens WHEN SET (they win over the new keys, so an
// install that pinned them behaves as before; delete them to adopt the shipped tiers).
// Exception: the old SHIPPED values are UKit's, not the owner's, and are stripped first
// (withoutShippedPins): hardCapTokens 500000/235000/185000, tokenThreshold 150000/115000,
// autoCompactWindowRatio 0.7/0.8. Any other value is an owner pin and wins.
export const DEFAULT_CONTEXT_TIERS = Object.freeze({
  bestTokens: 150_000,
  okTokens: 180_000,
  mandatoryTokens: 210_000,
  stopTokens: 240_000,
});

function positiveInt(value) {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0
    ? value
    : null;
}

const positiveNumber = (value) => typeof value === 'number' && value > 0;

// Token numbers written for the shipped window. They must equal the shipped config.json
// (tests/core/bh24ContextWindow.test.js compares them).
export const SHIPPED_WINDOW = Object.freeze({
  ...DEFAULT_CONTEXT_TIERS,
  contextWindowTokens: 240_000,
  hostAutoCompactTokens: 220_000,
  ompCompactionThresholdTokens: 200_000,
});
// The set every config.json carried while the shipped window was 200,000 (versions up to this change). An update
// leaves the project's config.json as it is, so such a file still holds these numbers although they were never the
// owner's choice. The check runs on the block AFTER the window and pins older versions wrote were dropped (see
// withoutShippedPins), so a 3.5.10-3.5.17 install (window 250,000 next to hardCapTokens/tokenThreshold/
// autoCompactWindowRatio, plus the old tiers a later update filled in) lands here too: when all four tiers equal the
// old ones and the window is the old 200,000 or already dropped, the block counts as UKit's and the new shipped
// numbers apply. One different number (or a missing tier key) means the owner changed something: the block is kept.
const OLD_SHIPPED_200K = Object.freeze({
  bestTokens: 100_000,
  okTokens: 150_000,
  mandatoryTokens: 200_000,
  stopTokens: 250_000,
  contextWindowTokens: 200_000,
  hostAutoCompactTokens: 180_000,
  ompCompactionThresholdTokens: 170_000,
});
const OLD_SHIPPED_200K_TIERS = ['bestTokens', 'okTokens', 'mandatoryTokens', 'stopTokens'];
// The window is left out: an owner of a new file may write 200,000 themselves.
const OLDER_FILE_KEYS = [...OLD_SHIPPED_200K_TIERS, 'hostAutoCompactTokens', 'ompCompactionThresholdTokens'];

/** True when `compact` (window and old pins already dropped) still carries the numbers shipped with the 200k window and nothing else the owner chose. */
export function isOldShippedSet(compact) {
  if (!compact || typeof compact !== 'object') return false;
  if (!OLD_SHIPPED_200K_TIERS.every((key) => compact[key] === OLD_SHIPPED_200K[key])) return false;
  if (compact.contextWindowTokens !== undefined && compact.contextWindowTokens !== OLD_SHIPPED_200K.contextWindowTokens) return false;
  // The two host numbers may also already be the new shipped ones: the runtime config merges the new defaults under a
  // project file that lacks them, which must not make an otherwise untouched old block look like the owner's.
  return ['hostAutoCompactTokens', 'ompCompactionThresholdTokens'].every((key) => [undefined, OLD_SHIPPED_200K[key], SHIPPED_WINDOW[key]].includes(compact[key]));
}

// Values older versions wrote into every config.json: they are not an owner's choice.
const OLD_SHIPPED_PINS = { hardCapTokens: [500_000, 235_000, 185_000], tokenThreshold: [150_000, 115_000], autoCompactWindowRatio: [0.7, 0.8] };

// 3.5.10-3.5.17 shipped this window, and an update from before 3.5.10 added it to the older numbers it kept. No
// version that ships 200,000 has written those older keys, so next to one of them the window is UKit's as well.
const OLD_SHIPPED_WINDOW = 250_000;
// Claude Code's own minimum for its compaction window; a smaller number is a slip, not a window.
export const MIN_WINDOW = 100_000;

/** Why compact.contextWindowTokens does not count as the owner's window: 'not-a-number', 'too-small', 'old-version', or null. */
export function ignoredWindow(compact) {
  const tokens = compact?.contextWindowTokens;
  if (tokens === undefined || tokens === null) return null;
  if (!Number.isInteger(tokens)) return 'not-a-number';
  if (tokens < MIN_WINDOW) return 'too-small';
  return tokens === OLD_SHIPPED_WINDOW && Object.keys(OLD_SHIPPED_PINS).some((key) => positiveNumber(compact[key])) ? 'old-version' : null;
}

export function withoutShippedPins(compact) {
  const own = compact && typeof compact === 'object' ? { ...compact } : {};
  if (ignoredWindow(own)) delete own.contextWindowTokens;
  for (const [key, values] of Object.entries(OLD_SHIPPED_PINS)) if (values.includes(own[key])) delete own[key];
  if (isOldShippedSet(own)) for (const key of Object.keys(OLD_SHIPPED_200K)) delete own[key];
  return own;
}

// The largest window that has been seen to work through the hosts.
export const MAX_WINDOW = 1_000_000;
// Claude Code keeps a fixed buffer of about 33k below its number, so that one follows the window more closely than
// in proportion: 220,000 at 240,000 and 961,000 at 1,000,000. omp and Codex compact at their number itself.
export const HOST_WINDOW_SLOPE = 0.975;

// With another window than the shipped one, every number the owner did not change moves with it, so that a smaller
// one is compacted before it is full too. Claude Code accepts no number under MIN_WINDOW and keeps its buffer below it.
export function scaleCompactToWindow(compact) {
  // The same stripping the host budget applies, so hooks and rendered host numbers never disagree about a pin.
  const own = withoutShippedPins(compact);
  const window = Math.min(positiveInt(own.contextWindowTokens) ?? 0, MAX_WINDOW);
  const more = window - SHIPPED_WINDOW.contextWindowTokens;
  if (window === 0 || more === 0) return own;
  own.contextWindowTokens = window;
  // A block that still carries a number only older versions shipped (a 200k-window tier or host number, or an old pin) was
  // written by such a version, which never wrote the new numbers: a tier in it that equals a new shipped number was typed
  // by the owner and is kept. The runtime merge only ever adds the NEW numbers, so an old one is the file's own.
  const input = compact && typeof compact === 'object' ? compact : {};
  const olderFile = OLDER_FILE_KEYS.some((key) => input[key] === OLD_SHIPPED_200K[key])
    || Object.entries(OLD_SHIPPED_PINS).some(([key, values]) => values.includes(input[key]));
  for (const [key, shipped] of Object.entries(SHIPPED_WINDOW)) {
    if (olderFile && OLD_SHIPPED_200K_TIERS.includes(key) && positiveInt(own[key]) !== null) continue;
    if (key !== 'contextWindowTokens' && (positiveInt(own[key]) ?? shipped) === shipped) {
      own[key] = key === 'hostAutoCompactTokens'
        ? Math.max(MIN_WINDOW, Math.round(shipped + more * HOST_WINDOW_SLOPE))
        : Math.round(shipped * (window / SHIPPED_WINDOW.contextWindowTokens));
    }
  }
  return own;
}

// With CLAUDE_CODE_DISABLE_1M_CONTEXT Claude Code holds the models it knows by name to this many tokens, which is
// below the shipped 240,000 window, so the setting counts for the shipped window as well.
const DISABLE_1M_CLAMP_TOKENS = 200_000;

/**
 * Settings outside UKit's own that keep Claude Code from using the project's window: [{key, where}], names only.
 * The project's settings.json wins over the user's; settings.local.json wins over it. CLAUDE_CODE_DISABLE_1M_CONTEXT
 * counts wherever it is, but only for a window over 200,000 and only for models Claude Code knows by name: names of
 * the owner's gateway got 1,000,000 with it set (2.1.332), so the report leaves it out.
 */
export function windowOverrides({ projectRoot, homeDir = os.homedir(), env = process.env, windowTokens = SHIPPED_WINDOW.contextWindowTokens } = {}) {
  const read = (file) => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))?.env ?? {}; } catch { return {}; }
  };
  const user = path.join(env.CLAUDE_CONFIG_DIR || path.join(homeDir, '.claude'), 'settings.json');
  const local = read(path.join(projectRoot, '.claude', 'settings.local.json'));
  const project = read(path.join(projectRoot, '.claude', 'settings.json'));
  const found = [];
  if (windowTokens > DISABLE_1M_CLAMP_TOKENS) {
    const key = 'CLAUDE_CODE_DISABLE_1M_CONTEXT';
    const place = [['.claude/settings.local.json', local], ['.claude/settings.json', project], ['~/.claude/settings.json', read(user)], ['the shell environment', env]]
      .find(([, values]) => values[key] !== undefined);
    if (place && !/^(|0|false|no|off)$/i.test(String(place[1][key]))) found.push({ key, where: place[0] });
  }
  for (const key of ['CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CLAUDE_CODE_MAX_CONTEXT_TOKENS']) {
    if (local[key] !== undefined && String(local[key]) !== String(project[key])) found.push({ key, where: '.claude/settings.local.json' });
  }
  return found;
}

export function resolveContextTiers(config = {}) {
  const compact = scaleCompactToWindow(config?.compact);
  const stop = positiveInt(compact.hardCapTokens) ?? positiveInt(compact.stopTokens) ?? DEFAULT_CONTEXT_TIERS.stopTokens;
  const mandatory = Math.min(positiveInt(compact.mandatoryTokens) ?? DEFAULT_CONTEXT_TIERS.mandatoryTokens, stop);
  const ok = Math.min(positiveInt(compact.okTokens) ?? DEFAULT_CONTEXT_TIERS.okTokens, mandatory);
  const best = Math.min(positiveInt(compact.tokenThreshold) ?? positiveInt(compact.bestTokens) ?? DEFAULT_CONTEXT_TIERS.bestTokens, ok);
  return { bestTokens: best, okTokens: ok, mandatoryTokens: mandatory, stopTokens: stop };
}

// -> 'green' | 'yellow' | 'orange' | 'red' | 'stop'
export function classifyContextTier(tokens, tiers = DEFAULT_CONTEXT_TIERS) {
  const value = Number(tokens);
  if (!Number.isFinite(value)) return 'green';
  if (value >= tiers.stopTokens) return 'stop';
  if (value >= tiers.mandatoryTokens) return 'red';
  if (value >= tiers.okTokens) return 'orange';
  if (value >= tiers.bestTokens) return 'yellow';
  return 'green';
}

// One-line tier text, shared by the prompt guard and the tool gate. Compaction is always
// automatic: no tier ever asks the user to run /compact.
export function contextTierMessage(tier, tokens, tiers = DEFAULT_CONTEXT_TIERS) {
  const n = Math.round(Number(tokens) || 0).toLocaleString('en-US');
  switch (tier) {
    case 'yellow':
      return `UKit context ~${n} tokens (OK): prefer delegating broad reads to subagents and keep replies short.`;
    case 'orange':
      return `UKit context ~${n} tokens (MANDATORY zone ${tiers.okTokens.toLocaleString('en-US')}-${tiers.mandatoryTokens.toLocaleString('en-US')}): staying under ${tiers.mandatoryTokens.toLocaleString('en-US')} is required. Land the current item, defer the rest to docs/STATUS.md or handoff tasks, delegate broad work, start nothing new inline.`;
    case 'red':
      return `UKit context ~${n} tokens: over the mandatory ${tiers.mandatoryTokens.toLocaleString('en-US')} line - land and persist state to disk now; new work is blocked at ${tiers.stopTokens.toLocaleString('en-US')}. Host auto-compaction is automatic; do not ask the user to /compact.`;
    case 'stop':
      return `STOP new work: context >=${tiers.stopTokens.toLocaleString('en-US')} (~${n}) - persist state to disk now (STATUS/handoff); the host auto-compaction will fire and UKit restores the work after it - do not ask the user to /compact.`;
    default:
      return '';
  }
}
