// Native `grep` capability: JS-reference parity, failure fallback, capability negotiation.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { buildCodeIndex, queryCodeIndex } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { nativeGrepFiles, getNativeCapabilities, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';

const repo = path.resolve(import.meta.dirname, '..', '..');
const hostBin = resolveHostBinary();
const hasHost = Boolean(hostBin);
const CAP = 512 * 1024;

const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-grep-'))); tmps.push(d); return d; };
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
function useBin(bin) { process.env.UKIT_NATIVE = ''; process.env.UKIT_NATIVE_BIN = bin; resetNativeBackendCache(); }
beforeEach(() => resetNativeBackendCache());
afterEach(() => {
  for (const [k, v] of [['UKIT_NATIVE', saved.n], ['UKIT_NATIVE_BIN', saved.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetNativeBackendCache();
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});

function fakeBin(dir, script) {
  const p = path.join(dir, 'fake-native');
  fs.writeFileSync(p, `#!${process.execPath}\n${script}\n`, { mode: 0o755 });
  return p;
}
const FAKE_RESPOND = (caps, behaviour) => `
let raw=''; process.stdin.on('data',c=>raw+=c); process.stdin.on('end',()=>{
  const op=process.argv.includes('--handshake')?'handshake':JSON.parse(raw||'{}').op;
  if(op==='handshake'){console.log(JSON.stringify({ok:true,protocol:1,capabilities:${JSON.stringify(caps)}}));return;}
  ${behaviour}
});`;

// The JS reference algorithm (same as scanContentLane's per-file step).
function jsProbe(abs, tokens, cap = 1) {
  const text = fs.readFileSync(abs, 'utf8');
  const size = Buffer.byteLength(text, 'utf8');
  if (text.length === 0) return { size, lines: [] };
  const lower = text.toLowerCase();
  if (!tokens.every((t) => lower.includes(t))) return { size, lines: [] };
  const lines = [];
  lower.split('\n').forEach((l, i) => { if (lines.length < cap && tokens.every((t) => l.includes(t))) lines.push(i + 1); });
  return { size, lines };
}

describe.skipIf(!hasHost)('native grep parity with the JS content-lane probe', () => {
  it('handshake reports grep', () => {
    const out = JSON.parse(execFileSync(hostBin, ['--handshake']).toString());
    expect(out.capabilities).toEqual(expect.arrayContaining(['discover', 'hash', 'grep']));
  });

  it('matches JS for unicode, CRLF, BOM, binary, empty, no-match, scattered tokens, caps', async () => {
    const root = mk();
    const files = {
      'crlf.js': 'a\r\nthrow new Error("Cannot Read Config")\r\nz',
      'uni.js': 'xin chào\n// LỖI: không đọc được tệp\n',
      'bom.js': '﻿const m = "Cannot read config";\n',
      'scatter.js': 'cannot\nread\nconfig\n',
      'none.js': 'nothing here\n',
      'empty.js': '',
      'many.js': Array.from({ length: 50 }, () => 'cannot read config').join('\n'),
      'dotted.js': 'İSTANBUL cannot read config ΑΣ\n',
    };
    for (const [n, c] of Object.entries(files)) fs.writeFileSync(path.join(root, n), c);
    fs.writeFileSync(path.join(root, 'bin.js'), Buffer.from([0x63, 0xff, 0xfe, 0x00, 0x0a, 0x63, 0x61, 0x6e, 0x6e, 0x6f, 0x74, 0x20, 0x72, 0x65, 0x61, 0x64, 0x20, 0x63, 0x6f, 0x6e, 0x66, 0x69, 0x67]));
    const rels = [...Object.keys(files), 'bin.js'];
    useBin(hostBin);
    for (const tokens of [['cannot', 'read', 'config'], ['lỗi', 'không'], ['istanbul', 'cannot'], ['i̇stanbul']]) {
      for (const cap of [1, 3, 100]) {
        const native = await nativeGrepFiles(root, rels, tokens, { maxBytes: CAP, maxMatchesPerFile: cap });
        expect(native).toHaveLength(rels.length);
        rels.forEach((rel, i) => expect(native[i], `${rel} ${tokens} cap${cap}`).toEqual(jsProbe(path.join(root, rel), tokens, cap)));
      }
    }
  });

  it('over-cap, missing, directory, escaping symlink and bad paths are left to JS (null slot)', async () => {
    const root = mk();
    const outside = mk();
    fs.writeFileSync(path.join(root, 'big.js'), 'cannot read config\n'.repeat(40_000));
    fs.writeFileSync(path.join(root, 'ok.js'), 'cannot read config');
    fs.mkdirSync(path.join(root, 'dir'));
    fs.writeFileSync(path.join(outside, 's.js'), 'cannot read config');
    fs.symlinkSync(path.join(outside, 's.js'), path.join(root, 'esc.js'));
    const rels = ['big.js', 'nope.js', 'dir', 'esc.js', '../x.js', '/etc/hosts', 'ok.js'];
    useBin(hostBin);
    const native = await nativeGrepFiles(root, rels, ['cannot', 'read'], { maxBytes: CAP });
    expect(native.map((s) => s === null)).toEqual([true, true, true, true, true, true, false]);
    expect(native[6].lines).toEqual([1]);
  });

  it('exactly-at-cap file is read, one byte over is not', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'at.js'), 'cannot read\n'.padEnd(CAP, 'x'));
    fs.writeFileSync(path.join(root, 'over.js'), 'cannot read\n'.padEnd(CAP + 1, 'x'));
    useBin(hostBin);
    const native = await nativeGrepFiles(root, ['at.js', 'over.js'], ['cannot', 'read'], { maxBytes: CAP });
    expect(native[0]).toEqual({ size: CAP, lines: [1] });
    expect(native[1]).toBeNull();
  });

  it('queryCodeIndex content lane ranks identically with native and JS backends', async () => {
    const root = mk();
    fs.mkdirSync(path.join(root, 'src'));
    for (let i = 0; i < 60; i += 1) {
      fs.writeFileSync(path.join(root, 'src', `mod${i}.js`), `export function f${i}() {\n  return ${i};\n}\n`);
    }
    fs.writeFileSync(path.join(root, 'src', 'cfg.js'), 'export function load() {\r\n  throw new Error("Unable to parse zebra manifest");\r\n}\n');
    fs.writeFileSync(path.join(root, 'src', 'big.js'), `// Unable to parse zebra manifest\n${'x'.repeat(CAP)}\n`);
    fs.writeFileSync(path.join(root, 'src', 'scatter.js'), '// unable\n// parse\n// zebra manifest\n');
    await buildCodeIndex({ rootDir: root });
    const q = 'Unable to parse zebra manifest';
    useBin(hostBin);
    const nat = await queryCodeIndex({ rootDir: root, query: q, limit: 5 });
    expect(nat.contentLane).toBe(true);
    expect(nat.map((r) => r.filePath)).toContain('src/cfg.js');
    process.env.UKIT_NATIVE = '0'; resetNativeBackendCache();
    const js = await queryCodeIndex({ rootDir: root, query: q, limit: 5 });
    expect(JSON.stringify(nat)).toBe(JSON.stringify(js));
    expect([...nat.contentLaneTruncated]).toEqual([...js.contentLaneTruncated]);
  });
});

