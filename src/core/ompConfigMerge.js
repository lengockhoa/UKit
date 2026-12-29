import YAML from 'yaml';
import { namedKeys } from './ompOwnerText.js';

// TASK-010 / SPEC §5.2 + §7 (FR-006): semantic, comment-safe migration merge for
// `.omp/config.yml`. Operates on the rendered template TEXT with surgical splices
// so the template's load-bearing comments survive — a full YAML round-trip
// (parse + stringify) would drop every comment.

export const PRESERVED_MARKER = '# Preserved by UKit unattended migration (C35):';

const OMP_CONFIG_SUFFIX = '.omp/config.yml';

export function isOmpConfigTarget(targetPath) {
  return typeof targetPath === 'string' && targetPath.replace(/\\/g, '/').endsWith(OMP_CONFIG_SUFFIX);
}

function emptyReport() {
  return {
    migrated: false,
    legacyApprovalMode: null,
    strippedPromptApprovals: [],
    coercedPromptPatterns: [],
    preservedModelRoles: false,
    addedModelRoleKeys: [],
    preservedCompactionKeys: [],
    migratedCompactionKeys: [],
    preservedTopLevelKeys: [],
    preservedPatterns: [],
    // TASK-002 / FR-002 — every `{{token}}` left in the merged output. A token
    // survives when renderTemplateString could not resolve it (unknown variable)
    // or when it was spliced in verbatim from the existing file. The merge never
    // fabricates a value; it reports the token so install can warn.
    unresolvedTokens: [],
    parseError: null,
  };
}

const UNRESOLVED_TOKEN_PATTERN = /\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g;

function recordUnresolvedTokens(text, report) {
  for (const match of text.matchAll(UNRESOLVED_TOKEN_PATTERN)) {
    if (!report.unresolvedTokens.includes(match[1])) {
      report.unresolvedTokens.push(match[1]);
    }
  }
}

// Extract a top-level scalar map's value span: the `key:` line plus following
// lines that are indented or blank. Stops before the next non-indented,
// non-blank line — comments preceding the next top-level key stay with it.
function extractScalarMapSpan(lines, key) {
  const start = lines.findIndex((line) => new RegExp(`^${key}:\\s*$`).test(line) || new RegExp(`^${key}:\\s`).test(line));
  if (start === -1) return null;
  let end = start + 1;
  while (end < lines.length) {
    const line = lines[end];
    if (line.trim() === '' || /^\s/.test(line)) {
      end += 1;
    } else {
      break;
    }
  }
  // Trim trailing blank lines out of the span — they belong to the gap before
  // the next key, not to this block.
  let blockEnd = end;
  while (blockEnd > start + 1 && lines[blockEnd - 1].trim() === '') {
    blockEnd -= 1;
  }
  return { start, end: blockEnd, lines: lines.slice(start, blockEnd) };
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Indent every line of a YAML fragment by `indent` spaces.
function indentFragment(fragment, indent) {
  const pad = ' '.repeat(indent);
  return fragment
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => pad + line);
}

