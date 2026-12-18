// V5-18 wave-6 (agent 5): stale baseline across worktrees, explicit ambiguity/unsupported conditions,
// controlled partial edit error, malformed input on both the JS and native candidates.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripCommentsStringAware } from '../../src/index/buildIndex.js';
import { nativeStripFiles, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from '../native/helpers/hostBinary.js';

const INDEX = path.resolve(import.meta.dirname, '..', '..', 'template_project', '.claude', 'ukit', 'index');
const core = await import(path.join(INDEX, 'lib', 'index-core.mjs'));
const { applySafePatch } = await import(path.join(INDEX, 'safe-patch.mjs'));

const dirs = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w65sf-'))); dirs.push(d); return d; };
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
beforeEach(() => resetNativeBackendCache());
afterEach(() => {
  for (const [k, v] of [['UKIT_NATIVE', saved.n], ['UKIT_NATIVE_BIN', saved.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetNativeBackendCache();
  while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true });
});
const symbols = async (root, query) => (await core.querySymbolCandidates({ rootDir: root, query })).filter((c) => c.name === query);

describe('V5-18 stale result baseline across worktrees', () => {
  // V5-18 #21
  it('a cache carried over from another worktree reproduces a stale line, and a refresh in the real worktree corrects it', async () => {
    const a = mk(); const b = mk();
    fs.writeFileSync(path.join(a, 'calc.js'), 'export function computeTotal(a, b) {\n  return a + b;\n}\n');
    fs.writeFileSync(path.join(b, 'calc.js'), '// v2\n// extra\nexport function computeTotal(items, t) {\n  return items.length * t;\n}\n');
    await core.buildCodeIndex({ rootDir: a });
    // Baseline: B inherits A's index cache (same symbol name, different worktree) and answers with A's line.
    fs.cpSync(path.join(a, '.cache'), path.join(b, '.cache'), { recursive: true });
    const stale = await symbols(b, 'computeTotal');
    expect(stale).toHaveLength(1);
    expect(stale[0].line).toBe(1); // stale: B's declaration is on line 3
    // The fix path: indexing B itself yields B's own line and A is untouched.
    await core.buildCodeIndex({ rootDir: b });
    expect((await symbols(b, 'computeTotal'))[0].line).toBe(3);
    expect((await symbols(a, 'computeTotal'))[0].line).toBe(1);
  });
});

describe('V5-18 ambiguous and unsupported input are explicit conditions', () => {
  // V5-18 #105
  it('a partial symbol name matching several declarations is reported fuzzy and needs confirmation, never exact', async () => {
    const r = mk();
    fs.writeFileSync(path.join(r, 'a.js'), 'export function computeTotal(a) { return a; }\nexport function computeTotals(a) { return a; }\n');
    await core.buildCodeIndex({ rootDir: r });
    const hits = await core.querySymbolCandidates({ rootDir: r, query: 'compute' });
    expect(hits.map((h) => h.name).sort()).toEqual(['computeTotal', 'computeTotals']);
    for (const h of hits) expect(h).toMatchObject({ confidence: 'fuzzy', needsConfirmation: true });
    const exact = await core.querySymbolCandidates({ rootDir: r, query: 'computeTotal' });
    expect(exact.find((h) => h.name === 'computeTotal')).toMatchObject({ confidence: 'exact', needsConfirmation: false });
  });

  // V5-18 #105
  it('a patch with a repeated anchor names the ambiguity and a non UTF-8 target is refused as unsupported, both leaving the bytes intact', async () => {
    const r = mk();
    const dup = path.join(r, 'dup.js');
    fs.writeFileSync(dup, 'const a = 1;\nconst b = 1;\n');
    const bin = path.join(r, 'blob.bin');
    fs.writeFileSync(bin, Buffer.from([0x61, 0xff, 0xfe, 0x00, 0x62]));
    const dupBefore = fs.readFileSync(dup); const binBefore = fs.readFileSync(bin);
    await expect(applySafePatch({ projectRoot: r, filePath: 'dup.js', anchor: '= 1;', oldString: 'const a = 1;', newString: 'const a = 2;' })).rejects.toThrow(/Anchor is ambiguous/);
    await expect(applySafePatch({ projectRoot: r, filePath: 'blob.bin', anchor: 'a', oldString: 'a', newString: 'c' })).rejects.toThrow(/not strict UTF-8 text/);
    expect(fs.readFileSync(dup).equals(dupBefore)).toBe(true);
    expect(fs.readFileSync(bin).equals(binBefore)).toBe(true);
  });
});

describe('V5-18 controlled partial error during an edit', () => {
  // V5-18 #385
  it('an error raised right before the write leaves the file byte-identical and the same patch then applies cleanly', async () => {
    const r = mk();
    const f = path.join(r, 'm.js');
    fs.writeFileSync(f, 'export function f() {\n  return 1;\n}\n');
    const before = fs.readFileSync(f);
    const patch = { projectRoot: r, filePath: 'm.js', anchor: 'export function f()', oldString: 'return 1;', newString: 'return 2;' };
    await expect(applySafePatch({ ...patch, beforeCommit: () => { throw new Error('injected partial failure'); } })).rejects.toThrow(/injected partial failure/);
    expect(fs.readFileSync(f).equals(before)).toBe(true);
    const ok = await applySafePatch(patch);
    expect(ok.status).toBe('patched');
    expect(fs.readFileSync(f, 'utf8')).toBe('export function f() {\n  return 2;\n}\n');
  });
});

const hostBin = resolveHostBinary();
describe.skipIf(!hostBin)('V5-18 malformed input on both candidates', () => {
  const MALFORMED = {
    'unterminated-string.js': "const a = 'abc\n// still a comment?\nimport z from 'z'\n",
    'unterminated-block.js': 'const a = 1; /* never closed\nimport q from "q"\n',
    'unterminated-template.js': 'const a = `x ${ y // c\n',
    'stray-braces.js': '}}} // c\n{{{ /* d */\n',
    'lone-slash.js': '/\n//\n/*/\n',
    'empty.js': '',
  };
  // V5-18 #366
  it('the JS reference and the native binary return identical text for every malformed source', async () => {
    const root = mk();
    for (const [n, c] of Object.entries(MALFORMED)) fs.writeFileSync(path.join(root, n), c);
    const rels = Object.keys(MALFORMED);
    process.env.UKIT_NATIVE = ''; process.env.UKIT_NATIVE_BIN = hostBin; resetNativeBackendCache();
    const native = await nativeStripFiles(root, rels, { maxBytes: 1024 * 1024 });
    expect(native.size).toBe(rels.length);
    for (const rel of rels) {
      const js = stripCommentsStringAware(fs.readFileSync(path.join(root, rel), 'utf8'));
      expect(native.get(rel), rel).toBe(js);
    }
    expect(native.get('unterminated-block.js')).not.toContain('never closed');
  });

  // V5-18 #366
  it('unsupported inputs are left to the JS candidate by native: invalid bytes still match JS, missing and escaping paths are not claimed', async () => {
    const root = mk(); const outside = mk();
    fs.writeFileSync(path.join(root, 'bin.js'), Buffer.from([0x61, 0xff, 0xfe, 0x2f, 0x2f, 0x0a, 0x62]));
    fs.writeFileSync(path.join(outside, 's.js'), 'secret // c');
    fs.symlinkSync(path.join(outside, 's.js'), path.join(root, 'esc.js'));
    process.env.UKIT_NATIVE = ''; process.env.UKIT_NATIVE_BIN = hostBin; resetNativeBackendCache();
    const native = await nativeStripFiles(root, ['bin.js', 'missing.js', 'esc.js'], { maxBytes: 1024 });
    expect(native.get('bin.js')).toBe(stripCommentsStringAware(fs.readFileSync(path.join(root, 'bin.js'), 'utf8')));
    expect(native.has('missing.js')).toBe(false);
    expect(native.has('esc.js')).toBe(false);
  });
});
