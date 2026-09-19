import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

const LIVE = 'docs/PROJECT_IMPORTANT_SPEC.md';
const ARCHIVE = 'docs/archive/specs/PROJECT_IMPORTANT_SPEC.md';
const ARCHIVE_README = 'docs/archive/specs/README.md';
const ARCHIVE_INDEX = 'docs/archive/README.md';

const read = (p) => fs.readFileSync(abs(p), 'utf8');
const lineCount = (p) => {
  const t = read(p);
  return t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
};

function walk(dir, out = []) {
  for (const e of fs.readdirSync(abs(dir), { withFileTypes: true })) {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

// Extract relative repo paths (docs/…, src/…, tests/…) referenced inside a file.
function referencedPaths(text) {
  const matches = text.match(/(?:docs|src|tests)\/[\w\-./]+/g) || [];
  return [...new Set(matches.map((m) => m.replace(/[.,;:)\]'"]+$/, '')))];
}

describe('DOC-106 — PROJECT_IMPORTANT_SPEC.md archive + live decision record', () => {
  it('archive copy exists verbatim and live record is compact', () => {
    expect(fs.existsSync(abs(ARCHIVE)), `${ARCHIVE} must exist`).toBe(true);
    const archived = read(ARCHIVE);
    expect(archived).toContain('# Specification: `PROJECT_IMPORTANT.md`');
    expect(archived).toMatch(/^## 15\./m);
    expect(archived.length).toBeGreaterThan(10000);
    expect(lineCount(LIVE)).toBeLessThanOrEqual(120);
  });

  it('live record links resolve', () => {
    const live = read(LIVE);
    const refs = referencedPaths(live);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) {
      expect(fs.existsSync(abs(ref)), `referenced path missing: ${ref}`).toBe(true);
    }
  });

  it('no src/ or tests/ comment references a missing PROJECT_IMPORTANT_SPEC path', () => {
    const files = [...walk('src'), ...walk('tests')].filter(
      (f) => f.endsWith('.js') || f.endsWith('.mjs')
    );
    const offenders = [];
    for (const file of files) {
      const text = read(file);
      for (const m of text.match(/[\w\-./]*PROJECT_IMPORTANT_SPEC\.md/g) || []) {
        // Bare filename or docs/… path → resolve relative to docs/ as authors intend.
        const candidate = m.includes('/') ? m : `docs/${m}`;
        const liveAlias = candidate === 'docs/PROJECT_IMPORTANT_SPEC.md';
        if (!fs.existsSync(abs(candidate)) && !liveAlias) {
          offenders.push(`${file}: ${m}`);
        }
      }
    }
    expect(offenders, offenders.join('\n')).toEqual([]);
  });

  it('live file is a decision record, not a redirect stub', () => {
    const live = read(LIVE);
    expect(live).toContain('ACCEPTED');
    expect(live).toContain(ARCHIVE);
    const bullets = live.split('\n').filter((l) => /^\s*[-*]\s+/.test(l));
    expect(bullets.length).toBeGreaterThanOrEqual(4);
  });

  it('archive indexes are present and point at the archived spec', () => {
    expect(fs.existsSync(abs(ARCHIVE_README)), `${ARCHIVE_README} must exist`).toBe(true);
    expect(read(ARCHIVE_README)).toContain('PROJECT_IMPORTANT_SPEC.md');
    expect(read(ARCHIVE_INDEX)).toContain('specs/');
  });
});
