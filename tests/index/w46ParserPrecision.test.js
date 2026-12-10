// V5-18 wave-4: grammar selection, scoped symbols, candidate confidence and schema-versioned artifacts.
// Temp dirs only; no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const IDX = path.join(ROOT, 'template_project/.claude/ukit/index');
const core = await import(path.join(IDX, 'lib/index-core.mjs'));

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w46p-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const mk = (files) => {
  const d = path.join(base, `p${n++}`); fs.mkdirSync(d, { recursive: true });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
  return d;
};
const sym = (f, c) => core.extractSymbols(f, c).map((s) => [s.name, s.type, s.line, s.parent ?? null]);
const PY = 'class Foo:\n    def bar(self):\n        pass\n\ndef top():\n    pass\n';

describe('V5-18 grammar selection by file type', () => {
  // V5-18 #102 #110 Python source gets class, scoped method and top level function with lines
  it('a .py file yields the class, its method scoped to the class and a top function', () => {
    expect(sym('m.py', PY)).toEqual(expect.arrayContaining([['Foo', 'class', 1, null], ['bar', 'method', 2, 'Foo'], ['top', expect.any(String), 5, null]]));
  });

  // V5-18 #102 the grammar follows the extension: the same Python text in a .js file is not read as Python methods
  it('Python text in a .js file is not parsed with the Python grammar', () => {
    const names = sym('m.js', PY).map((r) => r[0]);
    expect(names).not.toContain('bar');
    expect(names).not.toContain('top');
  });

  // V5-18 #102 #113 Go methods are scoped to their receiver type
  it('a Go receiver method is scoped to its type', () => {
    const rows = sym('a.go', 'package x\n\ntype Server struct {}\n\nfunc (s *Server) Start() error {\n  return nil\n}\n\nfunc helper() {}\n');
    expect(rows).toEqual(expect.arrayContaining([['Server', 'type', 3, null], ['Start', 'method', 5, 'Server'], ['helper', expect.any(String), 9, null]]));
  });

  // V5-18 #102 Rust impl methods are scoped to the impl type
  it('a Rust impl method is scoped to the impl type', () => {
    const rows = sym('a.rs', 'pub struct Cfg {}\nimpl Cfg {\n    pub fn load() -> Self { Cfg {} }\n}\nfn main() {}\n');
    expect(rows).toEqual(expect.arrayContaining([['load', 'method', 3, 'Cfg'], ['main', expect.any(String), 5, null]]));
  });

  // V5-18 #102 Java, C sharp, Ruby and PHP methods are scoped to their class
  it('class methods in Java, C sharp, Ruby and PHP carry their class as parent', () => {
    expect(sym('A.java', 'public class A {\n  public void run() {}\n}\n')).toContainEqual(['run', 'method', 2, 'A']);
    expect(sym('a.cs', 'public class C {\n  public void M() {}\n}\n')).toContainEqual(['M', 'method', 2, 'C']);
    expect(sym('a.rb', 'class Q\n  def go\n  end\nend\n')).toContainEqual(['go', 'method', 2, 'Q']);
    expect(sym('a.php', '<?php\nclass P {\n  public function hi() {}\n}\nfunction f() {}\n')).toEqual(expect.arrayContaining([['hi', 'method', 3, 'P'], ['f', 'function', 5, null]]));
  });

  // V5-18 #101 #113 SQL columns are scoped to their table and the schema qualifier is kept
  it('SQL columns carry their table as parent and the qualified schema is retained', () => {
    const rows = core.extractSymbols('s.sql', 'CREATE TABLE app.users (\n  id int,\n  name text\n);\n');
    const users = rows.find((r) => r.name === 'users');
    expect(users.type).toBe('table');
    expect(rows.filter((r) => r.type === 'column').map((r) => [r.name, r.parent, r.line])).toEqual([['id', 'users', 2], ['name', 'users', 3]]);
    expect(rows.some((r) => r.schema === 'app')).toBe(true);
  });
});

