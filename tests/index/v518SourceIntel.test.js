// V5-18 closure: source discovery, incremental invalidation and deterministic edit preconditions.
// Temp dirs only; no network. Requirement ids are named above each case.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const INDEX = path.join(ROOT, 'template_project/.claude/ukit/index');
const core = await import(path.join(INDEX, 'lib/index-core.mjs'));
const { applySafePatch } = await import(path.join(INDEX, 'safe-patch.mjs'));
const { searchAnchor } = await import(path.join(INDEX, 'anchor-search.mjs'));

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-v518b-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const mk = (files) => {
  const d = path.join(base, `p${n++}`); fs.mkdirSync(d, { recursive: true });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
  return d;
};
const names = async (d, q) => (await core.querySymbolCandidates({ rootDir: d, query: q })).filter((c) => c.name === q).map((c) => c.filePath).sort();
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

describe('V5-18 discovery and incremental invalidation', () => {
  // V5-18 #21 stale result reproduction: deleting a file while others are unchanged must not leave its symbols answering
  it('a full rebuild after deleting one source file no longer returns that file symbol (stale result regression)', async () => {
    const d = mk({ 'gone.js': 'export function lone() { return 1; }\n', 'keep.js': 'export function keep() { return 2; }\n' });
    await core.buildCodeIndex({ rootDir: d });
    expect(await names(d, 'lone')).toEqual(['gone.js']);
    fs.rmSync(path.join(d, 'gone.js'));
    const sum = await core.buildCodeIndex({ rootDir: d });
    expect(sum.fileCount).toBe(1);
    expect(await names(d, 'lone')).toEqual([]);
    expect(await names(d, 'keep')).toEqual(['keep.js']);
    const stored = JSON.parse(fs.readFileSync(path.join(d, '.cache/index/symbols.json'), 'utf8'));
    expect(stored.items.map((s) => s.name)).toEqual(['keep']);
  });

  // V5-18 #302 duplicate symbol names in one project stay distinct candidates that need confirmation
  it('duplicate symbol names in one project return every definition flagged needsConfirmation', async () => {
    const d = mk({ 'a/x.js': 'export function render(a) {\n  return a;\n}\n', 'b/y.js': 'export function render(b) {\n  return b + 1;\n}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const hits = (await core.querySymbolCandidates({ rootDir: d, query: 'render' })).filter((c) => c.name === 'render');
    expect(hits.map((h) => h.filePath).sort()).toEqual(['a/x.js', 'b/y.js']);
    expect(hits.every((h) => h.needsConfirmation === true && h.line === 1)).toBe(true);
  });

  // V5-18 #303 nested symbols: class members are indexed with their own line
  it('a nested method and a private function are indexed with their own kind and line', async () => {
    const d = mk({ 'k.js': 'export class Box {\n  open() { return 1; }\n}\nfunction hidden() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const outline = await core.getFileOutline({ rootDir: d, filePath: 'k.js' });
    const rows = Array.isArray(outline) ? outline : outline.symbols ?? outline.items ?? outline;
    const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(byName.open).toMatchObject({ type: 'method', line: 2 });
    expect(byName.hidden).toMatchObject({ type: 'local-function', line: 4 });
  });

  // V5-18 #304 #247 #105 #106 unsupported grammar: no guessed symbol, literal fallback finds the exact file and line
  it('an unsupported grammar yields no guessed symbol and a bounded literal fallback finds it', async () => {
    const d = mk({ 'c.zig': 'const a = 1;\npub fn zigRender() void {}\n', 'x.js': 'export function other() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    expect(await core.querySymbolCandidates({ rootDir: d, query: 'zigRender' })).toEqual([]);
    const rows = await core.boundedSourceSearch({ rootDir: d, query: 'zigRender', engine: 'walk', limit: 3 });
    expect(rows).toEqual([]); // .zig is not a searchable extension: unsupported stays explicit, never guessed
    fs.writeFileSync(path.join(d, 'notes.md'), 'intro\nzigRender lives in c.zig\n');
    const md = await core.boundedSourceSearch({ rootDir: d, query: 'zigRender', engine: 'walk', limit: 3 });
    expect(md).toEqual([{ filePath: 'notes.md', line: 2, reason: 'fallback-search' }]);
    expect(md.truncated).toEqual([]);
  });

  // V5-18 #366 malformed input: a syntax-broken file does not stop later files or other symbols from indexing
  it('a malformed source file does not prevent other files from being indexed', async () => {
    const d = mk({ 'bad.js': 'export function broken( {{{ \n', 'ok.js': 'export function fine() { return 1; }\n' });
    const sum = await core.buildCodeIndex({ rootDir: d });
    expect(sum.fileCount).toBe(2);
    expect(await names(d, 'fine')).toEqual(['ok.js']);
  });

  // V5-18 #63 dirty changes validate the index: a same-size content edit still refreshes the symbol
  it('a same-size content edit is detected and re-parsed', async () => {
    const d = mk({ 'm.js': 'export function aaaa() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const before = fs.statSync(path.join(d, 'm.js'));
    fs.writeFileSync(path.join(d, 'm.js'), 'export function bbbb() {}\n');
    fs.utimesSync(path.join(d, 'm.js'), before.atime, before.mtime); // same size and mtime: only the digest differs
    await core.buildCodeIndex({ rootDir: d });
    expect(await names(d, 'bbbb')).toEqual(['m.js']);
    expect(await names(d, 'aaaa')).toEqual([]);
  });

  // V5-18 #82 invalidation scope comes from the actual change: one edit re-parses one file
  it('editing one file re-parses only that file and reuses the rest', async () => {
    const files = { 'e.js': 'export function e1() {}\n' };
    for (let i = 0; i < 6; i += 1) files[`f${i}.js`] = `export function f${i}() {}\n`;
    const d = mk(files);
    await core.buildCodeIndex({ rootDir: d });
    fs.writeFileSync(path.join(d, 'e.js'), 'export function e2() {}\n');
    const sum = await core.buildCodeIndex({ rootDir: d, changedFiles: ['e.js'] });
    expect(sum.parsedFiles).toEqual(['e.js']);
    expect(sum.reusedCodeFileCount).toBe(6);
    expect(await names(d, 'e2')).toEqual(['e.js']);
    expect(await names(d, 'e1')).toEqual([]);
  });
});

describe('V5-18 deterministic edit preconditions', () => {
  const patch = (d, file, extra) => applySafePatch({ projectRoot: d, filePath: file, ...extra });

  // V5-18 #264 exact line, span and digest per occurrence, offsets stay JS string offsets across multi-byte text
  it('anchor search reports exact line, offset and file digest per occurrence in CRLF multi-byte text', async () => {
    const text = '// \u{1F600} hế\r\nconst a = "x";\r\nconst b = "x";\r\n';
    const d = mk({ 'u.js': text });
    const r = await searchAnchor({ projectRoot: d, filePath: 'u.js', query: '"x"' });
    expect(r.status).toBe('ambiguous');
    expect(r.matches.map((m) => m.line)).toEqual([2, 3]);
    expect(r.matches.map((m) => m.index)).toEqual([text.indexOf('"x"'), text.lastIndexOf('"x"')]);
    expect(r.profile.sha256).toBe(sha(path.join(d, 'u.js')));
    expect(r.profile.newline).toBe('CRLF');
  });

  // V5-18 #122 #187 the operation is bound to the project: a path outside the root is refused with a named reason
  it('a patch target outside the project root is refused with an actionable reason and nothing is written', async () => {
    const d = mk({ 'in.js': 'const a = 1;\n' });
    const outside = path.join(base, `outside${n++}.js`);
    fs.writeFileSync(outside, 'const a = 1;\n');
    await expect(patch(d, outside, { anchor: 'const a', oldString: 'a = 1', newString: 'a = 2' })).rejects.toThrow(/escapes project root/);
    expect(fs.readFileSync(outside, 'utf8')).toBe('const a = 1;\n');
  });

  // V5-18 #184 #124 outdated snapshot, non-text target and unrelated path are three distinct refusals
  it('stale snapshot, binary target and missing anchor produce three distinct failure reasons', async () => {
    const d = mk({ 't.js': 'const a = 1;\n' });
    fs.writeFileSync(path.join(d, 'bin.dat'), Buffer.from([0, 255, 254, 0, 1, 2]));
    const reasons = [];
    for (const run of [
      () => patch(d, 't.js', { anchor: 'const a', oldString: 'a = 1', newString: 'a = 2', expectSha: '0'.repeat(64) }),
      () => patch(d, 'bin.dat', { anchor: 'x', oldString: 'x', newString: 'y' }),
      () => patch(d, 't.js', { anchor: 'nothing here', oldString: 'a = 1', newString: 'a = 2' }),
    ]) {
      try { await run(); reasons.push('none'); } catch (e) { reasons.push(e.message); }
    }
    expect(reasons[0]).toMatch(/Stale snapshot/);
    expect(reasons[1]).toMatch(/not strict UTF-8/);
    expect(reasons[2]).toMatch(/Anchor is not-found/);
    expect(new Set(reasons).size).toBe(3);
    expect(fs.readFileSync(path.join(d, 't.js'), 'utf8')).toBe('const a = 1;\n');
  });

  // V5-18 #125 #127 minimal transactional change: only the target bytes change, no temp files remain, post-edit content verified
  it('a patch changes only the targeted text, leaves no temp file and the result is readable back', async () => {
    const original = 'line one\nconst a = 1;\nline three\n';
    const d = mk({ 'src/t.js': original });
    const r = await patch(d, 'src/t.js', { anchor: 'const a', oldString: 'a = 1', newString: 'a = 22' });
    expect(r.status).toBe('patched');
    expect(fs.readFileSync(path.join(d, 'src/t.js'), 'utf8')).toBe(original.replace('a = 1', 'a = 22'));
    expect(fs.readdirSync(path.join(d, 'src'))).toEqual(['t.js']);
    expect(r.sha256.after).toBe(sha(path.join(d, 'src/t.js')));
  });

  // V5-18 #366 malformed input: missing required arguments are rejected before any read or write
  it('missing anchor or old text is rejected up front', async () => {
    const d = mk({ 't.js': 'x\n' });
    await expect(patch(d, 't.js', { oldString: 'x' })).rejects.toThrow(/Missing --anchor/);
    await expect(patch(d, 't.js', { anchor: 'x' })).rejects.toThrow(/Missing --old/);
    await expect(patch(d, '', { anchor: 'x', oldString: 'x' })).rejects.toThrow(/Missing --file/);
  });
});
