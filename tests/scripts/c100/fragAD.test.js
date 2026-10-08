import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const FRAG_PATH = path.join(ROOT, 'docs/analysis/c100/frag-A-D.md');
const ANALYSIS_DIRS = ['docs/analysis', 'docs/analysis/c100'];

// SPEC FR-009 label vocabulary.
const HAS_LABEL = /\[(OBSERVED|ESTIMATED|UNKNOWN|HYPOTHESIS)\]/;
// SPEC FR-009 `%` savings rule: sav/reduc/cut wording followed by a number+percent.
const PCT_SAVINGS = /(sav|reduc|cut)\w*[^.]{0,40}\d+(\.\d+)?\s*%/i;
const CITATION_RE = /\(json:([^#\s)]+)#([^)\s]+)\)/g;

const PROVENANCE = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'docs/analysis/c100/usage-provenance.json'), 'utf8'),
);

const readFragment = () => fs.readFileSync(FRAG_PATH, 'utf8');

/** Lines outside fenced code blocks, with 1-based line numbers. */
function visibleLines(md) {
  const out = [];
  let fenced = false;
  md.split(/\r?\n/).forEach((text, i) => {
    if (/^\s*(```|~~~)/.test(text)) {
      fenced = !fenced;
      return;
    }
    if (!fenced) out.push({ n: i + 1, text });
  });
  return out;
}

const splitRow = (t) => t.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isSeparator = (t) => /^\|[\s:|-]+\|?$/.test(t);

/** Group consecutive `|` rows into tables; each table is an array of {n, cells}. */
function tables(lines) {
  const out = [];
  let cur = [];
  for (const { n, text } of lines) {
    const t = text.trim();
    if (t.startsWith('|')) {
      cur.push({ n, cells: splitRow(t) });
    } else if (cur.length) {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

/** Markdown bullets — the FR-009 claim-line class (tables handled separately). */
function bullets(lines) {
  return lines.filter(({ text }) => /^[-*]\s/.test(text.trim()));
}

/** Resolve a dotted JSON path where keys may themselves contain `.` or `/`. */
function resolvePath(value, pathStr) {
  if (!pathStr) return value;
  if (value == null || typeof value !== 'object') return undefined;
  for (const key of Object.keys(value)) {
    if (pathStr === key) return value[key];
    if (pathStr.startsWith(`${key}.`)) {
      const found = resolvePath(value[key], pathStr.slice(key.length + 1));
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function loadJson(file) {
  for (const dir of ANALYSIS_DIRS) {
    const p = path.join(ROOT, dir, file);
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  }
  return undefined;
}

/** Every `(json:<file>#<path>)` citation with the text token preceding it. */
function allCitations(md) {
  const out = [];
  for (const { n, text } of visibleLines(md)) {
    CITATION_RE.lastIndex = 0;
    let m;
    while ((m = CITATION_RE.exec(text)) !== null) {
      const before = text.slice(0, m.index).trimEnd();
      const token = (before.match(/([^\s(|]+)$/) ?? [])[1] ?? '';
      out.push({ n, file: m[1], jsonPath: m[2], token });
    }
  }
  return out;
}

/** Deterministic PRNG so the "random" 10-line sample is reproducible. */
function mulberry32(seed) {
  return function next() {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function matrixTable(md) {
  return tables(visibleLines(md)).find(
    (t) => t.length > 1 && t[0].cells.some((c) => /^confidence$/i.test(c)),
  );
}

describe('TASK-C100-004 frag-A-D.md', () => {
  it('happy: each required heading appears exactly once, in order', () => {
    const lines = readFragment().split(/\r?\n/).map((l) => l.trim());
    const required = [
      '## 3. Unknowns',
      '## 4. Telemetry gaps',
      '## 12. Model/Provider Cache-Accounting Confidence Matrix',
      '### DeepSeek cache accounting trace',
    ];
    for (const heading of required) {
      expect(lines.filter((l) => l === heading), heading).toHaveLength(1);
    }
    const idx = (h) => lines.indexOf(h);
    expect(idx('## 3. Unknowns')).toBeLessThan(idx('## 4. Telemetry gaps'));
    expect(idx('## 4. Telemetry gaps')).toBeLessThan(
      idx('## 12. Model/Provider Cache-Accounting Confidence Matrix'),
    );
  });

  it('edge-label: a random sample of 10 claim lines each carries a label token', () => {
    const claims = bullets(visibleLines(readFragment()));
    expect(claims.length).toBeGreaterThan(20);
    const rng = mulberry32(0xc100);
    const shuffled = [...claims].sort(() => rng() - 0.5).slice(0, 10);
    for (const line of shuffled) {
      expect(HAS_LABEL.test(line.text), `line ${line.n}: ${line.text.slice(0, 80)}`).toBe(true);
    }
  });

  it('edge-label (full scan): every bullet and table body row carries a label token', () => {
    const lines = visibleLines(readFragment());
    const offenders = [];
    for (const line of bullets(lines)) {
      if (!HAS_LABEL.test(line.text)) offenders.push(`bullet line ${line.n}`);
    }
    for (const table of tables(lines)) {
      for (const [i, row] of table.entries()) {
        if (i < 2 || isSeparator(row.cells.join('|'))) continue; // header + separator
        if (!row.cells.some((c) => HAS_LABEL.test(c))) offenders.push(`table row line ${row.n}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('edge-percent: every savings-% claim line has a calc: line within 3 lines or a HYPOTHESIS label', () => {
    const lines = visibleLines(readFragment());
    lines.forEach(({ n, text }, i) => {
      if (!PCT_SAVINGS.test(text)) return;
      if (/\[HYPOTHESIS\]/.test(text)) return;
      const hasCalc = lines
        .slice(i + 1, i + 4)
        .some((l) => /^calc:/.test(l.text.trim()));
      expect(hasCalc, `savings-% line ${n} lacks calc: within 3 lines`).toBe(true);
    });
  });

  it('edge-unknown: JSON-unknown signals are written UNKNOWN and missing is never written as 0', () => {
    const md = readFragment();
    // Largest-group verdicts and the unaudited tools stay UNKNOWN.
    expect(md).toMatch(/\[UNKNOWN\][^\n]*deepseek\/deepseek-v4\.1-flash/);
    expect(md).toMatch(/\[UNKNOWN\][^\n]*swe-2-medium/);
    expect(md).toMatch(/\[UNKNOWN\][^\n]*Codex/);
    // Absent/missing data is never equated to zero.
    expect(md).not.toMatch(/(?:absent|missing)[^\n.]{0,40}\bas 0\b/i);
    // Provider/Gateway evidence column reads "unknown" in every matrix row.
    const matrix = matrixTable(md);
    expect(matrix).toBeDefined();
    const provIdx = matrix[0].cells.findIndex((c) => /provider/i.test(c));
    expect(provIdx).toBeGreaterThan(0);
    for (const row of matrix.slice(2)) {
      expect(/unknown/i.test(row.cells[provIdx]), `provider cell of row ${row.cells[0]}`).toBe(true);
    }
  });

  it('edge-numbers: every (json:...) citation resolves and numeric ones match the JSON exactly', () => {
    const cites = allCitations(readFragment());
    expect(cites.length).toBeGreaterThanOrEqual(40);
    let numericChecked = 0;
    for (const c of cites) {
      const value = resolvePath(loadJson(c.file), c.jsonPath);
      expect(value, `unresolvable ${c.file}#${c.jsonPath} (line ${c.n})`).not.toBeUndefined();
      const num = c.token.replace(/%$/, '');
      if (/^\d+(\.\d+)?$/.test(num)) {
        numericChecked += 1;
        expect(Number(num), `${c.file}#${c.jsonPath} (line ${c.n})`).toBe(value);
      } else if (/^(UNKNOWN|HIGH|MED|LOW)$/.test(c.token)) {
        expect(c.token, `${c.file}#${c.jsonPath} (line ${c.n})`).toBe(value);
      }
    }
    expect(numericChecked).toBeGreaterThanOrEqual(5);
  });

  it('edge-matrix: one row per model in usage-provenance.json; SWE-2 and DeepSeek alias present; confidence vocabulary', () => {
    const matrix = matrixTable(readFragment());
    expect(matrix).toBeDefined();
    const header = matrix[0].cells;
    const confIdx = header.findIndex((c) => /^confidence$/i.test(c));
    const body = matrix.slice(2);
    const models = body.map((r) => r.cells[0].replace(/`/g, '').trim());
    expect(new Set(models)).toEqual(new Set(Object.keys(PROVENANCE.byModel)));
    expect(models).toContain('swe-2-medium');
    expect(models).toContain('deepseek/deepseek-v4.1-flash');
    expect(models).toContain('swe-2-high');
    expect(models).toContain('swe-2-max');
    expect(models).toContain('deepseek-flash');
    const vocab = new Set(['HIGH', 'MED', 'LOW', 'UNKNOWN']);
    for (const row of body) {
      expect(vocab.has(row.cells[confIdx]), `confidence of row ${row.cells[0]}`).toBe(true);
    }
  });
});
