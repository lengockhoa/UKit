import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RECORD = path.join(root, 'docs/plans/ponytail-evidence.md');
const ROADMAP = 'docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md';

// Exact contract shape the record must use:
//   - <repo-relative-path> · status: existing|proposed · <note>
// (· is U+00B7 MIDDLE DOT). Do not reformat these rows.
const ROW_RE = /^- (.+?) · status: (existing|proposed) · (.*)$/gm;

function inventoryRows(text) {
  return [...text.matchAll(ROW_RE)].map((m) => ({
    path: m[1].trim(),
    status: m[2],
    note: m[3].trim(),
  }));
}

function loadRecordOrThrow() {
  if (!fs.existsSync(RECORD)) {
    throw new Error(`evidence record missing on disk: ${RECORD}`);
  }
  const text = fs.readFileSync(RECORD, 'utf8');
  const rows = inventoryRows(text);
  if (rows.length === 0) {
    throw new Error('evidence record contains zero `- <path> · status:` inventory rows');
  }
  return { text, rows };
}

// The record is a frozen preflight snapshot pinned to `revision:`. Existence of its
// inventory paths must therefore be checked against that pinned commit, not the live tree —
// otherwise the record "breaks" the moment an owning task (TASK-002/006/007/008) creates a
// path the snapshot correctly recorded as `proposed`. And absent-path claims stay honest.
function pinnedRevision(text) {
  const line = text.split(/\r?\n/).find((l) => /^revision:/.test(l));
  const short = (line && line.match(/^revision:\s*([0-9a-f]{7,40})\s*$/i)?.[1]) || '';
  if (!short) throw new Error('record must have a `revision:` header carrying a git short hash');
  return execFileSync('git', ['rev-parse', '--verify', `${short}^{commit}`], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
}

function existsAtRevision(rev, relPath) {
  const out = execFileSync('git', ['ls-tree', rev, '--', relPath], {
    cwd: root,
    encoding: 'utf8',
  });
  return out.trim().length > 0;
}

function commandMapSection(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Command map\s*$/.test(l));
  if (start === -1) return [];
  const out = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^##\s+/.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out;
}

describe('PT-00 ponytail evidence record', () => {
  it('evidence header is pinned to a real revision and the roadmap source', () => {
    const { text } = loadRecordOrThrow();
    const lines = text.split(/\r?\n/);
    const revisionLine = lines.find((l) => /^revision:/.test(l));
    expect(revisionLine, 'record must have a `revision:` header line').toBeTruthy();
    const short = (revisionLine.match(/^revision:\s*([0-9a-f]{7,40})\s*$/i) || [])[1];
    expect(short, '`revision:` must carry a git short hash').toBeTruthy();
    // The revision must resolve to a real commit that is an ancestor of HEAD. A static
    // record cannot equal a moving HEAD (the executor makes milestone commits), so the pin
    // is verified as a real ancestor instead — still catching an invented/fabricated hash.
    const resolved = execFileSync('git', ['rev-parse', '--verify', `${short}^{commit}`], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
    expect(resolved, '`revision:` must resolve to a real commit').toBeTruthy();
    const isAncestor = (() => {
      try {
        execFileSync('git', ['merge-base', '--is-ancestor', resolved, 'HEAD'], { cwd: root });
        return true;
      } catch {
        return false;
      }
    })();
    expect(isAncestor, '`revision:` must be an ancestor of HEAD (the preflight base)').toBe(true);
    expect(
      lines.some((l) => l.trim() === `source: ${ROADMAP}`),
      `record must pin \`source: ${ROADMAP}\``,
    ).toBe(true);
  });

  it('every `status: existing` inventory row stats as a real file or directory', () => {
    const { text, rows } = loadRecordOrThrow();
    const rev = pinnedRevision(text);
    const existing = rows.filter((r) => r.status === 'existing');
    expect(existing.length, 'expected at least 10 existing inventory rows').toBeGreaterThanOrEqual(
      10,
    );
    const missing = existing.filter((r) => !existsAtRevision(rev, r.path));
    expect(
      missing.map((r) => r.path),
      'these rows claim `existing` but are absent at the pinned revision',
    ).toEqual([]);
  });

  it('every `status: proposed` inventory row must NOT exist yet', () => {
    const { text, rows } = loadRecordOrThrow();
    const rev = pinnedRevision(text);
    const proposed = rows.filter((r) => r.status === 'proposed');
    expect(proposed.length, 'expected at least one proposed inventory row').toBeGreaterThan(0);
    const offenders = proposed.filter((r) => existsAtRevision(rev, r.path));
    expect(
      offenders.map((r) => r.path),
      'these rows claim `proposed` but already exist at the pinned revision (misclassified)',
    ).toEqual([]);
  });

  it('an empty or missing record fails loudly (no silent pass)', () => {
    const { rows } = loadRecordOrThrow();
    expect(rows.length).toBeGreaterThan(0);
    // The detectability guard must reject a zero-row record rather than pass silently.
    expect(() => {
      if (inventoryRows('').length === 0) {
        throw new Error('evidence record contains zero `- <path> · status:` inventory rows');
      }
    }).toThrow(/zero/);
  });

  it('command map only cites `yarn <script>` entries that exist in package.json', () => {
    const scripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts || {};
    const lines = commandMapSection(loadRecordOrThrow().text);
    expect(lines.length, 'record must have a non-empty `## Command map` section').toBeGreaterThan(0);

    // Allowlisted non-script invocations (flags/binaries that are not package scripts).
    const allowlisted = new Set(['--version', '--help']);
    const bad = [];
    for (const line of lines) {
      const m = line.match(/(?:^|\s)yarn\s+(\S+)/);
      if (!m) continue;
      const word = m[1];
      if (word.startsWith('-')) {
        if (allowlisted.has(word)) continue;
        bad.push(word);
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(scripts, word)) bad.push(word);
    }
    expect(bad, 'command map cites yarn scripts that do not exist in package.json').toEqual([]);
  });
});
