import { buildDefaultRuntimeConfig, validateRuntimeConfig } from './runtimeConfig.js';

// U2: ownership-based migration for `.ukit/storage/config.json`.
//
//   Template-owned (always the new release's value): `version`, `agent`, `_help`
//     (documentation block) and every key listed in REMOVED_KEYS (dropped on migration).
//   Security-reset (never carried over silently, reported instead): SECURITY_RESET_KEYS —
//     an unsafe opt-in must be re-confirmed after an upgrade; the new default applies.
//   User-owned (existing value wins): every other key the user already has — model routing
//     (`modelRoles`, `router`, `subagents.*`), `autonomy`, `orchestration.permissionMode`,
//     thresholds, arrays, and unknown keys (kept verbatim).
//   Template-filled: keys the user does not have take the new default (so new features get
//     their defaults, and a partial/old config is upgraded without losing user values).
//
// If the merged result fails validateRuntimeConfig, the merge refuses to guess: the existing
// file is left untouched and the report says why. An unparseable (corrupt) existing file is
// replaced by the rendered template (applyPlan takes a timestamped backup first).

export const TEMPLATE_OWNED_KEYS = Object.freeze(['version', 'agent', '_help']);
export const SECURITY_RESET_KEYS = Object.freeze(['orchestration.allowUnsafeEval']);
export const REMOVED_KEYS = Object.freeze([]);

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function getPath(obj, dotted) {
  return dotted.split('.').reduce((acc, k) => (isPlainObject(acc) ? acc[k] : undefined), obj);
}

function deletePath(obj, dotted) {
  const parts = dotted.split('.');
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (!isPlainObject(cur[parts[i]])) return;
    cur = cur[parts[i]];
  }
  delete cur[parts[parts.length - 1]];
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (isPlainObject(value)) {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonicalize(value[k])]));
  }
  return value;
}

function mergeOwned(template, existing) {
  const merged = {};
  for (const key of Object.keys(template)) {
    if (!BLOCKED_KEYS.has(key)) merged[key] = template[key];
  }
  for (const [key, userValue] of Object.entries(existing)) {
    if (BLOCKED_KEYS.has(key)) continue;
    if (!(key in template)) {
      merged[key] = userValue;
    } else if (isPlainObject(template[key]) && isPlainObject(userValue)) {
      merged[key] = mergeOwned(template[key], userValue);
    } else {
      merged[key] = userValue;
    }
  }
  return merged;
}

export function mergeRuntimeConfigText(existingText, renderedText) {
  const report = { merged: false, fallback: null, resetSecurityKeys: [], removedKeys: [] };
  let existing;
  let rendered;
  try {
    rendered = JSON.parse(renderedText);
  } catch {
    report.fallback = 'rendered-template-unparseable';
    return { text: renderedText, changed: renderedText !== existingText, report };
  }
  try {
    existing = JSON.parse(existingText.replace(/^\uFEFF/, ''));
  } catch {
    report.fallback = 'existing-unparseable';
    return { text: renderedText, changed: true, report };
  }
  if (!isPlainObject(existing) || !isPlainObject(rendered)) {
    report.fallback = 'not-an-object';
    return { text: renderedText, changed: true, report };
  }

  const merged = mergeOwned(rendered, existing);
  for (const key of TEMPLATE_OWNED_KEYS) {
    if (key in rendered) merged[key] = rendered[key];
    else delete merged[key];
  }
  for (const dotted of REMOVED_KEYS) {
    if (getPath(existing, dotted) !== undefined) report.removedKeys.push(dotted);
    deletePath(merged, dotted);
  }
  for (const dotted of SECURITY_RESET_KEYS) {
    const before = getPath(merged, dotted);
    const fallback = getPath(rendered, dotted);
    if (before !== fallback) {
      report.resetSecurityKeys.push(dotted);
      const parts = dotted.split('.');
      let cur = merged;
      for (let i = 0; i < parts.length - 1; i += 1) {
        if (!isPlainObject(cur[parts[i]])) cur[parts[i]] = {};
        cur = cur[parts[i]];
      }
      if (fallback === undefined) delete cur[parts[parts.length - 1]];
      else cur[parts[parts.length - 1]] = fallback;
    }
  }

  // The runtime loader validates the file layered over built-in defaults, so do the same.
  const validation = validateRuntimeConfig(mergeOwned(buildDefaultRuntimeConfig(), merged));
  if (!validation.valid) {
    // Never discard the user's customisations on a guess: leave the file untouched and
    // report why. `ukit doctor` surfaces the invalid value; the user's file stays intact.
    report.fallback = `merged-config-invalid (file left untouched): ${validation.errors.slice(0, 3).join('; ')}`;
    return { text: existingText, changed: false, report };
  }

  report.merged = true;
  const changed = JSON.stringify(canonicalize(merged)) !== JSON.stringify(canonicalize(existing));
  return { text: `${JSON.stringify(merged, null, 2)}\n`, changed, report };
}
