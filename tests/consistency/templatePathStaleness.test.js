import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const read = (p) => fs.readFileSync(abs(p), 'utf8');

// ---------------------------------------------------------------------------
// Live-doc allowlist (TASK-005 / SPEC §5 FR-006).
//
// After the `templates/` → `template_project/` + `template_user/` split, live
// docs must name current paths while historical records must NOT be rewritten.
// This guard therefore scans an EXPLICIT allowlist — never all of `docs/` — so
// historical trees (archive/, research/, plans/, AI_REPORT/, WORKLOG*, dated
// decision-log rows) can never false-positive.
//
// RULE: when a new live doc directory or file is added to the repo, it MUST be
// added to LIVE_DIRS / LIVE_FILES below or stale `templates/` refs in it will
// go undetected.
// ---------------------------------------------------------------------------
const LIVE_DIRS = [
  'docs', // top-level *.md only — recursion is handled per-dir below
  'docs/pstack',
];
const LIVE_FILES = [
  'docs/AI_HANDOFF/RULES.md',
  'docs/AI_HANDOFF/INDEX.md',
  'docs/AI_HANDOFF/ACTIVE.md',
  'docs/AI_HANDOFF/RUN.md',
  'docs/AI_HANDOFF/tasks/_TEMPLATE.md',
];
// Historical records: never scanned, never rewritten.
const EXCLUDED_RE = /^docs\/(WORKLOG[^/]*\.md|archive\/|research\/|plans\/|AI_REPORT\/|AI_HANDOFF\/(?!RULES\.md|INDEX\.md|ACTIVE\.md|RUN\.md|tasks\/_TEMPLATE\.md$))/;
// Inside these files, dated TSV log rows are append-only history and exempt.
const DATED_ROW_EXEMPT_FILES = new Set(['docs/pstack/SPEC-decision-log.md']);
const DATED_ROW_RE = /^\d{4}-\d{2}-\d{2}T/;

// `templates/` as a path token: preceded by start or a non-word, non-hyphen
// char so `mytemplates/x` and `template_project/…` stay clean.
const STALE_TOKEN_RE = /(?<![\w-])templates\//;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(abs(dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// The exact set of repo-relative files this guard scans: every dir in
// LIVE_DIRS (recursive, .md only) plus every file in LIVE_FILES.
function scannedFiles() {
  const files = [];
  for (const dir of LIVE_DIRS) {
    files.push(...walk(dir).filter((f) => f.endsWith('.md')));
  }
  files.push(...LIVE_FILES);
  return [...new Set(files)].filter((f) => !EXCLUDED_RE.test(f) && fs.existsSync(abs(f)));
}

// Offending lines in one file: `templates/` tokens on scanned (non-exempt) lines.
function fileOffenders(rel) {
  const offenders = [];
  read(rel)
    .split('\n')
    .forEach((line, i) => {
      if (DATED_ROW_EXEMPT_FILES.has(rel) && DATED_ROW_RE.test(line)) return;
      if (STALE_TOKEN_RE.test(line)) offenders.push(`${rel}:${i + 1}: ${line.trim()}`);
    });
  return offenders;
}

describe('templatePathStaleness — live docs name current template roots (FR-006)', () => {
  it('live-doc allowlist contains zero `templates/` path tokens', () => {
    const offenders = scannedFiles().flatMap(fileOffenders);
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('scan set honors the historical-record exclusion list', () => {
    const files = scannedFiles();
    expect(files.length).toBeGreaterThan(10);
    for (const f of files) {
      expect(EXCLUDED_RE.test(f), `excluded path scanned: ${f}`).toBe(false);
    }
    // Prove exclusions are real: these files exist and DO contain `templates/`
    // today, yet must never enter the scan set.
    expect(files).not.toContain('docs/WORKLOG.md');
    // entries move between the worklog and its archive
    const worklogs = ['docs/WORKLOG.md', ...fs.readdirSync(abs('docs/archive')).filter((f) => /^WORKLOG-.*\.md$/.test(f)).map((f) => `docs/archive/${f}`)];
    expect(worklogs.map(read).join('\n')).toMatch(STALE_TOKEN_RE);
    expect(files.some((f) => f.startsWith('docs/archive/'))).toBe(false);
    expect(files.some((f) => f.startsWith('docs/research/'))).toBe(false);
    expect(files.some((f) => f.startsWith('docs/plans/'))).toBe(false);
    expect(files.some((f) => f.startsWith('docs/AI_REPORT/'))).toBe(false);
    expect(files.some((f) => f.startsWith('docs/AI_HANDOFF/archive/'))).toBe(false);
  });

  it('matcher flags `templates/` path tokens only', () => {
    expect(STALE_TOKEN_RE.test('see `templates/.claude/x` for details')).toBe(true);
    expect(STALE_TOKEN_RE.test('mirror under templates/ukit/storage')).toBe(true);
    expect(STALE_TOKEN_RE.test('see `template_project/.claude/x`')).toBe(false);
    expect(STALE_TOKEN_RE.test('see `template_user/playbooks/x`')).toBe(false);
    expect(STALE_TOKEN_RE.test('mytemplates/x is unrelated')).toBe(false);
    expect(STALE_TOKEN_RE.test('the templates directory')).toBe(false);
  });

  it('dated TSV rows inside SPEC-decision-log.md are exempt; prose is scanned', () => {
    const rel = 'docs/pstack/SPEC-decision-log.md';
    const lines = read(rel).split('\n');
    const dated = lines.filter((l) => DATED_ROW_RE.test(l));
    // Exemption is live: at least one dated row still carries `templates/`.
    expect(dated.some((l) => STALE_TOKEN_RE.test(l))).toBe(true);
    // Prose lines in the same file are fully scanned.
    expect(fileOffenders(rel)).toEqual([]);
  });
});