// Fake binaries are `#!node` shebang scripts, which Windows cannot exec directly; the real
// binary parity suites above still run there.
describe.skipIf(process.platform === 'win32')('native grep fallback and capability negotiation', () => {
  it('failing binary: nativeGrepFiles resolves null and the content lane still answers via JS', async () => {
    const root = mk();
    const bins = mk();
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'cfg.js'), 'throw new Error("Unable to parse zebra manifest");\n');
    await buildCodeIndex({ rootDir: root });
    useBin(fakeBin(bins, 'process.exit(3)'));
    expect(await nativeGrepFiles(root, ['src/cfg.js'], ['cannot'], { maxBytes: CAP })).toBeNull();
    useBin(fakeBin(bins, 'process.exit(3)'));
    const res = await queryCodeIndex({ rootDir: root, query: 'Unable to parse zebra manifest', limit: 3 });
    expect(res.map((r) => r.filePath)).toEqual(['src/cfg.js']);
  });

  it('old binary without grep capability: grep op is never sent', async () => {
    const root = mk();
    const bins = mk();
    const log = path.join(bins, 'ops.log');
    fs.writeFileSync(path.join(root, 'a.js'), 'cannot read config');
    const script = FAKE_RESPOND(['discover', 'hash'], `require('fs').appendFileSync(${JSON.stringify(log)}, op+'\\n'); console.log(JSON.stringify({ok:false,protocol:1,error:{code:'unknown-op'}}));`);
    useBin(fakeBin(bins, script));
    expect(await getNativeCapabilities()).toEqual(['discover', 'hash']);
    expect(await nativeGrepFiles(root, ['a.js'], ['cannot'], { maxBytes: CAP })).toBeNull();
    expect(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '').not.toContain('grep');
  });

  it('malformed or misaligned native answers become null slots, never trusted', async () => {
    const root = mk();
    const bins = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'cannot');
    const bad = [
      { path: 'a.js', size: 6, lines: ['1'] },
      { path: 'other.js', size: 6, lines: [1] },
      { path: 'a.js', size: -1, lines: [] },
      { path: 'a.js', size: 6, lines: [0] },
      { path: 'a.js', size: 6, lines: [], reason: 'missing' },
    ];
    for (const slot of bad) {
      useBin(fakeBin(bins, FAKE_RESPOND(['grep'], `console.log(JSON.stringify({ok:true,protocol:1,files:[${JSON.stringify(slot)}]}));`)));
      expect(await nativeGrepFiles(root, ['a.js'], ['cannot'], { maxBytes: CAP }), JSON.stringify(slot)).toEqual([null]);
    }
    useBin(fakeBin(bins, FAKE_RESPOND(['grep'], `console.log(JSON.stringify({ok:true,protocol:1,files:[]}));`)));
    expect(await nativeGrepFiles(root, ['a.js'], ['cannot'], { maxBytes: CAP })).toBeNull();
  });

  it('UKIT_NATIVE=0 yields null; empty inputs yield null without spawning', async () => {
    process.env.UKIT_NATIVE = '0'; resetNativeBackendCache();
    expect(await nativeGrepFiles(mk(), ['a.js'], ['x'], { maxBytes: CAP })).toBeNull();
    expect(await nativeGrepFiles(mk(), [], ['x'], { maxBytes: CAP })).toBeNull();
    expect(await nativeGrepFiles(mk(), ['a.js'], [], { maxBytes: CAP })).toBeNull();
  });
});
