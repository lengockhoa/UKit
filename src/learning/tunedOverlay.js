// tunedOverlay.js — auto-applied tuning overlay (learning.tuning.applyMode 'auto').
//
// The self-improve cycle writes clamped one-step tuning changes to
// `.ukit/storage/learning/tuned.json`; runtime config readers merge the
// overlay over the project config. The file lives outside the install-managed
// `config.json`, so a reinstall never erases learned values, and deleting the
// file (or setting applyMode 'manual'|'off') is a complete rollback.
//
// Contract:
//   * Only TUNABLE_KEYS are honored; every value is clamped to its bounds on
//     read, so a hand-edited or corrupt overlay can never push a key outside
//     the range the tuner itself is allowed to reach.
//   * Never throws: missing/corrupt overlay → no overrides.
//   * Merge point: inspectRuntimeConfig (src/core/runtimeConfig.js) applies
//     the overlay after the user+project merge, before defaults/validation.

import fs from 'node:fs/promises';
import path from 'node:path';

export const TUNED_REL = path.join('.ukit', 'storage', 'learning', 'tuned.json');
export const TUNED_VERSION = 1;

export const TUNABLE_KEYS = Object.freeze({
  'codeIntel.retriever.weights.exact': { min: 0.1, max: 2.0 },
  'codeIntel.retriever.weights.symbol': { min: 0.1, max: 2.0 },
  'codeIntel.retriever.weights.bm25': { min: 0.1, max: 2.0 },
  'codeIntel.retriever.weights.semantic': { min: 0.1, max: 2.0 },
  'codeIntel.retriever.weights.vector': { min: 0.1, max: 2.0 },
  'orchestration.escalation.debugLoopThreshold': { min: 1, max: 5, integer: true },
});

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

export function clampTunable(key, value) {
  const spec = Object.hasOwn(TUNABLE_KEYS, key) ? TUNABLE_KEYS[key] : null;
  if (!spec || typeof value !== 'number' || !Number.isFinite(value)) return null;
  const clamped = Math.min(spec.max, Math.max(spec.min, value));
  return spec.integer ? Math.round(clamped) : Math.round(clamped * 100) / 100;
}

export function sanitizeOverrides(raw) {
  const out = {};
  if (!isPlainObject(raw)) return out;
  for (const [key, value] of Object.entries(raw)) {
    const clamped = clampTunable(key, value);
    if (clamped !== null) out[key] = clamped;
  }
  return out;
}

export async function readTunedDocument(projectRoot) {
  try {
    const doc = JSON.parse(await fs.readFile(path.join(projectRoot, TUNED_REL), 'utf8'));
    if (!isPlainObject(doc)) return null;
    return {
      version: TUNED_VERSION,
      overrides: sanitizeOverrides(doc.overrides),
      lastAppliedAt: isPlainObject(doc.lastAppliedAt) ? doc.lastAppliedAt : {},
      history: Array.isArray(doc.history) ? doc.history.slice(-50) : [],
    };
  } catch {
    return null;
  }
}

export async function writeTunedDocument(projectRoot, doc) {
  const filePath = path.join(projectRoot, TUNED_REL);
  const tmp = `${filePath}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
  try {
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(tmp, `${JSON.stringify({ ...doc, version: TUNED_VERSION }, null, 2)}\n`);
    await fs.rename(tmp, filePath);
    return true;
  } catch {
    await fs.rm(tmp, { force: true }).catch(() => {});
    return false;
  }
}

// Resolves the effective apply mode from raw (pre-default) config objects:
// absent → 'auto' (the shipped default). When the user-level layer is passed,
// the more restrictive mode wins so a user opt-out ('manual'|'off'|disabled)
// can never be overridden back to auto-apply by project config.
const APPLY_MODE_RANK = { off: 0, manual: 1, auto: 2 };
export function resolveApplyMode(rawConfig, userConfig) {
  const tuning = rawConfig?.learning?.tuning;
  const enabled = tuning?.enabled !== false
    && (!userConfig || userConfig?.learning?.tuning?.enabled !== false);
  if (!enabled) return 'off';
  const modeOf = (cfg) => {
    const mode = cfg?.learning?.tuning?.applyMode;
    return mode === 'manual' || mode === 'off' || mode === 'auto' ? mode : 'auto';
  };
  const mode = modeOf(rawConfig);
  if (userConfig === undefined) return mode;
  const userMode = modeOf(userConfig);
  return APPLY_MODE_RANK[userMode] < APPLY_MODE_RANK[mode] ? userMode : mode;
}

// Returns a copy of `config` with `overrides` set at their dotted paths.
export function applyOverrides(config, overrides) {
  if (!isPlainObject(overrides) || Object.keys(overrides).length === 0) return config;
  const next = structuredClone(isPlainObject(config) ? config : {});
  for (const [key, value] of Object.entries(overrides)) {
    const parts = key.split('.');
    // A tuned document is plain disk JSON: a dotted key such as "__proto__.x" would
    // otherwise write onto Object.prototype and poison every object in the process.
    if (parts.some((part) => part === '__proto__' || part === 'constructor' || part === 'prototype')) continue;
    let node = next;
    for (const part of parts.slice(0, -1)) {
      if (!isPlainObject(node[part])) node[part] = {};
      node = node[part];
    }
    node[parts[parts.length - 1]] = value;
  }
  return next;
}

// Merge helper for config readers: overlay applies only in 'auto' mode.
export async function mergeTunedOverlay(projectRoot, rawConfig) {
  if (resolveApplyMode(rawConfig) !== 'auto') return rawConfig;
  const doc = await readTunedDocument(projectRoot);
  return doc ? applyOverrides(rawConfig, doc.overrides) : rawConfig;
}
