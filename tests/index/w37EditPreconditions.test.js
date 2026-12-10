// V5-18 wave-3: concurrent edit preconditions, snapshot reconcile and byte-preserving safe patch.
// Temp dirs only; no network. Requirement ids are named above each case.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const INDEX = path.join(ROOT, 'template_project/.claude/ukit/index');
const { applySafePatch } = await import(path.join(INDEX, 'safe-patch.mjs'));
const { searchAnchor } = await import(path.join(INDEX, 'anchor-search.mjs'));

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w37a-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const mk = (files) => {
  const d = path.join(base, `p${n++}`); fs.mkdirSync(d, { recursive: true });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
  return d;
};
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const read = (d, f) => fs.readFileSync(path.join(d, f));

describe('V5-18 concurrent reads and writes', () => {
  // V5-18 #143 #146 a write that lands between the read and the commit is refused, the concurrent content survives
  it('a concurrent write during patch preparation is refused and the concurrent bytes are kept', async () => {
    const d = mk({ 't.js': 'const a = 1;\nconst b = 2;\n' });
    const concurrent = 'const a = 1;\nconst b = 99; // other writer\n';
    await expect(applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 5',
      beforeCommit: () => fs.writeFileSync(path.join(d, 't.js'), concurrent) })).rejects.toThrow(/changed while the patch was being prepared/);
    expect(read(d, 't.js').toString()).toBe(concurrent);
  });

  // V5-18 #148 #149 the concurrent failure has an exact recovery: re-read the digest and the same patch then succeeds
  it('after a concurrent refusal a fresh read digest lets the same patch apply on the new content', async () => {
    const d = mk({ 't.js': 'const a = 1;\nconst b = 2;\n' });
    await expect(applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 5',
      beforeCommit: () => fs.writeFileSync(path.join(d, 't.js'), 'const a = 1;\nconst b = 3;\n') })).rejects.toThrow(/re-read before patching/);
    const fresh = sha(read(d, 't.js'));
    const r = await applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 5', expectSha: fresh });
    expect(r.sha256.before).toBe(fresh);
    expect(read(d, 't.js').toString()).toBe('const a = 5;\nconst b = 3;\n');
  });

  // V5-18 #157 validation happens before the downstream write: a failed precondition never calls the commit hook
  it('anchor and occurrence validation run before the pre-commit stage is reached', async () => {
    const d = mk({ 't.js': 'x = 1;\nx = 1;\n' });
    let reached = 0;
    await expect(applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'x = 1', oldString: 'x = 1', newString: 'y',
      beforeCommit: () => { reached += 1; } })).rejects.toThrow(/Anchor is ambiguous/);
    expect(reached).toBe(0);
    expect(read(d, 't.js').toString()).toBe('x = 1;\nx = 1;\n');
  });

  // V5-18 #136 the expectSha scope control resolves a read-then-edit race before any byte is touched
  it('an expectSha from an older read is refused even when the anchor is still unique', async () => {
    const d = mk({ 't.js': 'const a = 1;\n' });
    const old = sha(read(d, 't.js'));
    fs.writeFileSync(path.join(d, 't.js'), 'const a = 1; // edited\n');
    await expect(applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 2', expectSha: old }))
      .rejects.toThrow(/Stale snapshot: file changed since expectSha/);
    expect(read(d, 't.js').toString()).toBe('const a = 1; // edited\n');
  });
});

