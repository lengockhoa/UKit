// Pure checker for the executor milestone protocol.
//
// A TASK-xxx.md that carries an `## Executor Report` must also carry a `## Progress` section.
// Each `## Progress` entry uses a fixed format:
//
//   - <ISO-8601 timestamp> · milestone: <name> · last-green: <what passed> · files: <paths> · drift: none|<reason>
//
// Rules implemented here (canonical wording for the planner/executor contract):
//
//   1. A task carrying an Executor Report must have ≥1 `## Progress` entry.
//      Violation type: 'no-progress'.
//
//   2. The newest entry (max parsed timestamp, not last line) must be within
//      `2 × milestoneIntervalMin` of `now`. The boundary is INCLUSIVE at exactly
//      `2 × milestoneIntervalMin` old (still OK) and EXCLUSIVE one minute past
//      (stale). "Strictly beyond" the boundary is stale.
//      Violation type: 'stale-milestone'.
//
//   3. Every `files:` path in an entry must appear under `## Target Files`
//      unless that entry's `drift:` field carries a non-`none` reason.
//      Violation type: 'undeclared-drift'.
//
//   4. Entries with unparseable timestamps are reported as 'malformed-entry'
//      and never throw.
//
// The module is intentionally tiny and pure: no fs, no Date.now() side effects.
// `now` defaults to Date.now() so call sites that want determinism (tests,
// future watchdog integration) can inject a fixed timestamp.

const PROGRESS_HEADING = /^##\s+Progress\s*$/m;
const PROGRESS_HEADING_GLOBAL = /^##\s+Progress\s*$/gm;
const REPORT_HEADING = /^##\s+Executor Report\s*$/m;
const TARGET_HEADING = /^##\s+Target Files\s*$/m;
const ENTRY_RE = /^-\s+(\S+)\s+·\s+milestone:\s*([^·]*)·\s+last-green:\s*([^·]*)·\s+files:\s*([^·]*)·\s+drift:\s*(.*)$/;

function parseEntry(line) {
  const m = ENTRY_RE.exec(line);
  if (!m) return null;
  const [, ts, milestone, lastGreen, filesField, drift] = m;
  const files = filesField
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const tsNum = Date.parse(ts);
  if (Number.isNaN(tsNum)) {
    return { ok: false, raw: line };
  }
  return {
    ok: true,
    timestamp: tsNum,
    milestone: milestone.trim(),
    lastGreen: lastGreen.trim(),
    files,
    drift: drift.trim(),
  };
}

function sliceSection(markdown, headingRe) {
  const match = headingRe.exec(markdown);
  if (!match) return null;
  const start = match.index + match[0].length;
  const rest = markdown.slice(start);
  // Section ends at the next `## ` heading or EOF.
  const nextHeading = /\n##\s+/.exec(rest);
  const end = nextHeading ? start + nextHeading.index : markdown.length;
  return markdown.slice(start, end);
}

// Target-file entries may carry brace alternation (`src/core/{a,b}.js`) or glob
// stars (`src/core/compact/*.js`) — planners write both. Expand them so a
// progress entry naming a covered file is not a false undeclared-drift.
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function targetPatternToRegExp(pattern) {
  // `{a,b}` → alternation; `**` → any path; `*` → any non-separator run.
  let source = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        source += '.*';
        i += 1;
      } else {
        source += '[^/]*';
      }
    } else if (ch === '{') {
      const close = pattern.indexOf('}', i + 1);
      if (close === -1) {
        source += '\\{';
      } else {
        source += `(?:${pattern.slice(i + 1, close).split(',').map(escapeRegExp).join('|')})`;
        i = close;
      }
    } else {
      source += escapeRegExp(ch);
    }
  }
  return new RegExp(`^${source}$`);
}