describe('V5-18 candidate confidence', () => {
  // V5-18 #116 #108 an exact match is ready to use while a fuzzy neighbour needs confirmation
  it('exact match scores 100 without confirmation and a prefix neighbour is fuzzy and confirm-first', async () => {
    const d = mk({ 'src/a.js': 'export function alpha() {}\nexport function alphaBeta() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const r = await core.querySymbolCandidates({ rootDir: d, query: 'alpha' });
    expect(r[0]).toMatchObject({ name: 'alpha', line: 1, score: 100, confidence: 'exact', needsConfirmation: false });
    expect(r[1]).toMatchObject({ name: 'alphaBeta', confidence: 'fuzzy', needsConfirmation: true });
  });

  // V5-18 #116 a case-only difference is a normalized match below exact
  it('a case-different query resolves as normalized with score 90', async () => {
    const d = mk({ 'src/a.js': 'export function alpha() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const [top] = await core.querySymbolCandidates({ rootDir: d, query: 'ALPHA' });
    expect(top).toMatchObject({ name: 'alpha', score: 90, reason: 'normalized', needsConfirmation: false });
  });

  // V5-18 #119 #111 a misspelled query never becomes a silent substitution
  it('a misspelled query only yields fuzzy candidates that all need confirmation', async () => {
    const d = mk({ 'src/a.js': 'export function alpha() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const r = await core.querySymbolCandidates({ rootDir: d, query: 'alpa' });
    expect(r.length).toBeGreaterThan(0);
    expect(r.every((c) => c.needsConfirmation === true && c.confidence === 'fuzzy')).toBe(true);
  });

  // V5-18 #114 #115 each candidate names its producer evidence: file, line, kind and reason
  it('candidates carry file, line, kind and reason so another session can open the exact place', async () => {
    const d = mk({ 'lib/q.py': PY });
    await core.buildCodeIndex({ rootDir: d });
    const [c] = await core.querySymbolCandidates({ rootDir: d, query: 'bar' });
    expect(c).toMatchObject({ name: 'bar', filePath: 'lib/q.py', line: 2, kind: 'method', parent: 'Foo', reason: 'exact' });
  });
});

describe('V5-18 schema versioned artifacts', () => {
  // V5-18 #117 a symbols artifact from another schema version is treated as absent, not served
  it('a symbols artifact with a different schema version yields no outline and no candidates', async () => {
    const d = mk({ 'src/a.js': 'export function alpha() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const p = path.join(d, '.cache/index/symbols.json');
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    expect(j.schemaVersion).toBe(core.INDEX_SCHEMA_VERSION);
    j.schemaVersion = core.INDEX_SCHEMA_VERSION - 1;
    fs.writeFileSync(p, JSON.stringify(j));
    const out = spawnSync(process.execPath, ['--input-type=module', '-e', `const c = await import(${JSON.stringify(path.join(IDX, 'lib/index-core.mjs'))}); console.log(JSON.stringify([await c.getFileOutline({ rootDir: ${JSON.stringify(d)}, filePath: 'src/a.js' }), await c.querySymbolCandidates({ rootDir: ${JSON.stringify(d)}, query: 'alpha' })]))`], { encoding: 'utf8', timeout: 30000 });
    expect(JSON.parse(out.stdout.trim())).toEqual([[], []]);
  });

  // V5-18 #117 #118 an index written by an older schema is stale and the CLI rebuilds it before answering
  it('a whole index from an older schema is rebuilt by query-index before it answers', async () => {
    const d = mk({ 'src/a.js': 'export function alpha() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    for (const f of fs.readdirSync(path.join(d, '.cache/index'))) {
      const p = path.join(d, '.cache/index', f); const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      if ('schemaVersion' in j) { j.schemaVersion = core.INDEX_SCHEMA_VERSION - 1; fs.writeFileSync(p, JSON.stringify(j)); }
    }
    expect((await core.inspectIndexStaleness({ rootDir: d })).stale).toBe(true);
    const r = spawnSync(process.execPath, [path.join(IDX, 'query-index.mjs'), '--symbol', 'alpha', '--root', d], { encoding: 'utf8', timeout: 60000 });
    expect(r.stdout).toMatch(/stale index refreshed/);
    expect(r.stdout).toContain('alpha src/a.js:1');
    expect(JSON.parse(fs.readFileSync(path.join(d, '.cache/index/meta.json'), 'utf8')).schemaVersion).toBe(core.INDEX_SCHEMA_VERSION);
  });

  // V5-18 #119 a missing file outline is an empty list, not an error
  it('outline for a file that is not indexed is an empty list', async () => {
    const d = mk({ 'src/a.js': 'export function alpha() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    expect(await core.getFileOutline({ rootDir: d, filePath: 'src/missing.js' })).toEqual([]);
    const outline = await core.getFileOutline({ rootDir: d, filePath: 'src/a.js' });
    expect(outline).toEqual([{ line: 1, name: 'alpha', type: 'function', signature: 'export function alpha()' }]);
  });
});
