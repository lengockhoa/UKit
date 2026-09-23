import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

import { parseSections, PREAMBLE_KEY } from '../../../src/render/instructionRenderer.js';

// Semantic parity helpers for DOC-103 (TASK-006). Shared by
// contextDocsParity.test.js (committed-state assertions) and
// instructionRender.test.js (mutation assertions) so both speak the same
// report shape: { missing: [{target,id}], duplicate: [{target,id,count}] }.

// `<!-- RULE: ID -->` or `<!-- RULES: ID1 ID2 ... -->` — a single comment may
// carry several IDs (e.g. `<!-- RULES: CTX-01 … CTX-10 -->`).
const RULE_MARKER_RE = /<!--\s*RULES?:\s*([A-Z0-9][A-Z0-9-]*(?:\s+[A-Z0-9][A-Z0-9-]*)*)\s*-->/g;

/** → Map<ruleId, occurrenceCount> for one rendered artifact's content. */
export function markerCounts(content) {
  const counts = new Map();
  for (const m of content.matchAll(RULE_MARKER_RE)) {
    for (const id of m[1].trim().split(/\s+/)) {
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  return counts;
}

/**
 * → { missing: [{target,id}], duplicate: [{target,id,count}] }.
 * For every rule whose `marker_in` names `target`, the ID must occur exactly
 * once inside `<!-- RULE… -->` markers in that artifact's content.
 * `rules` = manifests/instructionRules.yaml `rules` array;
 * `contentsByTarget` = Map or plain object {target: content}.
 */
export function ruleCoverageReport(rules, contentsByTarget) {
  const get = (t) => (contentsByTarget instanceof Map ? contentsByTarget.get(t) : contentsByTarget[t]);
  const missing = [];
  const duplicate = [];
  // DOC-203: a marker_in target absent from the contents map is a coverage
  // hole, not a silent skip — it surfaces in `missingTargets` (fail-closed).
  const missingTargets = [];
  const targets = [...new Set(rules.flatMap((r) => r.marker_in || []))];
  for (const target of targets) {
    const content = get(target);
    if (typeof content !== 'string') {
      missingTargets.push(target);
      continue;
    }
    const counts = markerCounts(content);
    for (const rule of rules) {
      if (!(rule.marker_in || []).includes(target)) continue;
      const n = counts.get(rule.id) || 0;
      if (n === 0) missing.push({ target, id: rule.id });
      else if (n > 1) duplicate.push({ target, id: rule.id, count: n });
    }
  }
  return { missing, duplicate, missingTargets };
}

// DOC-302 (FR-004): path-scoped rule matcher. Local glob engine — no deps.
// Pattern semantics over repo-relative `/`-separated paths:
//   `**` = any depth (zero or more whole segments)
//   `*`  = any run inside one segment (never crosses `/`)
//   `?`  = exactly one non-`/` character
const GLOB_SEGMENT_RE_CHARS = /[.+^${}()|[\]\\]/g;

function globSegmentToRe(seg) {
  return seg
    .replace(GLOB_SEGMENT_RE_CHARS, '\\$&')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]');
}

/** → RegExp matching `relPath` against a repo-relative glob `pattern`. */
function globToRegExp(pattern) {
  const segs = String(pattern).split('/');
  let re = '^';
  let pendingSlash = false; // a `/` separator is owed before the next segment
  segs.forEach((seg, i) => {
    const isLast = i === segs.length - 1;
    if (seg === '**') {
      if (pendingSlash) {
        // `a/**` or `a/**/b`: zero or more `/seg` groups; following
        // segments still owe their own `/`.
        re += '(?:/[^/]+)*';
      } else if (isLast) {
        // pattern is exactly `**` (or trailing after a `**/`): match all
        re += '.*';
      } else {
        // leading `**/x`: zero or more `seg/` groups — zero groups means the
        // next segment starts at position 0, so no `/` is owed after it.
        re += '(?:[^/]+/)*';
      }
      return;
    }
    re += (pendingSlash ? '/' : '') + globSegmentToRe(seg);
    pendingSlash = true;
  });
  return new RegExp(re + '$');
}

/**
 * → true when repo-relative `relPath` (`/`-separated) matches glob `pattern`.
 * matchPathScope('docs/AI_HANDOFF/**', 'docs/AI_HANDOFF/tasks/TASK-1.md') → true
 */
export function matchPathScope(pattern, relPath) {
  if (typeof pattern !== 'string' || typeof relPath !== 'string') return false;
  return globToRegExp(pattern).test(relPath);
}

/**
 * → rules from `rules` whose `paths` list has ≥1 pattern matching `relPath`.
 * Rules without `paths` are file-scoped (marker_in) and are NEVER returned —
 * path scoping is opt-in per rule.
 */
export function rulesForPath(rules, relPath) {
  return (rules || []).filter(
    (r) => Array.isArray(r.paths) && r.paths.some((p) => matchPathScope(p, relPath)),
  );
}

/** → parsed manifests/instructionRules.yaml `rules` array. */
export function loadInstructionRules(repoRoot) {
  const manifest = YAML.parse(
    fs.readFileSync(path.join(repoRoot, 'manifests/instructionRules.yaml'), 'utf8'),
  );
  return manifest.rules;
}

/**
 * → ordered array of `## ` headings declared by an overlay source file
 * (e.g. 'agents' → template_project/instructions/overlays/agents.md). The reserved
 * preamble key is excluded — overlays declare sections, not preamble.
 */
export function overlayHeadingSet(repoRoot, overlayName) {
  const text = fs.readFileSync(
    path.join(repoRoot, `template_project/instructions/overlays/${overlayName}.md`),
    'utf8',
  );
  return [...parseSections(text).keys()].filter((h) => h !== PREAMBLE_KEY);
}

/**
 * → [{target, needle}] for every forbidden string found in a rendered output.
 * Used for the repo-only-content boundary (SPEC FR-008d / FR-009-iv).
 * `contentsByTarget` = Map or plain object; `forbidden` = string[].
 */
export function forbiddenContentViolations(contentsByTarget, forbidden) {
  const entries =
    contentsByTarget instanceof Map ? contentsByTarget.entries() : Object.entries(contentsByTarget);
  const violations = [];
  for (const [target, content] of entries) {
    if (typeof content !== 'string') continue;
    for (const needle of forbidden) {
      if (content.includes(needle)) violations.push({ target, needle });
    }
  }
  return violations;
}