describe('V5-18 target identity and minimal diff', () => {
  // V5-18 #137 #138 #77 a mismatched content revision is a condition to reconcile, the current matching digest is accepted
  it('a patch is accepted only for the current content revision digest', async () => {
    const d = mk({ 't.js': 'let v = 1;\n' });
    const cur = sha(read(d, 't.js'));
    await expect(applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'let v', oldString: 'v = 1', newString: 'v = 2', expectSha: 'f'.repeat(64) }))
      .rejects.toThrow(/Stale snapshot/);
    const r = await applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'let v', oldString: 'v = 1', newString: 'v = 2', expectSha: cur.toUpperCase() });
    expect(r.status).toBe('patched');
  });

  // V5-18 #306 #305 span and identity are compared before mutation: old text outside the anchor window is refused
  it('old text that lies outside the bounded anchor window is refused and the file is unchanged', async () => {
    const lines = ['target = 1;'];
    for (let i = 0; i < 20; i += 1) lines.push(`// filler ${i}`);
    lines.push('const anchorHere = 0;');
    const original = `${lines.join('\n')}\n`;
    const d = mk({ 't.js': original });
    await expect(applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'anchorHere', oldString: 'target = 1', newString: 'target = 2', contextLines: 3 }))
      .rejects.toThrow(/outside the bounded anchor window/);
    expect(read(d, 't.js').toString()).toBe(original);
  });

  // V5-18 #306 an old text that occurs twice is refused with its exact occurrence count
  it('a duplicate old text reports its occurrence count and nothing is written', async () => {
    const d = mk({ 't.js': 'const k = 1;\nfoo(); foo();\n' });
    await expect(applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'const k', oldString: 'foo()', newString: 'bar()' }))
      .rejects.toThrow('Patch old text occurrence is 2; expected exactly 1.');
    expect(read(d, 't.js').toString()).toBe('const k = 1;\nfoo(); foo();\n');
  });

  // V5-18 #323 #386 the diff is minimal and unrelated files remain byte-identical
  it('only the targeted bytes change and sibling files keep their digest', async () => {
    const d = mk({ 'a.js': 'one\nconst x = "a";\nthree\n', 'b.js': 'const x = "a";\n', 'c.md': '# notes\n' });
    const before = { b: sha(read(d, 'b.js')), c: sha(read(d, 'c.md')) };
    await applySafePatch({ projectRoot: d, filePath: 'a.js', anchor: 'one', oldString: '"a"', newString: '"z"' });
    const after = read(d, 'a.js').toString();
    const changed = after.split('\n').filter((l, i) => l !== 'one\nconst x = "a";\nthree\n'.split('\n')[i]);
    expect(changed).toEqual(['const x = "z";']);
    expect(sha(read(d, 'b.js'))).toBe(before.b);
    expect(sha(read(d, 'c.md'))).toBe(before.c);
  });

  // V5-18 #386 exact user content is inserted literally, dollar patterns are not expanded
  it('replacement text with dollar patterns lands verbatim', async () => {
    const d = mk({ 't.js': 'const s = "old";\n' });
    await applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'const s', oldString: '"old"', newString: '`$& $1 ${x}`' });
    expect(read(d, 't.js').toString()).toBe('const s = `$& $1 ${x}`;\n');
  });

  // V5-18 #198 a refused patch never loses an unrelated concurrent change in another part of the same file
  it('a refused stale patch leaves the unrelated concurrent line intact', async () => {
    const d = mk({ 't.js': 'head\nconst a = 1;\ntail\n' });
    const s0 = sha(read(d, 't.js'));
    fs.writeFileSync(path.join(d, 't.js'), 'head\nconst a = 1;\ntail edited by user\n');
    await expect(applySafePatch({ projectRoot: d, filePath: 't.js', anchor: 'const a', oldString: 'a = 1', newString: 'a = 2', expectSha: s0 })).rejects.toThrow(/Stale/);
    expect(read(d, 't.js').toString()).toContain('tail edited by user');
  });
});

describe('V5-18 encoding and newline preservation', () => {
  // V5-18 #133 a UTF-8 BOM and CRLF newlines are preserved through a patch given with LF text
  it('BOM and CRLF are preserved when the patch text uses LF', async () => {
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);
    const d = mk({});
    fs.writeFileSync(path.join(d, 'w.cs'), Buffer.concat([bom, Buffer.from('class A {\r\n  int x = 1;\r\n}\r\n')]));
    const r = await applySafePatch({ projectRoot: d, filePath: 'w.cs', anchor: 'class A', oldString: 'int x = 1;\n}', newString: 'int x = 2;\n  int y = 3;\n}' });
    const out = read(d, 'w.cs');
    expect(out.subarray(0, 3).equals(bom)).toBe(true);
    expect(out.subarray(3).toString()).toBe('class A {\r\n  int x = 2;\r\n  int y = 3;\r\n}\r\n');
    expect(r.after.profile).toMatchObject({ hasBom: true, newline: 'CRLF' });
  });

  // V5-18 #133 a file without BOM never gains one and LF stays LF
  it('a no-BOM LF file stays no-BOM LF', async () => {
    const d = mk({ 'l.js': 'a\nb\n' });
    await applySafePatch({ projectRoot: d, filePath: 'l.js', anchor: 'a', oldString: 'b', newString: 'c' });
    const out = read(d, 'l.js');
    expect(out[0]).toBe(0x61);
    expect(out.toString()).toBe('a\nc\n');
  });

  // V5-18 #65 offsets stay JS string offsets: the anchor index slices back to the anchor text in multi-byte content
  it('the reported anchor index slices back to the exact anchor in astral and accented text', async () => {
    const text = '\u{1F680}\u{1F680} déjà vu\nconst ánchor = 1;\n';
    const d = mk({ 'm.js': text });
    const r = await searchAnchor({ projectRoot: d, filePath: 'm.js', query: 'ánchor' });
    expect(r.status).toBe('unique');
    const m = r.matches[0];
    expect(text.slice(m.index, m.index + 'ánchor'.length)).toBe('ánchor');
    expect(m.line).toBe(2);
  });
});
