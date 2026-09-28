#!/usr/bin/env node
// task-budget-validator.mjs — TASK-014 / Cycle C12 (shipped CLI twin)
//
// Self-contained twin of src/core/taskBudgetValidator.js for user installs (no `src/`).
// The logic below is a literal port — keep the two files behavior-identical when editing.
//
// Usage:
//   node .claude/ukit/index/task-budget-validator.mjs <path-to-TASK-xxx.md> [criteria JSON]
//
// Output:
//   First stdout line: `VERDICT: ok` or `VERDICT: needs_breakdown`
//   Then one `REASON: <criterion>: <detail>` line per reason.
//   ALWAYS exits 0 — advisory gate, must never break a pipeline.

import fs from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const DEFAULT_CRITERIA = Object.freeze({
  maxTargetFiles: 3,
  maxTestCases: 8,
  maxVerificationMinutes: 10,
});

const VERIFICATION_MINUTE_TABLE = Object.freeze({
  'yarn test:release-core': 3,
  'node scripts/release/verify-release.mjs': 2,
});

// W3-05: `yarn test` / `yarn vitest run` with NO file args runs the entire
// suite — the single most expensive verification command a task can carry.
// Estimating it at 0 let verification-heavy tasks slip maxVerificationMinutes;
// floor it at the release-core cost.
const WHOLE_SUITE_MINUTES = 3;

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
    // `yarn vitest [run]` plus the `yarn test` alias (package.json: `"test": "vitest run"`).
    // The `(?=\s|$)` boundary is deliberate — `\b` would also swallow `yarn test:artifact` /
    // `yarn test:liveness`, which are *different* scripts that must keep the 1-minute fallback.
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
  return Math.round(total * 10) / 10;
}

function splitSections(markdown) {
  const lines = String(markdown || '').split('\n');
  const sections = new Map();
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

function countTargetFiles(body) {
  if (body == null) return 0;
  let count = 0;
  for (const line of body.split('\n')) {
    if (/^-\s+\S/.test(line)) count += 1;
  }
  return count;
}

function countTestCases(body) {
  if (body == null) return 0;
  const rows = body
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('|'));
  const separatorIdx = rows.findIndex((r) => /^\|[-\s|]+\|\s*$/.test(r));
  if (separatorIdx >= 0) {
    // Header row + separator row precede the data rows.
    return rows.length - (separatorIdx + 1);
  }
  // No separator row: a leading canonical header (first cell '#') is still a
  // header; every other pipe row is a test case — a headerless table counts
  // every row, never silently dropping the first.
  return rows[0] && /^\|\s*#\s*\|/.test(rows[0]) ? rows.length - 1 : rows.length;
}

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
  return out.map((l) => l.trim()).filter(Boolean);
}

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
  const text = typeof markdown === 'string' ? markdown : '';
  const sections = splitSections(text);

  const goalBody = getSectionBody(sections, 'Goal');
  const targetBody = getSectionBody(sections, 'Target Files');
  const testBody = getSectionBody(sections, 'Test Cases');
  const verifyBody = getSectionBody(sections, 'Verification Commands');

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

  if (targetBody != null) {
    const n = countTargetFiles(targetBody);
    if (n > criteria.maxTargetFiles) {
      reasons.push({
        criterion: 'target-file-count',
        detail: `${n} target files exceeds maxTargetFiles=${criteria.maxTargetFiles}`,
      });
    }
  }

  if (testBody != null) {
    const n = countTestCases(testBody);
    if (n > criteria.maxTestCases) {
      reasons.push({
        criterion: 'test-case-count',
        detail: `${n} test cases exceeds maxTestCases=${criteria.maxTestCases}`,
      });
    }
  }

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

function main() {
  const [, , targetPath, criteriaArg] = process.argv;
  let criteria = DEFAULT_CRITERIA;
  if (criteriaArg) {
    try {
      const overrides = JSON.parse(criteriaArg);
      criteria = { ...DEFAULT_CRITERIA, ...overrides };
    } catch {
      // malformed override — fall back to defaults (advisory, never fail)
    }
  }
  let markdown = '';
  try {
    markdown = fs.readFileSync(targetPath, 'utf8');
  } catch (err) {
    console.log('VERDICT: needs_breakdown');
    console.log(`REASON: missing-field: cannot read ${targetPath} (${err && err.code ? err.code : 'error'})`);
    process.exit(0);
  }
  const { verdict, reasons } = validateTaskFile(markdown, criteria);
  console.log(`VERDICT: ${verdict}`);
  for (const r of reasons) {
    console.log(`REASON: ${r.criterion}: ${r.detail}`);
  }
  process.exit(0);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main();
}
