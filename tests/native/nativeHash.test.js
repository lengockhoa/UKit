// Native `hash` capability: JS parity, failure fallback, capability negotiation.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { discoverProjectFiles, hashFileContent } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { nativeHashFiles, getNativeCapabilities, resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';

const repo = path.resolve(import.meta.dirname, '..', '..');
const hostBin = resolveHostBinary();
const hasHost = Boolean(hostBin);
const MAX = 8 * 1024 * 1024;

const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hash-'))); tmps.push(d); return d; };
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
const FAKE_RESPOND = (caps, hashBehaviour) => `
let raw=''; process.stdin.on('data',c=>raw+=c); process.stdin.on('end',()=>{
  const op=process.argv.includes('--handshake')?'handshake':JSON.parse(raw||'{}').op;
  if(op==='handshake'){console.log(JSON.stringify({ok:true,protocol:1,capabilities:${JSON.stringify(caps)}}));return;}
  ${hashBehaviour}
});`;

describe.skipIf(!hasHost)('native hash parity with JS hashFileContent', () => {
  it('handshake reports hash and discover', async () => {
    const out = JSON.parse(execFileSync(hostBin, ['--handshake']).toString());
    expect(out.protocol).toBe(1);
    expect(out.capabilities).toEqual(expect.arrayContaining(['discover', 'hash']));
  });

  it('matches JS for empty, normal, unicode, >maxBytes, missing, directory, escaping symlink', async () => {
    const root = mk();
    const outside = mk();
    fs.writeFileSync(path.join(root, 'empty.js'), '');
    fs.writeFileSync(path.join(root, 'a.js'), 'hello');
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src', 'tệp đẹp ✓.md'), 'xin chào');
    fs.writeFileSync(path.join(root, 'big.js'), Buffer.alloc(2048, 7));
    fs.mkdirSync(path.join(root, 'dir'));
    fs.writeFileSync(path.join(outside, 'secret.js'), 'secret');
    fs.symlinkSync(path.join(outside, 'secret.js'), path.join(root, 'esc.js'));
    fs.symlinkSync(path.join(root, 'a.js'), path.join(root, 'inner.js'));
    const rels = ['empty.js', 'a.js', 'src/tệp đẹp ✓.md', 'big.js', 'nope.js', 'dir', 'esc.js', 'inner.js', '../x.js', '/etc/hosts'];
    useBin(hostBin);
    const maxBytes = 1024;
    const native = await nativeHashFiles(root, rels, { maxBytes });
    expect(native).toBeInstanceOf(Map);
    // Authoritative native answers must equal the JS reference for the same cap.
    for (const rel of ['empty.js', 'a.js', 'src/tệp đẹp ✓.md', 'inner.js']) {
      const js = await hashFileContent(path.join(root, rel), fs.statSync(path.join(root, rel)).size);
      expect(native.get(rel), rel).toBe(js);
    }
    expect(native.get('big.js')).toBeNull(); // too-large == JS null at that cap
    // Everything else is deliberately left to the JS reference.
    for (const rel of ['nope.js', 'dir', 'esc.js', '../x.js', '/etc/hosts']) expect(native.has(rel), rel).toBe(false);
  });

  it('size cap boundary equals JS at exactly MAX bytes', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'edge.js'), Buffer.alloc(MAX, 1));
    useBin(hostBin);
    const native = await nativeHashFiles(root, ['edge.js'], { maxBytes: MAX });
    expect(native.get('edge.js')).toBe(await hashFileContent(path.join(root, 'edge.js'), MAX));
  });

  it('discoverProjectFiles records are identical with native and JS backends', async () => {
    const root = mk();
    fs.mkdirSync(path.join(root, 'src'));
    for (let i = 0; i < 20; i += 1) fs.writeFileSync(path.join(root, 'src', `f${i}.js`), `export const v${i} = ${i};\n`);
    fs.writeFileSync(path.join(root, 'src', 'empty.js'), '');
    useBin(hostBin);
    const nat = (await discoverProjectFiles(root)).map((f) => [path.relative(root, f.absolutePath), f.size, f.sha256]).sort();
    process.env.UKIT_NATIVE = '0'; resetNativeBackendCache();
    const js = (await discoverProjectFiles(root)).map((f) => [path.relative(root, f.absolutePath), f.size, f.sha256]).sort();
    expect(nat).toEqual(js);
    expect(js.every((r) => /^[0-9a-f]{64}$/.test(r[2]))).toBe(true);
  });
});

// Fake binaries are `#!node` shebang scripts, which Windows cannot exec directly; the real
// binary parity suites above still run there.
describe.skipIf(process.platform === 'win32')('native hash fallback and capability negotiation', () => {
  it('failing binary: nativeHashFiles resolves null and discovery still hashes via JS', async () => {
    const root = mk();
    const bins = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'hello');
    useBin(fakeBin(bins, 'process.exit(3)'));
    expect(await nativeHashFiles(root, ['a.js'], { maxBytes: MAX })).toBeNull();
    useBin(fakeBin(bins, 'process.exit(3)'));
    const files = await discoverProjectFiles(root);
    expect(files.map((f) => f.sha256)).toEqual(['2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824']);
  });

  it('a binary that refuses this processor (startup error, exit 2): every caller gets its answer from JS', async () => {
    const root = mk();
    const bins = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'hello');
    const refuse = `console.log(JSON.stringify({ok:false,protocol:1,error:{code:'startup',message:'this processor has no SHA-256 instructions'}})); process.exitCode = 2;`;
    useBin(fakeBin(bins, refuse));
    expect(await getNativeCapabilities()).toEqual([]);
    expect(await nativeHashFiles(root, ['a.js'], { maxBytes: MAX })).toBeNull();
    resetNativeBackendCache(); // a process whose first request is the work itself
    const files = await discoverProjectFiles(root);
    expect(files.map((f) => f.sha256)).toEqual(['2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824']);
  });

  it('old binary without hash capability: hash op is never sent, JS path is used', async () => {
    const root = mk();
    const bins = mk();
    const log = path.join(bins, 'ops.log');
    fs.writeFileSync(path.join(root, 'a.js'), 'hello');
    const script = FAKE_RESPOND(['discover'], `require('fs').appendFileSync(${JSON.stringify(log)}, op+'\\n'); console.log(JSON.stringify({ok:false,protocol:1,error:{code:'unknown-op'}}));`);
    useBin(fakeBin(bins, script));
    expect(await getNativeCapabilities()).toEqual(['discover']);
    expect(await nativeHashFiles(root, ['a.js'], { maxBytes: MAX })).toBeNull();
    const ops = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
    expect(ops).not.toContain('hash');
  });

  it('hash-capable binary returning a malformed batch falls back to JS digests', async () => {
    const root = mk();
    const bins = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'hello');
    const script = FAKE_RESPOND(['discover', 'hash'], `console.log(JSON.stringify({ok:true,protocol:1,files:[{path:'a.js',sha256:'zz'}]}));`);
    useBin(fakeBin(bins, script));
    const m = await nativeHashFiles(root, ['a.js'], { maxBytes: MAX });
    expect(m === null || !m.has('a.js')).toBe(true);
  });

  it('UKIT_NATIVE=0 yields no capabilities and null hashes', async () => {
    process.env.UKIT_NATIVE = '0'; resetNativeBackendCache();
    expect(await getNativeCapabilities()).toEqual([]);
    expect(await nativeHashFiles(mk(), ['a.js'], { maxBytes: MAX })).toBeNull();
  });
});