export function mergeOmpConfig(existingText, renderedText) {
  const report = emptyReport();

  let existing;
  try {
    existing = YAML.parse(existingText);
  } catch (error) {
    report.parseError = error?.message ?? String(error);
    recordUnresolvedTokens(renderedText, report);
    return { text: renderedText, report };
  }
  if (!isPlainObject(existing)) {
    report.parseError = 'existing .omp/config.yml did not parse to a mapping';
    recordUnresolvedTokens(renderedText, report);
    return { text: renderedText, report };
  }
  // The merge rewrites sections from parsed data, where `1` and `"1"` are one key: one value would be lost.
  if (!namedKeys(existingText)) {
    report.parseError = 'two keys read as the same name (such as `1` and `"1"`), or a list or map is used as a key';
    recordUnresolvedTokens(renderedText, report);
    return { text: renderedText, report };
  }

  let rendered;
  try {
    rendered = YAML.parse(renderedText);
  } catch (error) {
    // A broken template is not a migration problem — surface it as parseError so
    // the caller falls back to plain overwrite rather than crashing install.
    report.parseError = `rendered template failed to parse: ${error?.message ?? error}`;
    recordUnresolvedTokens(renderedText, report);
    return { text: renderedText, report };
  }

  const existingTools = isPlainObject(existing.tools) ? existing.tools : {};
  const existingApproval = isPlainObject(existingTools.approval) ? existingTools.approval : {};
  const renderedApproval = isPlainObject(rendered?.tools?.approval) ? rendered.tools.approval : {};

  report.legacyApprovalMode = typeof existingTools.approvalMode === 'string'
    ? existingTools.approvalMode
    : null;

  // §7.2 — user-defined tools.approval.<k> keys absent from the canonical map:
  // preserved only when allow|deny; every `prompt` value (canonical or custom)
  // is recorded in strippedPromptApprovals.
  const extraApprovalEntries = [];
  for (const [key, value] of Object.entries(existingApproval)) {
    if (value === 'prompt') {
      report.strippedPromptApprovals.push(key);
      continue;
    }
    if (!(key in renderedApproval) && (value === 'allow' || value === 'deny')) {
      extraApprovalEntries.push([key, value]);
    }
  }

  // §7.4 — bash.patterns union: existing-only entries (dedupe by match) appended
  // before the trailing `- match: "*"` allow; `prompt` re-emitted as `allow`.
  // Under rendered yolo a `deny` is a silent hard block, so coercing prompt→deny
  // would only ADD false bricks (worst case a legacy `*` pattern denying all
  // bash) without adding real safety — the canonical deny set + block-dangerous
  // hook still gate destructive commands. prompt→allow is behavior-identical
  // to the trailing `*` allow and stays honest about what yolo can run.
  const existingPatterns = Array.isArray(existing?.bash?.patterns) ? existing.bash.patterns : [];
  const renderedPatterns = Array.isArray(rendered?.bash?.patterns) ? rendered.bash.patterns : [];
  const renderedMatches = new Set(renderedPatterns.map((p) => p?.match));
  const extraPatterns = [];
  for (const pattern of existingPatterns) {
    if (!isPlainObject(pattern) || typeof pattern.match !== 'string') continue;
    if (renderedMatches.has(pattern.match)) continue;
    let approval = pattern.approval;
    if (approval === 'prompt' || approval === 'ask') {
      approval = 'allow';
      report.coercedPromptPatterns.push(pattern.match);
    }
    extraPatterns.push({ ...pattern, approval });
    report.preservedPatterns.push(pattern.match);
  }

  // §7.6 — extra top-level keys absent from the rendered template.
  const extraTopLevel = {};
  if (isPlainObject(rendered)) {
    for (const [key, value] of Object.entries(existing)) {
      if (!(key in rendered)) {
        extraTopLevel[key] = value;
        report.preservedTopLevelKeys.push(key);
      }
    }
  }

  const lines = renderedText.split('\n');

  // §7.3 / FR-004 — modelRoles per-key union: existing entries win verbatim,
  // rendered keys absent from existing are appended (rendered order) so new
  // template roles (e.g. smol/default/slow) reach pre-existing installs while
  // user-owned roles and overrides survive. The block is regenerated via
  // YAML.stringify under `modelRoles:`; rendered header comments above the
  // `modelRoles:` line are untouched. Known limitation: comments *inside* the
  // existing modelRoles block are dropped — values are preserved, comment
  // text is not (SPEC §10).
  const renderedRoles = extractScalarMapSpan(lines, 'modelRoles');
  if (renderedRoles && isPlainObject(existing.modelRoles)) {
    const merged = { ...existing.modelRoles };
    const renderedMap = isPlainObject(rendered?.modelRoles) ? rendered.modelRoles : {};
    for (const [key, value] of Object.entries(renderedMap)) {
      if (!(key in merged)) {
        merged[key] = value;
        report.addedModelRoleKeys.push(key);
      }
    }
    // Skip regeneration when existing contributed nothing the rendered block
    // doesn't already state — identical keys and values means the rendered
    // block (interior comments included) already IS the merged result.
    // Regenerating here would byte-shift installs whose file matches the
    // template and break install idempotency.
    const renderedKeys = Object.keys(renderedMap);
    const mergedKeys = Object.keys(merged);
    const identicalToRendered =
      mergedKeys.length === renderedKeys.length &&
      mergedKeys.every((k) => k in renderedMap && merged[k] === renderedMap[k]);
    if (!identicalToRendered) {
      const fragment = YAML.stringify(merged, { indent: 2 })
        .trimEnd()
        .split('\n')
        .map((line) => `  ${line}`);
      lines.splice(renderedRoles.start, renderedRoles.end - renderedRoles.start, 'modelRoles:', ...fragment);
      report.preservedModelRoles = true;
    }
  }

  // compaction per-key union: existing keys always win (user overrides, thresholdPercent,
  // unknown keys). The legacy 350000 migration needs ownership proof and lives in
  // ompProjectConfig.js (applied before this merge). Absent keys come from the defaults.
  const renderedCompaction = extractScalarMapSpan(lines, 'compaction');
  if (renderedCompaction && isPlainObject(existing.compaction) && isPlainObject(rendered?.compaction)) {
    const merged = { ...rendered.compaction };
    for (const [key, value] of Object.entries(existing.compaction)) {
      // A non-scalar/unresolved-token value is never a deliberate user choice.
      if (value !== null && typeof value === 'object' && key in merged) continue;
      merged[key] = value;
      if (key in rendered.compaction && value !== rendered.compaction[key]) {
        report.preservedCompactionKeys.push(key);
      }
    }
    const renderedKeys = Object.keys(rendered.compaction);
    const mergedKeys = Object.keys(merged);
    const identical = mergedKeys.length === renderedKeys.length
      && mergedKeys.every((k) => merged[k] === rendered.compaction[k]);
    if (!identical) {
      const fragment = YAML.stringify(merged, { indent: 2 })
        .trimEnd()
        .split('\n')
        .map((line) => `  ${line}`);
      lines.splice(renderedCompaction.start, renderedCompaction.end - renderedCompaction.start, 'compaction:', ...fragment);
    }
  }

  // task per-key union: the only UKit-shipped task key is the per-agent compaction override
  // map. User task keys (effort, isolation, …) and user-set agent entries win verbatim;
  // agents UKit ships but the file lacks are added. A non-map user `task` value is kept.
  const renderedTask = extractScalarMapSpan(lines, 'task');
  if (renderedTask && isPlainObject(rendered?.task) && existing.task !== undefined) {
    const baseTask = rendered.task;
    const userTask = existing.task === null ? {} : existing.task;
    let merged;
    if (isPlainObject(userTask)) {
      merged = { ...userTask };
      for (const k of Object.keys(baseTask)) if (!(k in merged)) merged[k] = baseTask[k];
      const userOverrides = userTask.agentCompactionThresholdOverrides;
      if (userOverrides !== undefined) {
        merged.agentCompactionThresholdOverrides = isPlainObject(userOverrides)
          ? { ...userOverrides, ...Object.fromEntries(Object.entries(baseTask.agentCompactionThresholdOverrides ?? {}).filter(([k]) => !(k in userOverrides))) }
          : userOverrides === null
            ? { ...(baseTask.agentCompactionThresholdOverrides ?? {}) }
            : userOverrides;
      }
    } else {
      merged = userTask;
    }
    if (JSON.stringify(merged) !== JSON.stringify(baseTask)) {
      const fragment = YAML.stringify(merged, { indent: 2 })
        .trimEnd()
        .split('\n')
        .map((line) => `  ${line}`);
      lines.splice(renderedTask.start, renderedTask.end - renderedTask.start, 'task:', ...fragment);
    }
  }

  // §7.2 splice — append preserved allow/deny keys to the rendered
  // tools.approval map (before the first line that leaves the map's indent).
  if (extraApprovalEntries.length > 0) {
    const approvalStart = lines.findIndex((line) => /^\s+approval:\s*$/.test(line));
    if (approvalStart !== -1) {
      const baseIndent = lines[approvalStart].match(/^\s*/)[0].length;
      let insertAt = approvalStart + 1;
      while (insertAt < lines.length) {
        const line = lines[insertAt];
        if (line.trim() === '') {
          insertAt += 1;
          continue;
        }
        const indent = line.match(/^\s*/)[0].length;
        if (indent <= baseIndent) break;
        insertAt += 1;
      }
      const fragment = extraApprovalEntries.map(([k, v]) => `${' '.repeat(baseIndent + 2)}${YAML.stringify({ [k]: v }).trimEnd()}`);
      lines.splice(insertAt, 0, ...fragment);
    }
  }

  // §7.4 splice — insert preserved patterns before the trailing `- match: "*"`
  // allow (or at the end of the patterns list if no wildcard exists).
  if (extraPatterns.length > 0) {
    // YAML.stringify emits sequence items at column 0; preserve each line's
    // relative indentation and shift the whole fragment to the list's indent.
    const rawFragment = YAML.stringify(extraPatterns).trimEnd().split('\n');
    const wildcardIdx = lines.findIndex((line) => /- match: ["']?\*["']?\s*$/.test(line));
    if (wildcardIdx !== -1) {
      const itemIndent = lines[wildcardIdx].match(/^\s*/)[0].length;
      lines.splice(wildcardIdx, 0, ...rawFragment.map((line) => ' '.repeat(itemIndent) + line));
    } else {
      const patternsStart = lines.findIndex((line) => /^\s+patterns:\s*$/.test(line));
      if (patternsStart !== -1) {
        const baseIndent = lines[patternsStart].match(/^\s*/)[0].length;
        let insertAt = patternsStart + 1;
        while (insertAt < lines.length) {
          const line = lines[insertAt];
          if (line.trim() === '') {
            insertAt += 1;
            continue;
          }
          const indent = line.match(/^\s*/)[0].length;
          if (indent <= baseIndent) break;
          insertAt += 1;
        }
        const itemIndent = baseIndent + 2;
        lines.splice(insertAt, 0, ...rawFragment.map((line) => ' '.repeat(itemIndent) + line));
      }
    }
  }

  // The owner's own entries inside a section UKit also ships.
  for (const section of ['tools', 'bash', 'memory']) {
    if (!isPlainObject(existing[section]) || !isPlainObject(rendered?.[section])) continue;
    const extra = Object.entries(existing[section]).filter(([key]) => !(key in rendered[section]));
    const span = extra.length > 0 ? extractScalarMapSpan(lines, section) : null;
    if (!span) continue;
    let end = span.end;
    while (end > span.start + 1 && lines[end - 1].trim() === '') end -= 1;
    lines.splice(end, 0, ...YAML.stringify(Object.fromEntries(extra)).trimEnd().split('\n').map((line) => line && `  ${line}`));
  }

  // §7.6 splice — append extra top-level keys under the preserved marker.
  if (report.preservedTopLevelKeys.length > 0) {
    const fragment = YAML.stringify(extraTopLevel).trimEnd().split('\n');
    let end = lines.length;
    while (end > 0 && lines[end - 1].trim() === '') end -= 1;
    lines.splice(end, lines.length - end, '', PRESERVED_MARKER, ...fragment, '');
  }

  const text = lines.join('\n');
  recordUnresolvedTokens(text, report);
  // "migrated" = the merge changed anything relative to what is on disk —
  // includes the approval-surface rewrite itself (legacy approvalMode, prompt
  // values) even when no user region needed splicing.
  report.migrated = text !== existingText;

  return { text, report };
}
