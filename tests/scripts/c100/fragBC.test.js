import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// TASK-C100-005 — fragment B+C checks (docs/analysis/c100/frag-B-C.md).
// Every test reads only the fragment plus the JSON inputs it cites
// (docs/analysis/c100/*.json, docs/analysis/subagent-cost-report.json).

const rootDir = path.resolve(import.meta.dirname, '../../..');
const fragPath = path.join(rootDir, 'docs/analysis/c100/frag-B-C.md');
const analysisDir = path.join(rootDir, 'docs/analysis');
const c100Dir = path.join(analysisDir, 'c100');

const LABEL = /\[(OBSERVED|ESTIMATED|UNKNOWN|HYPOTHESIS)\]/;
const REQUIRED_HEADINGS = [
  '## 1. Findings confirmed',
  '## 2. Findings corrected',
  '## 5. Root cause evidence',
  '## 6. Productive vs avoidable cost',
];

/** Fragment with fenced code blocks removed; lines keep original indices via null padding. */
function contentLines() {
  const raw = fs.readFileSync(fragPath, 'utf8').split('\n');
  let inFence = false;
  return raw.map((line) => {
    if (/^\s*```/.test(line)) inFence = !inFence;
    return inFence ? null : line;
  });
}

/** Claim line per SPEC FR-009: bullet or table body row (not heading/fence) with a digit or a trigger word. */
function claimLines() {
  return contentLines()
    .map((line, idx) => ({ line, idx }))
    .filter(({ line }) => line !== null)
    .filter(({ line }) => !/^#{1,6}\s/.test(line))
    .filter(({ line }) => {
      const isBullet = /^[-*]\s/.test(line);
      const isTableRow = /^\|/.test(line) && !/^\|[\s:|-]+\|$/.test(line);
      if (!isBullet && !isTableRow) return false;
      return /\d/.test(line) || /\b(waste|confirmed|corrected|causes|saves|reduces|saving)\b/i.test(line);
    });
}

/** Seeded LCG so the "random" sample of 10 is deterministic across runs. */
function sample10(items) {
  const picked = [];
  let state = 42;
  const pool = items.slice();
  while (picked.length < 10 && pool.length > 0) {
    state = (state * 1103515245 + 12345) % 2147483648;
    const i = state % pool.length;
    picked.push(pool.splice(i, 1)[0]);
  }
  return picked;
}

function loadCited(file) {
  for (const dir of [analysisDir, c100Dir]) {
    const p = path.join(dir, file);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  }
  return undefined;
}

function resolvePath(doc, dotted) {
  let cur = doc;
  for (const seg of dotted.split('.')) {
    if (cur == null) return undefined;
    if (Array.isArray(cur) && /^\d+$/.test(seg)) cur = cur[Number(seg)];
    else cur = cur[seg];
  }
  return cur;
}

describe('TASK-C100-005 frag-B-C.md', () => {
  it('happy: fragment exists and contains each required heading exactly once', () => {
    expect(fs.existsSync(fragPath), `${fragPath} must exist`).toBe(true);
    const text = fs.readFileSync(fragPath, 'utf8');
    for (const heading of REQUIRED_HEADINGS) {
      const count = text.split('\n').filter((l) => l.trim() === heading).length;
      expect(count, `heading "${heading}"`).toBe(1);
    }
    // The 127-agent case gets its own subsection heading.
    const h3 = text.split('\n').filter((l) => /^###\s/.test(l) && /127/.test(l));
    expect(h3.length).toBe(1);
  });

  it('happy: the 127-agent subsection states a verdict among proven-duplicate / not-proven / UNKNOWN', () => {
    const lines = contentLines().filter((l) => l !== null);
    const start = lines.findIndex((l) => /^###\s/.test(l) && /127/.test(l));
    expect(start).toBeGreaterThanOrEqual(0);
    let end = lines.length;
    for (let i = start + 1; i < lines.length; i++) {
      if (/^#{1,3}\s/.test(lines[i])) { end = i; break; }
    }
    const body = lines.slice(start, end);
    const verdict = body.filter((l) => /verdict/i.test(l));
    expect(verdict.length).toBeGreaterThanOrEqual(1);
    expect(
      verdict.some((l) => /proven-duplicate|not-proven|UNKNOWN/.test(l)),
      `verdict line must name proven-duplicate, not-proven or UNKNOWN; got: ${verdict.join(' | ')}`,
    ).toBe(true);
  });

  it('edge-label: 10 random non-heading claim lines each carry a label token', () => {
    const claims = claimLines();
    expect(claims.length).toBeGreaterThanOrEqual(10);
    const picked = sample10(claims);
    expect(picked.length).toBe(10);
    for (const { line, idx } of picked) {
      expect(line, `line ${idx + 1} must carry [OBSERVED]/[ESTIMATED]/[UNKNOWN]/[HYPOTHESIS]: ${line}`).toMatch(LABEL);
    }
  });

  it('edge-percent: every %-bearing claim line has a calc: line within 3 lines or a [HYPOTHESIS] label', () => {
    const lines = contentLines();
    const pct = lines
      .map((line, idx) => ({ line, idx }))
      .filter(({ line }) => line !== null && /\d(\.\d+)?\s*%/.test(line))
      .filter(({ line }) => /^[-*]\s/.test(line) || /^\|/.test(line));
    expect(pct.length).toBeGreaterThanOrEqual(1);
    for (const { line, idx } of pct) {
      const hasCalc = lines
        .slice(idx + 1, idx + 4)
        .some((l) => l !== null && /^calc:/.test(l.trim()));
      const ok = hasCalc || LABEL.test(line);
      expect(ok, `%-line ${idx + 1} needs calc: within 3 lines or [HYPOTHESIS]: ${line}`).toBe(true);
    }
  });

  it('edge-unknown: signals the JSON marks unknown are written UNKNOWN, never as 0 or an outcome word', () => {
    const lines = contentLines().filter((l) => l !== null);
    const signalLines = lines.filter(
      (l) => /(outcome|review findings|reviewFindings|rework)/i.test(l) && /\d/.test(l),
    );
    expect(signalLines.length).toBeGreaterThanOrEqual(1);
    for (const line of signalLines) {
      expect(line, `unknown-marked signal must read UNKNOWN: ${line}`).toMatch(/UNKNOWN/);
    }
    const asZero = lines.find((l) => /\boutcome\b[^.\n]{0,60}\b0\b/.test(l));
    expect(asZero, `outcome must never be written as 0: ${asZero ?? ''}`).toBeUndefined();
    const asSuccess = lines.find((l) => /\boutcome\b[^.\n]{0,60}\b(success|failure|error)\b/i.test(l));
    expect(asSuccess, `outcome must never be guessed: ${asSuccess ?? ''}`).toBeUndefined();
  });

  it('edge-numbers: at least 5 distinct json: citations resolve and match the JSON exactly', () => {
    const text = fs.readFileSync(fragPath, 'utf8');
    const cites = [...text.matchAll(/\((json:([^#\s)]+)#([^)\s)]+)\))/g)];
    expect(cites.length).toBeGreaterThanOrEqual(5);
    const distinct = new Set(cites.map((m) => `${m[2]}#${m[3]}`));
    expect(distinct.size).toBeGreaterThanOrEqual(5);
    for (const m of cites) {
      const [, , file, dotted] = m;
      const doc = loadCited(file);
      expect(doc, `cited file resolves: ${file}`).toBeDefined();
      const resolved = resolvePath(doc, dotted);
      expect(resolved, `path resolves: ${file}#${dotted}`).not.toBeUndefined();
      // The claimed value is the number token immediately before " (json:".
      const idx = m.index ?? 0;
      const before = text.slice(0, idx);
      const valueMatch = before.match(/([\d][\d.]*)\s*$/);
      expect(valueMatch, `number precedes citation: ...${text.slice(Math.max(0, idx - 30), idx)}`).not.toBeNull();
      expect(Number(valueMatch[1]), `${valueMatch[1]} must equal ${file}#${dotted} (got ${resolved})`).toBe(resolved);
    }
  });
});
