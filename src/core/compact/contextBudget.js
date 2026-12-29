import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MIN_WINDOW, SHIPPED_WINDOW, ignoredWindow, scaleCompactToWindow } from '../../../template_project/.claude/ukit/runtime/context-capacity.mjs';

// The shipped compact.* numbers are the ONLY place the context budget is written down.
// UKit-owned tiers (bestTokens/okTokens/mandatoryTokens/stopTokens) are policy and do not
// depend on any model window (they move only with an owner's own contextWindowTokens); legacy hardCapTokens -> stopTokens and tokenThreshold ->
// bestTokens when an install still sets them. Everything the HOST needs
// (CLAUDE_CODE_MAX_CONTEXT_TOKENS + CLAUDE_CODE_AUTO_COMPACT_WINDOW in .claude/settings.json,
// compaction.thresholdTokens in .omp/config.yml) is rendered from here.
const SHIPPED_CONFIG_URL = new URL('../../../template_project/ukit/storage/config.json', import.meta.url);

// Only reachable if the package ships without its own templates.
const EMERGENCY_BUDGET = SHIPPED_WINDOW;

// Host auto-compaction numbers. Compaction must ALWAYS be automatic (the owner never runs
// /compact), so the host has to fire inside the 180k-240k band, well before stopTokens.
//  - Claude Code: env CLAUDE_CODE_AUTO_COMPACT_WINDOW is the capacity used for auto-compact
//    calculations (values above the model window are clamped; the documented floor is
//    100000, matching the range test). Claude Code subtracts its own summary/output buffer
//    from the window (a 240k window compacts around ~207k), so 220000 fires at roughly
//    187k-207k: inside the band, and under stopTokens. settings.json
//    `env` is applied at session start and wins over a user-level default; UKit never
//    writes DISABLE_AUTO_COMPACT and keeps autoCompactEnabled:true.
//  - omp: compaction.thresholdTokens is a fixed token limit that overrides thresholdPercent
//    when > 0 (omp v18.8.9); project .omp/config.yml takes precedence over ~/.omp. 200000
//    sits inside the band with headroom for omp's mid-turn compaction.
// Both, like the tiers, move with an owner's own window and never pass it. Legacy autoCompactWindowRatio still applies
// when no explicit hostAutoCompactTokens is set and the install pins hardCapTokens.
export function deriveAutoCompactWindow(base, ratio) {
  const safeRatio = Number.isFinite(ratio) && ratio > 0 && ratio < 1 ? ratio : 0.7;
  return Math.round(base * safeRatio);
}

function positiveInteger(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0
    ? value
    : fallback;
}

const GATEWAY_HEADROOM_TOKENS = 20_000;

