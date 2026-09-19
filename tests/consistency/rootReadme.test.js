import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const README = 'README.md';
const CONTEXT_BUDGET = 'docs/CONTEXT_BUDGET.md';

function readFile(p) {
  return fs.readFileSync(abs(p), 'utf8');
}

describe('root README user-first refactor (DOC-107)', () => {
  it('README.md carries zero vX.Y.Z literals', () => {
    const content = readFile(README);
    const matches = content.match(/v\d+\.\d+\.\d+/g);
    expect(matches).toBeNull();
  });

  it('install path is prominent', () => {
    const lines = readFile(README).split('\n');
    const installIdx = lines.findIndex((l) => l.includes('ukit install'));
    expect(installIdx).toBeGreaterThanOrEqual(0);
    expect(installIdx).toBeLessThanOrEqual(59); // within first ~60 lines
    const before = lines.slice(0, installIdx).join('\n');
    expect(before).toContain('npm install -g @ngockhoale/ukit');
  });

  it('every relative .md link in README.md resolves', () => {
    const content = readFile(README);
    const linkRe = /\]\(([^)]+\.md)\)/g;
    const missing = [];
    let m;
    while ((m = linkRe.exec(content)) !== null) {
      const target = m[1];
      if (/^(https?:)?\/\//.test(target) || target.startsWith('mailto:')) continue;
      const clean = target.split('#')[0];
      if (!clean) continue;
      if (!fs.existsSync(abs(clean))) missing.push(target);
    }
    expect(missing).toEqual([]);
  });

  it('docs/CONTEXT_BUDGET.md exists with the moved section and README links it', () => {
    expect(fs.existsSync(abs(CONTEXT_BUDGET))).toBe(true);
    const cb = readFile(CONTEXT_BUDGET);
    expect(cb).toContain('Retuning The Context Budget');
    expect(cb).toContain('hardCapTokens');
    expect(cb).toContain('autoCompactWindowRatio');
    expect(readFile(README)).toContain('docs/CONTEXT_BUDGET.md');
  });

  it('maintainer internals are linked, not duplicated', () => {
    const content = readFile(README);
    expect(content).not.toContain('tokenThreshold');
    expect(content).not.toContain('CLAUDE_CODE_AUTO_COMPACT_WINDOW');
    expect(content).not.toContain('UKit v');
  });
});