function collectTargetFiles(markdown) {
  const section = sliceSection(markdown, TARGET_HEADING);
  const files = new Set();
  const patterns = [];
  if (section) {
    for (const line of section.split('\n')) {
      // Lines look like "- `path/to/file.js` — what changes"
      const m = /^\s*-\s+`?([^`\s]+(?:\.[^`\s]+)?)`?/.exec(line);
      if (!m) continue;
      const target = m[1];
      if (/[{*]/.test(target)) patterns.push(targetPatternToRegExp(target));
      else files.add(target);
    }
  }
  return {
    has(file) {
      return files.has(file) || patterns.some((re) => re.test(file));
    },
  };
}

function collectProgressEntries(progressSection) {
  const entries = [];
  for (const line of progressSection.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('- ')) continue;
    const parsed = parseEntry(trimmed);
    if (parsed) {
      entries.push(parsed);
    } else if (trimmed.includes('milestone:')) {
      // A bullet that looks like a progress entry but fails the entry grammar is
      // malformed — report it rather than silently dropping it.
      entries.push({ ok: false, raw: trimmed });
    }
  }
  return entries;
}

function collectAllProgressEntries(markdown) {
  const headings = [...markdown.matchAll(PROGRESS_HEADING_GLOBAL)];
  return headings.flatMap((heading, index) => {
    const start = heading.index + heading[0].length;
    const nextHeading = /\n##\s+/.exec(markdown.slice(start));
    const end = nextHeading ? start + nextHeading.index : markdown.length;
    return collectProgressEntries(markdown.slice(start, end));
  });
}

export function checkMilestoneProgress({
  markdown,
  now = Date.now(),
  milestoneIntervalMin: rawIntervalMin = 5,
} = {}) {
  // NaN/zero/negative would disable or invert the staleness rule; fall back to the default.
  const milestoneIntervalMin = Number.isFinite(rawIntervalMin) && rawIntervalMin > 0 ? rawIntervalMin : 5;
  const violations = [];

  if (typeof markdown !== 'string' || markdown.length === 0) {
    return { ok: false, violations: [{ type: 'no-progress', detail: 'markdown is empty' }] };
  }

  if (!REPORT_HEADING.test(markdown)) {
    // No Executor Report — nothing to check.
    return { ok: true, violations: [] };
  }

  if (!PROGRESS_HEADING.test(markdown)) {
    return {
      ok: false,
      violations: [{ type: 'no-progress', detail: '## Progress section missing' }],
    };
  }

  const entries = collectAllProgressEntries(markdown);

  if (entries.length === 0) {
    violations.push({ type: 'no-progress', detail: '## Progress section has no entries' });
    return { ok: false, violations };
  }

  let newestTs = -Infinity;
  for (const entry of entries) {
    if (!entry.ok) {
      violations.push({ type: 'malformed-entry', detail: `unparseable timestamp: ${entry.raw}` });
      continue;
    }
    if (entry.timestamp > newestTs) newestTs = entry.timestamp;
  }

  if (Number.isFinite(newestTs)) {
    const intervalMs = milestoneIntervalMin * 60 * 1000;
    const limitMs = 2 * intervalMs;
    const ageMs = now - newestTs;
    // Boundary: ageMs === limitMs is still OK; ageMs > limitMs is stale.
    if (ageMs > limitMs) {
      violations.push({
        type: 'stale-milestone',
        detail: `newest entry is ${Math.round(ageMs / 60000)} min old; threshold is ${2 * milestoneIntervalMin} min`,
      });
    }
    // W2-C7: a timestamp in the future would yield negative age and silently
    // never fire staleness. Rule: >1 interval in the future counts as
    // stale-milestone (same vocabulary); <=1 interval is tolerated clock skew.
    if (newestTs - now > intervalMs) {
      violations.push({
        type: 'stale-milestone',
        detail: `newest entry is ${Math.round((newestTs - now) / 60000)} min in the future; allowed skew is ${milestoneIntervalMin} min`,
      });
    }
  }

  const targetFiles = collectTargetFiles(markdown);
  for (const entry of entries) {
    if (!entry.ok) continue;
    const driftReason = entry.drift && entry.drift !== 'none' ? entry.drift : null;
    for (const file of entry.files) {
      if (!targetFiles.has(file) && !driftReason) {
        violations.push({
          type: 'undeclared-drift',
          detail: `file '${file}' not in ## Target Files and entry has no drift reason`,
        });
      }
    }
  }

  return { ok: violations.length === 0, violations };
}