export function deriveCompactBudget(compact = {}) {
  const source = scaleCompactToWindow(compact && typeof compact === 'object' ? compact : {});
  const stopTokens = positiveInteger(source.hardCapTokens, positiveInteger(source.stopTokens, EMERGENCY_BUDGET.stopTokens));
  const mandatoryTokens = Math.min(positiveInteger(source.mandatoryTokens, EMERGENCY_BUDGET.mandatoryTokens), stopTokens);
  const okTokens = Math.min(positiveInteger(source.okTokens, EMERGENCY_BUDGET.okTokens), mandatoryTokens);
  const bestTokens = Math.min(
    positiveInteger(source.tokenThreshold, positiveInteger(source.bestTokens, EMERGENCY_BUDGET.bestTokens)),
    okTokens,
  );
  const contextWindowTokens = positiveInteger(source.contextWindowTokens, EMERGENCY_BUDGET.contextWindowTokens);
  const legacyWindow = positiveInteger(source.hardCapTokens, 0) > 0 && Number.isFinite(source.autoCompactWindowRatio)
    ? deriveAutoCompactWindow(stopTokens, source.autoCompactWindowRatio)
    : 0;
  const hostRaw = positiveInteger(source.hostAutoCompactTokens, legacyWindow || EMERGENCY_BUDGET.hostAutoCompactTokens);
  // Optional gateway limit: the window must sit >= 20k under what the gateway really accepts (floor 100k,
  // the host's documented minimum). UKit does not write CLAUDE_CODE_MAX_OUTPUT_TOKENS, so nothing else to cap.
  const gatewayLimit = positiveInteger(source.gatewayLimitTokens, 0);
  const gatewayCap = gatewayLimit > 0 ? Math.max(MIN_WINDOW, gatewayLimit - GATEWAY_HEADROOM_TOKENS) : Infinity;
  // The host number stays under stopTokens (the host must compact before the gate blocks) and never over the window.
  // Claude Code accepts nothing under MIN_WINDOW, so that floor wins when stopTokens - 1 is lower (a window of exactly
  // 100k, whose stopTokens equals the window, or an owner stop under 100k); Claude Code still compacts about 33k
  // below its number, far before stopTokens, so no deadlock follows there.
  const autoCompactWindow = Math.max(
    Math.min(MIN_WINDOW, contextWindowTokens),
    Math.min(hostRaw, contextWindowTokens, stopTokens - 1, gatewayCap),
  );
  // omp and Codex compact at their number itself and have no floor: it always stays under stopTokens and under the
  // host window, whatever the Claude floor did above.
  const ompCompactionThresholdTokens = Math.max(1, Math.min(
    positiveInteger(source.ompCompactionThresholdTokens, EMERGENCY_BUDGET.ompCompactionThresholdTokens),
    autoCompactWindow,
    stopTokens - 1,
  ));
  return {
    bestTokens,
    okTokens,
    mandatoryTokens,
    stopTokens,
    // Back-compat names for existing consumers.
    tokenThreshold: bestTokens,
    hardCapTokens: stopTokens,
    contextWindowTokens,
    autoCompactWindow,
    ompCompactionThresholdTokens,
  };
}

// What install renders for the hosts from the project's own config.json. Numbers that an older
// version shipped and an update kept do not count as the owner's: scaleCompactToWindow strips them itself, after it
// has read them as a sign of an older file, so the block goes in whole and both readers agree.
export function deriveHostBudget(compact) {
  return deriveCompactBudget(compact);
}

// One line for install and doctor when a window the owner wrote is not used, else null. `userWindow` is the one in the
// user's own config.json (readUserWindow), which never counts.
export function describeIgnoredWindow(compact, userWindow = null) {
  const n = (value) => value.toLocaleString('en-US');
  const used = n(SHIPPED_WINDOW.contextWindowTokens);
  switch (ignoredWindow(compact)) {
    case 'not-a-number':
      return `compact.contextWindowTokens is not a whole number (write it without quotes, for example 400000); UKit uses ${used} instead`;
    case 'too-small':
      return `compact.contextWindowTokens is below ${n(MIN_WINDOW)}, the smallest window that works; UKit uses ${used} instead`;
    case 'old-version':
      return `compact.contextWindowTokens ${n(compact.contextWindowTokens)} came from an older UKit version; UKit uses ${used}. To really use ${n(compact.contextWindowTokens)}, remove hardCapTokens, tokenThreshold and autoCompactWindowRatio from compact in .ukit/storage/config.json and run ukit install`;
    default: {
      const window = deriveHostBudget(compact).contextWindowTokens;
      if (userWindow === null || userWindow === window) return null;
      const next = window === SHIPPED_WINDOW.contextWindowTokens ? 'Set it there and run ukit install, or remove it from ~/.ukit' : 'Remove it from ~/.ukit';
      return `compact.contextWindowTokens in ~/.ukit/storage/config.json is not used, only the one in the project's .ukit/storage/config.json is; UKit uses ${n(window)}. ${next}`;
    }
  }
}

let cachedBudget = null;

export function loadShippedCompactBudget() {
  if (cachedBudget) {
    return cachedBudget;
  }

  let compact = EMERGENCY_BUDGET;
  try {
    compact = JSON.parse(readFileSync(fileURLToPath(SHIPPED_CONFIG_URL), 'utf8')).compact ?? {};
  } catch {
    compact = EMERGENCY_BUDGET;
  }

  cachedBudget = deriveCompactBudget(compact);
  return cachedBudget;
}
