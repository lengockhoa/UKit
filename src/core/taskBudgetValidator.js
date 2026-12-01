// taskBudgetValidator.js — TASK-014 / Cycle C12
//
// Pure validator + dumb table-driven verification-minutes estimator. Turns the
// planner's "needs_breakdown" prose rule into a measurable gate that runs BEFORE
// any task is marked `ready`.
//
// Exports:
//   DEFAULT_CRITERIA              — frozen thresholds used by `validateTaskFile` by default.
//   VERIFICATION_MINUTE_TABLE     — frozen literal table for `yarn test:release-core` and
//                                   `node scripts/release/verify-release.mjs`. `yarn vitest run`
//                                   and the `yarn test` alias (`package.json`:
//                                   `"test": "vitest run"`) are NOT in the table — their cost
//                                   is computed dynamically (0.5 per file argument), see
//                                   `estimateVerificationMinutes`.
//   estimateVerificationMinutes   — sums per-command minutes over a verification list.
//   validateTaskFile              — parses a TASK-xxx.md and returns
//                                   `{ verdict, reasons: [{ criterion, detail }] }`.
//
// Criteria (strictly-greater violation rule):
//   - target-file-count       : bullet lines under `## Target Files`
//   - test-case-count         : table rows under `## Test Cases` (excluding header + separator)
//   - verification-minutes    : `estimateVerificationMinutes` over commands in
//                                the first ```bash fence under `## Verification Commands`
//   - investigate-first       : `## Goal` body contains both /investigate/i and /first/i
//   - missing-field           : required section(s) absent (Goal, Test Cases,
//                               Verification Commands) — empty / random markdown must
//                               never crash.
//
// Parsing is deliberately markdown-light and dependency-free so the validator can be
// duplicated byte-for-byte into the shipped CLI twin (template_project/.claude/ukit/index/
// task-budget-validator.mjs) without dragging `src/` into user installs.

export const DEFAULT_CRITERIA = Object.freeze({
  maxTargetFiles: 3,
  maxTestCases: 8,
  maxVerificationMinutes: 10,
});

export const VERIFICATION_MINUTE_TABLE = Object.freeze({
  'yarn test:release-core': 3,
  'node scripts/release/verify-release.mjs': 2,
});

// W3-05: `yarn test` / `yarn vitest run` with NO file args runs the entire
// suite — the single most expensive verification command a task can carry.
// Estimating it at 0 let verification-heavy tasks slip maxVerificationMinutes;
// floor it at the release-core cost.
const WHOLE_SUITE_MINUTES = 3;

// Per-command minute estimate. `yarn vitest [run]` and the `yarn test` alias (the repo's
// dominant verification form) → 0.5 per FILE argument (per non-flag token after the runner
// word); anything else falls back to 1 flat.
export function estimateVerificationMinutes(commands) {
  if (!Array.isArray(commands)) return 0;
  let total = 0;
  for (const raw of commands) {
    const cmd = String(raw || '').trim();
    if (!cmd) continue;
    if (Object.prototype.hasOwnProperty.call(VERIFICATION_MINUTE_TABLE, cmd)) {
      total += VERIFICATION_MINUTE_TABLE[cmd];
      continue;
    }
    if (/^yarn\s+(?:vitest(\s+run)?|test)(?=\s|$)/.test(cmd)) {
      // 0.5 minutes per non-flag argument after the runner word (`run`, or `yarn test` itself).
      const tokens = cmd.split(/\s+/);
      const runIdx = tokens.indexOf('run');
      const tail = runIdx >= 0 ? tokens.slice(runIdx + 1) : tokens.slice(2);
      const fileArgs = tail.filter((t) => !t.startsWith('-') && t.length > 0);
      total += fileArgs.length === 0 ? WHOLE_SUITE_MINUTES : fileArgs.length * 0.5;
      continue;
    }
    total += 1;
  }
  // Round to 1 decimal place so the summary reason is human-friendly.
  return Math.round(total * 10) / 10;
}

// Section helpers. We treat any line starting with `## ` as a new section header.
// Section bodies run until the next `## ` (or EOF).
function splitSections(markdown) {
  const lines = String(markdown || '').split('\n');
  const sections = new Map(); // heading text → body lines (without the heading line)
  let currentHeading = null;
  let buffer = [];
  for (const line of lines) {
    const m = /^##\s+(.+?)\s*$/.exec(line);
    if (m) {
      if (currentHeading !== null) sections.set(currentHeading, buffer);
      currentHeading = m[1].trim();
      buffer = [];
    } else if (currentHeading !== null) {
      buffer.push(line);
    }
  }
  if (currentHeading !== null) sections.set(currentHeading, buffer);
  return sections;
}

function getSectionBody(sections, name) {
  if (sections.has(name)) return sections.get(name).join('\n');
  const normalizedName = name.replace(/\s*\([^)]*\)\s*$/, '');
  for (const [heading, body] of sections) {
    if (heading.replace(/\s*\([^)]*\)\s*$/, '') === normalizedName) {
      return body.join('\n');
    }
  }
  return null;
}

