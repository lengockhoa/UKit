import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The shipped compact.tokenThreshold / compact.hardCapTokens / compact.autoCompactWindowRatio
// trio is the ONLY place the context budget is written down. Every other number — the
// code-side defaults, CLAUDE_CODE_AUTO_COMPACT_WINDOW in .claude/settings.json, and
// compaction.thresholdTokens in .omp/config.yml — is read or derived from here, so retuning
// UKit for a different model context window is a three-number edit in
// template_project/ukit/storage/config.json and nothing else.
const SHIPPED_CONFIG_URL = new URL('../../../template_project/ukit/storage/config.json', import.meta.url);

// Only reachable if the package ships without its own templates. Deliberately conservative:
// a 200k model survives these, a 1M model merely compacts earlier than it had to.
const EMERGENCY_BUDGET = {
  tokenThreshold: 50_000,
  hardCapTokens: 160_000,
  autoCompactWindowRatio: 0.7,
};

// Auto-compact must land strictly below hardCapTokens so the client heals itself before
// context-hardcap-gate starts refusing Edit/Write/Bash; a ratio >= 1 would invert that and is
// treated as a typo rather than honoured.
export function deriveAutoCompactWindow(hardCapTokens, ratio) {
  const safeRatio = Number.isFinite(ratio) && ratio > 0 && ratio < 1
    ? ratio
    : EMERGENCY_BUDGET.autoCompactWindowRatio;
  return Math.round(hardCapTokens * safeRatio);
}

// A malformed hard cap must fall back to a safe ceiling, never collapse to a
// non-positive or fractional cap that would brick every Edit/Write/Bash call or
// invert the autoCompactWindow < hardCapTokens invariant — same operator
// contract as positiveInteger() in compact/threshold.js.
function positiveInteger(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0
    ? value
    : fallback;
}

// Pure normalization of a raw `compact` config object into the budget triple.
// Exported so the fallback rules are testable without touching the shipped file.
export function deriveCompactBudget(compact = {}) {
  const source = compact && typeof compact === 'object' ? compact : {};
  const tokenThreshold = Number.isFinite(source.tokenThreshold)
    ? source.tokenThreshold
    : EMERGENCY_BUDGET.tokenThreshold;
  const hardCapTokens = positiveInteger(source.hardCapTokens, EMERGENCY_BUDGET.hardCapTokens);
  return {
    tokenThreshold,
    hardCapTokens,
    autoCompactWindow: deriveAutoCompactWindow(hardCapTokens, source.autoCompactWindowRatio),
  };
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
