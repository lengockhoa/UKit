import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SHIPPED_WINDOW, scaleCompactToWindow, withoutShippedPins } from '../../../template_project/.claude/ukit/runtime/context-capacity.mjs';

// The shipped compact.* numbers are the ONLY place the context budget is written down.
// UKit-owned tiers (bestTokens/okTokens/mandatoryTokens/stopTokens) are policy and do not
// depend on any model window (they grow only with an owner's own contextWindowTokens above
// 200000); legacy hardCapTokens -> stopTokens and tokenThreshold ->
// bestTokens when an install still sets them. Everything the HOST needs
// (CLAUDE_CODE_MAX_CONTEXT_TOKENS + CLAUDE_CODE_AUTO_COMPACT_WINDOW in .claude/settings.json,
// compaction.thresholdTokens in .omp/config.yml) is rendered from here.
const SHIPPED_CONFIG_URL = new URL('../../../template_project/ukit/storage/config.json', import.meta.url);

// Only reachable if the package ships without its own templates.
const EMERGENCY_BUDGET = SHIPPED_WINDOW;

// Host auto-compaction numbers. Compaction must ALWAYS be automatic (the owner never runs
// /compact), so the host has to fire inside the 150k-200k band, well before stopTokens.
//  - Claude Code: env CLAUDE_CODE_AUTO_COMPACT_WINDOW is the capacity used for auto-compact
//    calculations (values above the model window are clamped; the documented floor is
//    100000, matching the range test). Claude Code subtracts its own summary/output buffer
//    from the window (a 200k window compacts around ~167k), so 180000 fires at roughly
//    150k-167k: inside the band, and at least 80k tokens under stopTokens. settings.json
//    `env` is applied at session start and wins over a user-level default; UKit never
//    writes DISABLE_AUTO_COMPACT and keeps autoCompactEnabled:true.
//  - omp: compaction.thresholdTokens is a fixed token limit that overrides thresholdPercent
//    when > 0 (omp v18.8.9); project .omp/config.yml takes precedence over ~/.omp. 170000
//    sits inside the band with headroom for omp's mid-turn compaction.
// Both are clamped to the declared model window (host-env rendering ONLY - the tiers above
// are never lowered by contextWindowTokens). Legacy autoCompactWindowRatio still applies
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
const GATEWAY_WINDOW_FLOOR = 100_000;
// CLAUDE_CODE_AUTO_COMPACT_WINDOW takes no more than this.
const HOST_WINDOW_CEILING = 1_000_000;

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
  const gatewayCap = gatewayLimit > 0 ? Math.max(GATEWAY_WINDOW_FLOOR, gatewayLimit - GATEWAY_HEADROOM_TOKENS) : Infinity;
  const autoCompactWindow = Math.min(hostRaw, contextWindowTokens, stopTokens - 1, gatewayCap, HOST_WINDOW_CEILING);
  const ompCompactionThresholdTokens = Math.min(
    positiveInteger(source.ompCompactionThresholdTokens, EMERGENCY_BUDGET.ompCompactionThresholdTokens),
    autoCompactWindow,
  );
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
// version shipped and an update kept do not count as the owner's.
export function deriveHostBudget(compact) {
  return deriveCompactBudget(withoutShippedPins(compact));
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
