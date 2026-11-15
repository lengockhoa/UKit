import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const read = (p) => fs.readFileSync(abs(p), 'utf8');
const lines = (p) => read(p).split('\n').length - (read(p).endsWith('\n') ? 1 : 0);

const WORKLOG = 'docs/WORKLOG.md';
const ARCHIVE = 'docs/WORKLOG_ARCHIVE.md';
const MEMORY = 'docs/MEMORY.md';

function titles(text) {
  return text.split('\n').filter((l) => /^## 20\d{2}-/.test(l));
}

describe('WORKLOG rotation (DOC-105)', () => {
  it('WORKLOG.md is within the 600-line budget', () => {
    expect(lines(WORKLOG)).toBeLessThanOrEqual(600);
  });

  it('keeps header and Budget rules paragraph', () => {
    const t = read(WORKLOG);
    expect(t.startsWith('# Worklog')).toBe(true);
    expect(t).toContain('Budget rules: keep this file under');
  });

  it('no entry title exists in both WORKLOG.md and WORKLOG_ARCHIVE.md', () => {
    const live = titles(read(WORKLOG));
    const arch = fs.existsSync(abs(ARCHIVE)) ? titles(read(ARCHIVE)) : [];
    const seen = new Set();
    for (const t of [...live, ...arch]) {
      expect(seen.has(t), `duplicate entry title across files: ${t}`).toBe(false);
      seen.add(t);
    }
    expect(live.length + arch.length).toBeGreaterThan(0);
  });

  // WORKLOG_ARCHIVE.md is gitignored + `local_only` in manifests/documentation.yaml:
  // absent on a clean checkout is valid. When present it must be well-formed.
  it.skipIf(!fs.existsSync(abs(ARCHIVE)))('WORKLOG_ARCHIVE.md (when present) has archive header and moved titles', () => {
    const t = read(ARCHIVE);
    expect(t.startsWith('# Worklog Archive')).toBe(true);
    expect(titles(t).length).toBeGreaterThanOrEqual(1);
  });

  it.skipIf(!fs.existsSync(abs(ARCHIVE)))('rotation moved — never dropped — DOC-105 entries into the archive', () => {
    // Regression for C25 review finding: rotated entries must exist in the archive,
    // not vanish from both files. These titles were rotated by DOC-105 (TASK-001).
    const arch = read(ARCHIVE);
    for (const marker of [
      '(C16, 2.3.21)',
      '(C15, 2.3.20)',
      '(C14, 2.3.19)',
      '(C13, 2.3.18)',
    ]) {
      expect(arch, `rotated title missing from archive: ${marker}`).toContain(marker);
    }
  });
});

describe('MEMORY.md cleanup (DOC-105)', () => {
  it('has no stale session handoff and required headings present', () => {
    const t = read(MEMORY);
    expect(t).not.toMatch(/^## Session Handoff/m);
    expect(t).not.toMatch(/^## Completed Milestones/m);
    for (const h of [
      '## Protocol',
      '## Architecture Decisions',
      '## Active Constraints',
      '## Known Bugs & Root Causes',
      '## Open Risks',
    ]) {
      expect(t, `missing heading ${h}`).toContain(h);
    }
    expect(lines(MEMORY)).toBeLessThanOrEqual(200);
  });

  it('retains durable decisions verbatim', () => {
    // 3.5.4: docs/MEMORY.md is the capped core (one line per item); the verbatim
    // detail lives in docs/memory/*.md. Durable decisions must survive across both.
    const core = read(MEMORY);
    const dated = core.split('\n').filter((l) => /^- \[20\d{2}-/.test(l));
    expect(dated.length).toBeGreaterThanOrEqual(20);
    const detailDir = abs('docs/memory');
    const detail = fs.readdirSync(detailDir).filter((n) => n.endsWith('.md')).sort()
      .map((n) => fs.readFileSync(path.join(detailDir, n), 'utf8'));
    const all = [core, ...detail].join('\n');
    expect(all).toContain('`PROJECT_IMPORTANT.md` ownership contract');
    expect(all).toContain('fail-closed');
    expect(all).toContain('deadline');
  });

  // Uses the product check (`ukit memory check`, missing-detail) rather than a second regex.
  it('every "Detail: `docs/memory/<file>`" pointer in the core resolves to an existing file', async () => {
    const { missingDetailPointers } = await import('../../src/core/memory/memoryCheck.js');
    expect(read(MEMORY)).toMatch(/Detail:\s+`docs\/memory\//);
    expect(await missingDetailPointers(root, read(MEMORY))).toEqual([]);
  });

  it('the pointer check reports a pointer at a missing file (fixture)', async () => {
    const { missingDetailPointers } = await import('../../src/core/memory/memoryCheck.js');
    const fixture = '- note. Detail: `docs/memory/bugs.md`\n- other. Detail: `docs/memory/no-such-file.md`\n';
    const bad = await missingDetailPointers(root, fixture);
    expect(bad.map((b) => b.rel)).toEqual(['docs/memory/no-such-file.md']);
  });
});