// Count bullets under `## Target Files` — only column-0 bullet lines.
function countTargetFiles(body) {
  if (body == null) return 0;
  const lines = body.split('\n');
  let count = 0;
  for (const line of lines) {
    if (/^[-*+]\s+\S/.test(line)) count += 1;
  }
  return count;
}

// Count test-case rows under `## Test Cases`. The header row `| # | Loại | ...` and the
// separator row `|---|-----|...` are both skipped.
function countTestCases(body) {
  if (body == null) return 0;
  const rows = body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|'));
  const separatorIdx = rows.findIndex((r) => /^\|[-:\s|]+\|\s*$/.test(r));
  if (separatorIdx >= 0) {
    // Header row + separator row precede the data rows.
    return rows.length - (separatorIdx + 1);
  }
  // No separator row: a leading canonical header (first cell '#') is still a
  // header; every other pipe row is a test case — a headerless table counts
  // every row, never silently dropping the first.
  return rows[0] && /^\|\s*#\s*\|/.test(rows[0]) ? rows.length - 1 : rows.length;
}

// Extract the first ```bash ... ``` fence under `## Verification Commands` and split
// into non-empty lines.
function extractVerificationCommands(body) {
  if (body == null) return [];
  const lines = body.split('\n');
  const fenceStart = /^```\s*bash\s*$/;
  const fenceEnd = /^```\s*$/;
  let inFence = false;
  const out = [];
  for (const line of lines) {
    if (!inFence) {
      if (fenceStart.test(line.trim())) inFence = true;
      continue;
    }
    if (fenceEnd.test(line.trim())) break;
    out.push(line);
  }
  // Blank lines and shell comments are not commands — they cost nothing to run.
  return out.map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

// Trim the Goal body — strip code fences, blank lines, leading whitespace noise so
// the investigate/first regex sees prose only.
function goalText(body) {
  if (body == null) return '';
  return body
    .split('\n')
    .map((l) => l.replace(/^#+\s*/, '').trim())
    .filter(Boolean)
    .join(' ');
}

export function validateTaskFile(markdown, criteria = DEFAULT_CRITERIA) {
  const reasons = [];

  // Defensive: any non-string input is treated as empty markdown. Validator must never
  // throw — it's an advisory gate that downstream agents and the shipped CLI both rely on.
  const text = typeof markdown === 'string' ? markdown : '';
  const sections = splitSections(text);

  const goalBody = getSectionBody(sections, 'Goal');
  const targetBody = getSectionBody(sections, 'Target Files');
  const testBody = getSectionBody(sections, 'Test Cases');
  const verifyBody = getSectionBody(sections, 'Verification Commands');

  // missing-field — only the sections that carry real gate semantics are required.
  // Acceptance / Test Files are not gate-bearing.
  const requiredSections = [
    ['Goal', goalBody],
    ['Test Cases', testBody],
    ['Verification Commands', verifyBody],
  ];
  for (const [name, body] of requiredSections) {
    if (body == null || body.trim() === '') {
      reasons.push({
        criterion: 'missing-field',
        detail: `required section \`## ${name}\` is missing or empty`,
      });
    }
  }

  // target-file-count
  if (targetBody != null) {
    const n = countTargetFiles(targetBody);
    if (n > criteria.maxTargetFiles) {
      reasons.push({
        criterion: 'target-file-count',
        detail: `${n} target files exceeds maxTargetFiles=${criteria.maxTargetFiles}`,
      });
    }
  }

  // test-case-count
  if (testBody != null) {
    const n = countTestCases(testBody);
    if (n > criteria.maxTestCases) {
      reasons.push({
        criterion: 'test-case-count',
        detail: `${n} test cases exceeds maxTestCases=${criteria.maxTestCases}`,
      });
    }
  }

  // verification-minutes — only count when we actually have commands to score.
  if (verifyBody != null) {
    const commands = extractVerificationCommands(verifyBody);
    if (commands.length > 0) {
      const minutes = estimateVerificationMinutes(commands);
      if (minutes > criteria.maxVerificationMinutes) {
        reasons.push({
          criterion: 'verification-minutes',
          detail: `estimated ${minutes} verification minutes exceeds maxVerificationMinutes=${criteria.maxVerificationMinutes}`,
        });
      }
    }
  }

  // investigate-first — regex pair, per Discussion 2026-09-12 (intentionally dumb).
  if (goalBody != null) {
    const prose = goalText(goalBody);
    if (/\binvestigate\b/i.test(prose) && /\bfirst\b/i.test(prose)) {
      reasons.push({
        criterion: 'investigate-first',
        detail: 'Goal contains both "investigate" and "first" — split the task into a spike + a build step',
      });
    }
  }

  return {
    verdict: reasons.length === 0 ? 'ok' : 'needs_breakdown',
    reasons,
  };
}