import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const read = (p) => fs.readFileSync(abs(p), 'utf8');
const lineCount = (p) => {
  const t = read(p);
  return t.split('\n').length - (t.endsWith('\n') ? 1 : 0);
};

const STUBS = ['docs/BUGFIX.md', 'docs/BUG_TEMPLATE.md', 'docs/BUG_METRICS.md'];
const TEMPLATE_STUBS = STUBS.map((p) => `template_project/${p}`);
const TEMPLATE_INDEX = 'template_project/docs/BUG_INDEX.md';

describe('DOC-205 — consolidated bug docs (repo)', () => {
  it('docs/BUG_INDEX.md contains the absorbed sections and register markers', () => {
    const text = read('docs/BUG_INDEX.md');
    for (const marker of [
      '## Bugfix SOP',
      '## Intake Template',
      '## Metrics Baseline',
      'Files changed:',
    ]) {
      expect(text, `missing marker: ${marker}`).toContain(marker);
    }
  });

  it.each(STUBS)('%s is a ≤6-line stub redirecting to docs/BUG_INDEX.md', (p) => {
    expect(fs.existsSync(abs(p)), `${p} must exist`).toBe(true);
    expect(lineCount(p), `${p} must be ≤6 lines`).toBeLessThanOrEqual(6);
    expect(read(p)).toContain('BUG_INDEX.md');
  });
});

describe('DOC-205 — consolidated bug docs (templates parity)', () => {
  it('template_project/docs/BUG_INDEX.md carries the same sections', () => {
    const text = read(TEMPLATE_INDEX);
    for (const marker of [
      '## Bugfix SOP',
      '## Intake Template',
      '## Metrics Baseline',
      'Files changed:',
    ]) {
      expect(text, `missing marker: ${marker}`).toContain(marker);
    }
  });

  it.each(TEMPLATE_STUBS)('%s is a ≤6-line stub redirecting to docs/BUG_INDEX.md', (p) => {
    expect(fs.existsSync(abs(p)), `${p} must exist`).toBe(true);
    expect(lineCount(p), `${p} must be ≤6 lines`).toBeLessThanOrEqual(6);
    expect(read(p)).toContain('BUG_INDEX.md');
  });
});
