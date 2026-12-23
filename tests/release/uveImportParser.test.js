// UVE:122, UVE:562: the import scanner may stay only while it reads no import less than a parser with a syntax tree.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compare, trackedSources, treeImports } from '../../scripts/bench/uve-import-parser.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RECORD = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/uve-import-parser.json'), 'utf8'));
const PAGE = fs.readFileSync(path.join(ROOT, 'docs/design/UVE-KERNEL-DECISIONS.md'), 'utf8').split('## Syntax tree or pattern scanner')[1];

describe('imports: scanner against parser', () => {
  it('the syntax tree names every kind of literal import, and no text that only looks like one', () => {
    const code = "import a from 'a';import 'b';export * from 'c';export { d } from 'd';const e = import('e');const f = require('f');\nconst s = `import x from 'no'`; // require('no')\nimport(name);";
    expect([...treeImports(code)].sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('the comparison itself reports an import that the scanner cannot see', () => {
    const r = compare(ROOT, ['package.json'], () => new Set(['never-named-there']));
    expect(r.missing).toEqual([['package.json', 'never-named-there']]);
  });

  it('on the shipped code, scripts and tools of this repository the scanner misses no import of the parser', () => {
    const files = trackedSources(ROOT).filter((f) => /^(?:src|bin|scripts|template_project)\//.test(f) && /\.[cm]?js$/.test(f));
    const r = compare(ROOT, files, treeImports);
    expect(files.length).toBeGreaterThan(300);
    expect(r.unparsed).toBe(0);
    expect(r.imports).toBeGreaterThan(1000);
    expect(r.missing).toEqual([]);
  });

  it('the record covers four projects with their commits, and the page gives its figures', () => {
    expect(RECORD.projects).toHaveLength(4);
    const tree = RECORD.projects.map((p) => p.syntaxTree); const sum = (k) => tree.reduce((n, r) => n + r[k], 0);
    for (const p of RECORD.projects) { expect(p.commit).toMatch(/^[0-9a-f]{40}$/); expect(p.syntaxTree.missing).toEqual([]); }
    expect(PAGE).toContain(`Of ${sum('imports').toLocaleString('en-US')} imports that the syntax tree names in ${sum('files').toLocaleString('en-US')} JavaScript files`);
    expect(PAGE).toContain(`It names ${sum('extra')} more`);
    expect(RECORD.projects[0].typescript.missing).toHaveLength(2);
    expect(RECORD.projects.slice(1).flatMap((p) => p.typescript.missing)).toEqual([]);
    expect(PAGE).toContain('Python was not compared');
  });
});
