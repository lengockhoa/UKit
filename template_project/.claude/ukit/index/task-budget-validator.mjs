#!/usr/bin/env node
// task-budget-validator.mjs — TASK-014 / Cycle C12 (shipped CLI twin)
//
// Self-contained twin of src/core/taskBudgetValidator.js for user installs (no `src/`).
// The logic below is a literal port — keep the two files behavior-identical when editing.
//
// Usage:
//   node .claude/ukit/index/task-budget-validator.mjs <path-to-TASK-xxx.md> [criteria JSON]
//   node .claude/ukit/index/task-budget-validator.mjs --record <path-to-TASK-xxx.md>
//
// Output:
//   First stdout line: `VERDICT: ok` or `VERDICT: needs_breakdown`
//   Then one `REASON: <criterion>: <detail>` line per reason.
//   In --record mode: an extra `RECORD:` line — `RECORD: ok <written line>` when the
//   `Validator: ok <YYYY-MM-DD> <tool-version>` line was appended to `## Discussion`,
//   `RECORD: already recorded` when one already exists (idempotent), and
//   `RECORD: not recorded — <reason>` when the verdict is not ok or the section is missing.
//   ALWAYS exits 0 — advisory gate, must never break a pipeline.

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

function isDirectRun() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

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

function localDateStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Stamp the writing tool into the recorded line (`Validator: ok 2026-10-24 ukit@3.4.67`).
// The version comes from the installer-written `.ukit/storage/cli.json` (src/core/metadata.js
// CLI_LOCATOR_REL); the script lives four levels under the project root regardless of cwd.
function toolVersionStamp() {
  try {
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
    const cli = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cli.json'), 'utf8'));
    if (cli && typeof cli.version === 'string' && cli.version) return `ukit@${cli.version}`;
  } catch {
    // missing/corrupt locator — still record, just without a trustworthy version
  }
  return 'ukit@unknown';
}

// CR-08: append `Validator: ok <date> <tool-version>` at the bottom of the `## Discussion`
// thread so the flip-to-ready step reads the verdict from disk, not from session memory
// (compaction-safe). Preserves the file's BOM and LF/CRLF convention; refuses non-ok
// verdicts; idempotent on an existing ok line. Returns { raw, action }.
export function appendValidatorOkLine(raw, opts = {}) {
  const text = typeof raw === 'string' ? raw : '';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  // The heading match must consume its whole line terminator (\r\n or \n) — `\s*` used to
  // swallow the \r and shift the splice point, doubling \r on CRLF files.
  const headingMatch = /^##[ \t]+Discussion[ \t]*(?:\r?\n|$)/m.exec(text);
  if (!headingMatch) return { raw: text, action: 'no-discussion' };
  const afterHeading = headingMatch.index + headingMatch[0].length;
  const rest = text.slice(afterHeading);
  const boundaryMatch = /^##\s|^-{3,}\s*$/m.exec(rest);
  const sectionEnd = boundaryMatch ? afterHeading + boundaryMatch.index : text.length;
  const section = text.slice(afterHeading, sectionEnd);
  // Only the exact tool-written shape counts as recorded; any other `Validator: ok …` line
  // (forged 2-field, hand-typed) is non-conforming and is replaced, never treated as recorded.
  if (/^Validator: ok \d{4}-\d{2}-\d{2} ukit@\S+[ \t\r]*$/m.test(section)) return { raw: text, action: 'already' };
  const line = `Validator: ok ${opts.date || localDateStamp()} ${opts.toolVersion || toolVersionStamp()}`;
  const cleaned = section
    .split(/\r?\n/)
    .filter((l) => !/^[ \t]*Validator: ok\b/.test(l))
    .join(eol)
    .replace(/\s+$/, '');
  // When another section follows, keep one blank line before its heading.
  const gap = boundaryMatch ? eol : '';
  const insertion = cleaned.length > 0
    ? `${cleaned}${eol}${line}${eol}${gap}`
    : `${eol}${line}${eol}${gap}`;
  return { raw: text.slice(0, afterHeading) + insertion + text.slice(sectionEnd), action: 'recorded', line };
}

// Atomic temp-file + rename so a crash mid-write can never leave a torn task file.
function atomicWrite(file, content) {
  const tmp = `${file}.tmp-record-${process.pid}`;
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, file);
    return true;
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // nothing to clean
    }
    return false;
  }
}

function main() {
  const [, , firstArg, secondArg] = process.argv;
  const recordMode = firstArg === '--record';
  const targetPath = recordMode ? secondArg : firstArg;
  const criteriaArg = recordMode ? process.argv[4] : secondArg;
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
  if (recordMode) {
    if (verdict !== 'ok') {
      console.log('RECORD: not recorded — verdict needs_breakdown (fix the reasons above, then re-run)');
      process.exit(0);
    }
    const { raw, action, line } = appendValidatorOkLine(markdown);
    if (action === 'already') {
      console.log('RECORD: already recorded');
      process.exit(0);
    }
    if (action === 'no-discussion') {
      console.log('RECORD: not recorded — task file has no `## Discussion` section');
      process.exit(0);
    }
    if (action !== 'recorded' || !atomicWrite(targetPath, raw)) {
      console.log('RECORD: not recorded — write failed (file left unchanged)');
      process.exit(0);
    }
    console.log(`RECORD: ok ${line}`);
  }
  process.exit(0);
}

if (isDirectRun()) {
  main();
}
