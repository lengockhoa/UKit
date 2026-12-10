import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { traceTwin } from '../../scripts/audit/twin-trace.mjs';

const REPO = path.resolve(import.meta.dirname, '../..');
const dirs = [];
function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'w72tt-'));
  dirs.push(root);
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

const CANON = { 'template_project/.claude/ukit/a.mjs': 'export const a = 1;\n' };
const TWIN = { 'src/a.js': "export * from '../template_project/.claude/ukit/a.mjs';\n" };

describe('twin trace before dedup', () => {
  // V5-13 #21
  it('reports production callers before a canonical is chosen', () => {
    const root = fixture({ ...CANON, ...TWIN, 'src/use.js': "import { a } from './a.js';\nexport default a;\n", 'tests/a.test.js': "import './../src/a.js';\n" });
    const r = traceTwin(root, 'src/a.js');
    expect(r.canonical).toEqual(['template_project/.claude/ukit/a.mjs']);
    expect(r.callers).toEqual(['src/use.js']);
    expect(r.tests).toEqual(['tests/a.test.js']);
    expect(r.verdict).toBe('rewire-callers-first');
  });

  // V5-13 #21
  it('says tests must be repointed first when only tests import the twin, and removable when nothing does', () => {
    const t = fixture({ ...CANON, ...TWIN, 'tests/a.test.js': "import '../src/a.js';\n" });
    expect(traceTwin(t, 'src/a.js').verdict).toBe('repoint-tests-first');
    const n = fixture({ ...CANON, ...TWIN });
    expect(traceTwin(n, 'src/a.js').verdict).toBe('removable');
  });

  // V5-13 #21
  it('refuses to call a wrapper with its own logic or a non-twin a duplicate', () => {
    const w = fixture({ ...CANON, 'src/a.js': "export * from '../template_project/.claude/ukit/a.mjs';\nexport const extra = 2;\n" });
    expect(traceTwin(w, 'src/a.js').verdict).toBe('wrapper-has-own-logic');
    const n = fixture({ 'src/b.js': 'export const b = 1;\n' });
    expect(traceTwin(n, 'src/b.js').verdict).toBe('not-a-twin');
  });

  // V5-13 #245
  it('finds a real managed duplicate in the repo whose behavior is the canonical module', async () => {
    const r = traceTwin(REPO, 'src/index/queryIndex.js');
    expect(r.pureReexport).toBe(true);
    expect(r.canonical).toEqual(['template_project/.claude/ukit/index/lib/index-core.mjs']);
    const twin = await import(path.join(REPO, 'src/index/queryIndex.js'));
    const canon = await import(path.join(REPO, r.canonical[0]));
    const names = Object.keys(twin).filter((k) => k !== 'default');
    expect(names.length).toBeGreaterThan(0);
    for (const k of names) expect(twin[k]).toBe(canon[k]);
  });
});
