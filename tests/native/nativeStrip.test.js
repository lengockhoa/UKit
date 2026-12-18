// Native `strip` capability: parity with the JS stripCommentsStringAware reference,
// containment/size fallbacks, and index output equivalence with UKIT_NATIVE=0.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripCommentsStringAware, buildCodeIndex } from '../../src/index/buildIndex.js';
import { nativeStripFiles, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';

const repo = path.resolve(import.meta.dirname, '..', '..');
const hostBin = resolveHostBinary();
const hasHost = Boolean(hostBin);
const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-strip-'))); tmps.push(d); return d; };
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
function useBin(bin) { process.env.UKIT_NATIVE = ''; process.env.UKIT_NATIVE_BIN = bin; resetNativeBackendCache(); }
beforeEach(() => resetNativeBackendCache());
afterEach(() => {
  for (const [k, v] of [['UKIT_NATIVE', saved.n], ['UKIT_NATIVE_BIN', saved.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetNativeBackendCache();
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});

const SAMPLES = {
  'a.js': "import x from './x.js'; // trailing\n/* block */ import('./y.js');\nconst r = require('./z');\n",
  'strings.js': "const s = '// not a comment'; const t = \"/* nope */\"; const u = `a ${b /* c */} // d`;\n",
  'regex.js': "const re = /\\/\\/[/]x/g; // c\nif (a / b / c) return /x\\/*/.test(s); // d\n",
  'kw.js': "xreturn /a/ // c\nreturn /b/ // d\ntypeof /c/ /* e */\n",
  'unicode.js': "// lỗi  \nconst a = 'xin chào'; /* İ */ const b = 1; // c\n",
  'crlf.js': "a // c\r\nb /* x\r\n y */ c\r\n",
  'unterminated.js': "const a = 'abc\n// still in string?\nimport z from 'z'\n",
  'tpl.js': "const a = `x ${ `y ${z}` } // k`; // real\n",
  'empty.js': '',
  'bom.js': '﻿// c\nimport q from "q"\n',
};

describe.skipIf(!hasHost)('native strip parity with stripCommentsStringAware', () => {
  it('matches the JS reference byte for byte on edge-case sources', async () => {
    const root = mk();
    for (const [n, c] of Object.entries(SAMPLES)) fs.writeFileSync(path.join(root, n), c);
    fs.writeFileSync(path.join(root, 'bin.js'), Buffer.from([0x61, 0xff, 0xfe, 0x2f, 0x2f, 0x0a, 0x62]));
    const rels = [...Object.keys(SAMPLES), 'bin.js'];
    useBin(hostBin);
    const native = await nativeStripFiles(root, rels, { maxBytes: 1024 * 1024 });
    expect(native.size).toBe(rels.length);
    for (const rel of rels) {
      expect(native.get(rel), rel).toBe(stripCommentsStringAware(fs.readFileSync(path.join(root, rel), 'utf8')));
    }
  });

  it('matches the JS reference on every JS-like source in this repo', async () => {
    const rels = fs.readdirSync(path.join(repo, 'src', 'index')).filter((f) => f.endsWith('.js')).map((f) => `src/index/${f}`);
    useBin(hostBin);
    const native = await nativeStripFiles(repo, rels, { maxBytes: 8 * 1024 * 1024 });
    for (const rel of rels) expect(native.get(rel), rel).toBe(stripCommentsStringAware(fs.readFileSync(path.join(repo, rel), 'utf8')));
  });

  it('leaves over-cap, missing, directory, escaping symlink and bad paths to JS', async () => {
    const root = mk();
    const outside = mk();
    fs.writeFileSync(path.join(root, 'big.js'), '// c\n'.repeat(1000));
    fs.writeFileSync(path.join(root, 'ok.js'), 'a // c');
    fs.mkdirSync(path.join(root, 'dir'));
    fs.writeFileSync(path.join(outside, 's.js'), 'secret // c');
    fs.symlinkSync(path.join(outside, 's.js'), path.join(root, 'esc.js'));
    useBin(hostBin);
    const native = await nativeStripFiles(root, ['big.js', 'nope.js', 'dir', 'esc.js', '../x.js', '/etc/hosts', 'ok.js'], { maxBytes: 1024 });
    expect([...native.keys()]).toEqual(['ok.js']);
    expect(native.get('ok.js')).toBe('a ');
  });

  it('returns null without the backend or when disabled', async () => {
    process.env.UKIT_NATIVE = '0'; resetNativeBackendCache();
    expect(await nativeStripFiles(repo, ['package.json'], { maxBytes: 1024 })).toBeNull();
    expect(await nativeStripFiles(repo, [], { maxBytes: 1024 })).toBeNull();
  });

  it('buildCodeIndex imports are identical with native and UKIT_NATIVE=0', async () => {
    const root = mk();
    fs.mkdirSync(path.join(root, 'src'));
    for (const [n, c] of Object.entries(SAMPLES)) fs.writeFileSync(path.join(root, 'src', n), c);
    fs.writeFileSync(path.join(root, 'src', 'cmp.vue'), '<script>\nimport a from "./a.js" // c\n</script>\n');
    const read = () => JSON.stringify(JSON.parse(fs.readFileSync(path.join(root, '.cache', 'index', 'imports.json'), 'utf8')).items);
    const idx = path.join(root, '.cache');
    useBin(hostBin);
    await buildCodeIndex({ rootDir: root });
    const nat = read();
    fs.rmSync(idx, { recursive: true, force: true });
    process.env.UKIT_NATIVE = '0'; delete process.env.UKIT_NATIVE_BIN; resetNativeBackendCache();
    await buildCodeIndex({ rootDir: root });
    expect(read()).toBe(nat);
    expect(nat).toContain('./y.js');
  });
});
