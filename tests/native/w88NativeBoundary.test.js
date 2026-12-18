// @test-size medium
// W8-8: native parser / index primitive / integration boundary (V5-18).
// Real host prebuild where available; fake node-shebang binaries for failure shapes.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  resolveNativeBackend, resetNativeBackendCache, runNativeOp, runNativeOpV2, getLastNativeStatus,
  getNativeCapabilities, describeNativeCapability, nativeHashFiles, nativeStripFiles, nativeGrepFiles,
} from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { discoverProjectFiles, hashFileContent, stripCommentsStringAware } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { installNativePrebuild, prebuildKeyFor, binaryNameFor } from '../../src/native/prebuilds.js';
import { resolveHostBinary } from './helpers/hostBinary.js';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const hostBin = resolveHostBinary();
const HOST_KEY = prebuildKeyFor();
const EXE = binaryNameFor(process.platform);
const PKG_MANIFEST = JSON.parse(fs.readFileSync(path.join(REPO, 'prebuilds', 'manifest.json'), 'utf8'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const hostArtifact = HOST_KEY ? path.join(REPO, 'prebuilds', HOST_KEY, EXE) : null;
const hasPrebuild = Boolean(hostArtifact && fs.existsSync(hostArtifact)
  && sha(fs.readFileSync(hostArtifact)) === PKG_MANIFEST.targets?.[HOST_KEY]?.sha256);
const posix = process.platform !== 'win32';

const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w88n-'))); tmps.push(d); return d; };
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
beforeEach(() => resetNativeBackendCache());
afterEach(() => {
  for (const [k, v] of [['UKIT_NATIVE', saved.n], ['UKIT_NATIVE_BIN', saved.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetNativeBackendCache();
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});

function fakeBin(script, name = 'fake-native') {
  const p = path.join(mk(), name);
  fs.writeFileSync(p, `#!${process.execPath}\n${script}\n`, { mode: 0o755 });
  return p;
}
// handshake answers caps; other ops run `body` with `op`, `req`, `log` in scope.
const respond = (caps, body, log = null) => `
let raw=''; process.stdin.on('data',c=>raw+=c); process.stdin.on('end',()=>{
  const req=JSON.parse(raw||'{}'); const op=req.op;
  ${log ? `require('fs').appendFileSync(${JSON.stringify(log)}, op+'\\n');` : ''}
  if(op==='handshake'){console.log(JSON.stringify({ok:true,protocol:1,protocols:[1],capabilities:${JSON.stringify(caps)}}));return;}
  ${body}
});`;
const envFor = (bin) => ({ UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin });
const HELLO_SHA = sha(Buffer.from('hello'));

describe('V5-18 native boundary reconciles identity mismatches before use', () => {
  // V5-18 #168
  it.skipIf(!posix)('V5-18 #168 a hash batch whose slot path does not echo the requested source is left to the JS reference', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'hello');
    fs.writeFileSync(path.join(root, 'b.js'), 'world');
    // native answers slot 0 for a different file and slot 1 correctly
    const bin = fakeBin(respond(['hash'], `console.log(JSON.stringify({ok:true,protocol:1,files:[{path:'other.js',sha256:'${'a'.repeat(64)}'},{path:'b.js',sha256:'${'b'.repeat(64)}'}]}));`));
    const m = await nativeHashFiles(root, ['a.js', 'b.js'], { maxBytes: 1024, env: envFor(bin) });
    expect(m.has('a.js')).toBe(false);
    expect(m.has('other.js')).toBe(false);
    expect(m.get('b.js')).toBe('b'.repeat(64));
  });

  // V5-18 #168
  it.skipIf(!posix)('V5-18 #168 a v2 result echoing another candidate scope is rejected as id-mismatch with its payload withheld', async () => {
    const bin = fakeBin(`let raw='';process.stdin.on('data',c=>{raw+=c;if(raw.includes('\\n')){const r=JSON.parse(raw);console.log(JSON.stringify({v:2,type:'result',requestId:r.requestId,candidateId:'cand-OTHER',status:'ok',ok:true,payload:{secret:1}}));process.exit(0);}});`);
    const r = await runNativeOpV2('hash', {}, { env: envFor(bin), candidateId: 'cand-MINE', requestId: 'req-1' });
    expect(r).toMatchObject({ ok: false, status: 'infra-failure', reason: 'id-mismatch', candidateId: 'cand-MINE' });
    expect(r.detail).toContain('cand-OTHER');
    expect(r.payload).toBeUndefined();
  });

  // V5-18 #168
  it.skipIf(!posix)('V5-18 #168 a batch whose slot count differs from the request is discarded entirely', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'hello');
    const bin = fakeBin(respond(['hash', 'strip'], `console.log(JSON.stringify({ok:true,protocol:1,files:[]}));`));
    expect(await nativeHashFiles(root, ['a.js'], { maxBytes: 1024, env: envFor(bin) })).toBeNull();
    expect(await nativeStripFiles(root, ['a.js'], { maxBytes: 1024, env: envFor(bin) })).toBeNull();
  });
});

describe('V5-18 native boundary hands off a verified result or a precise prerequisite', () => {
  // V5-18 #169
  it('V5-18 #169 an unusable installed artifact hands off js-fallback with the exact unmet prerequisite', () => {
    const nativeDir = mk();
    expect(describeNativeCapability({ env: {}, nativeDir })).toEqual({ backend: 'js-fallback', reason: 'not-installed', ops: [], handshake: false });
    fs.writeFileSync(path.join(nativeDir, EXE), 'bin');
    resetNativeBackendCache();
    expect(describeNativeCapability({ env: {}, nativeDir }).reason).toBe('manifest-missing');
    fs.writeFileSync(path.join(nativeDir, 'manifest.json'), JSON.stringify({ protocol: 99 }));
    resetNativeBackendCache();
    expect(resolveNativeBackend({ env: {}, nativeDir })).toMatchObject({ ok: false, reason: 'protocol-mismatch', detail: 'artifact 99, loader 1' });
    fs.writeFileSync(path.join(nativeDir, 'manifest.json'), JSON.stringify({ protocol: 1, platform: 'plan9-mips' }));
    resetNativeBackendCache();
    expect(resolveNativeBackend({ env: {}, nativeDir })).toMatchObject({ ok: false, reason: 'platform-mismatch' });
    expect(resolveNativeBackend({ env: {}, nativeDir }).detail).toContain('artifact plan9-mips');
    fs.writeFileSync(path.join(nativeDir, 'manifest.json'), JSON.stringify({ protocol: 1, platform: `${process.platform}-${process.arch}`, sha256: '0'.repeat(64) }));
    resetNativeBackendCache();
    expect(describeNativeCapability({ env: {}, nativeDir })).toMatchObject({ backend: 'js-fallback', reason: 'checksum-mismatch', ops: [] });
  });

  // V5-18 #169
  it.skipIf(!posix)('V5-18 #169 a verified handshake hands off only the ops the binary confirmed', async () => {
    const bin = fakeBin(respond(['discover', 'hash'], `process.exit(1)`));
    const env = envFor(bin);
    expect(describeNativeCapability({ env })).toMatchObject({ backend: 'native', reason: 'override', handshake: false });
    expect(await getNativeCapabilities({ env })).toEqual(['discover', 'hash']);
    expect(describeNativeCapability({ env })).toEqual({ backend: 'native', reason: 'override', ops: ['discover', 'hash'], handshake: true });
  });

  // V5-18 #156
  it('V5-18 #156 a disabled backend reports a clear disabled status instead of pretending to observe', async () => {
    const env = { UKIT_NATIVE: 'off', UKIT_NATIVE_BIN: hostBin ?? '/nope' };
    expect(describeNativeCapability({ env })).toEqual({ backend: 'js-fallback', reason: 'disabled', ops: [], handshake: false });
    const r = await runNativeOp('hash', { root: '/', files: [] }, { env });
    expect(r).toMatchObject({ ok: false, reason: 'disabled' });
    expect(getLastNativeStatus()).toMatchObject({ op: 'hash', backend: 'js', reason: 'disabled' });
  });

  // V5-18 #217
  it('V5-18 #217 installed entry on a host it cannot serve records a skip reason and leaves nothing half installed', async () => {
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: REPO, projectRoot: project, env: {}, platform: 'freebsd', arch: 'x64' });
    expect(r).toMatchObject({ status: 'skipped', reason: 'unsupported-platform', files: [] });
    expect(fs.existsSync(path.join(project, '.claude', 'ukit', 'native'))).toBe(false);
    const off = await installNativePrebuild({ packageRoot: REPO, projectRoot: project, env: { UKIT_NATIVE: '0' } });
    expect(off.reason).toBe('disabled');
    resetNativeBackendCache();
    expect(describeNativeCapability({ env: {}, nativeDir: path.join(project, '.claude', 'ukit', 'native') }).reason).toBe('not-installed');
  });
});

describe('V5-18 native boundary from the installed entry point to the owning caller', () => {
  // V5-18 #170
  it.skipIf(!hasPrebuild)('V5-18 #170 an installed prebuild is resolved as installed and its hashes equal the JS index primitive', async () => {
    const project = mk();
    const r = await installNativePrebuild({ packageRoot: REPO, projectRoot: project, env: {} });
    expect(r.status).toBe('installed');
    const nativeDir = path.join(project, '.claude', 'ukit', 'native');
    const backend = resolveNativeBackend({ env: {}, nativeDir });
    expect(backend).toMatchObject({ ok: true, source: 'installed', bin: path.join(nativeDir, EXE) });
    fs.writeFileSync(path.join(project, 'a.js'), 'hello');
    const m = await nativeHashFiles(project, ['a.js'], { maxBytes: 1024, env: {}, nativeDir });
    expect(m.get('a.js')).toBe(await hashFileContent(path.join(project, 'a.js'), 5));
    expect(getLastNativeStatus()).toMatchObject({ op: 'hash', backend: 'native', source: 'installed' });
  });

  // V5-18 #205
  it.skipIf(!hasPrebuild)('V5-18 #205 install consumes the prebuild with no compiler on PATH and the copy answers a handshake', async () => {
    const project = mk();
    const savedPath = process.env.PATH;
    process.env.PATH = mk(); // empty dir: no cargo, rustc, cc
    let r;
    try {
      r = await installNativePrebuild({ packageRoot: REPO, projectRoot: project, env: {} });
    } finally { process.env.PATH = savedPath; }
    expect(r).toMatchObject({ status: 'installed', key: HOST_KEY });
    const dest = path.join(project, '.claude', 'ukit', 'native', EXE);
    expect(sha(fs.readFileSync(dest))).toBe(PKG_MANIFEST.targets[HOST_KEY].sha256);
    const manifest = JSON.parse(fs.readFileSync(path.join(project, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
    expect(manifest).toMatchObject({ protocol: 1, source: 'ukit-prebuilds', target: HOST_KEY });
    const hs = JSON.parse(spawnSync(dest, ['--handshake'], { encoding: 'utf8' }).stdout);
    expect(hs.capabilities).toEqual(expect.arrayContaining(['hash', 'strip']));
  });
});

describe('V5-18 native boundary when input or capability changes between decision and execution', () => {
  // V5-18 #172
  it.skipIf(!posix)('V5-18 #172 switching the binary re-resolves and a downgraded capability list stops the op being sent', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'hello');
    const logA = path.join(mk(), 'a.log');
    const logB = path.join(mk(), 'b.log');
    const a = fakeBin(respond(['hash'], `console.log(JSON.stringify({ok:true,protocol:1,files:[{path:'a.js',sha256:'${HELLO_SHA}'}]}));`, logA));
    const b = fakeBin(respond(['discover'], `console.log(JSON.stringify({ok:false,protocol:1,error:{code:'unknown-op'}}));`, logB));
    expect((await nativeHashFiles(root, ['a.js'], { maxBytes: 1024, env: envFor(a) })).get('a.js')).toBe(HELLO_SHA);
    expect(resolveNativeBackend({ env: envFor(b) }).bin).toBe(b);
    expect(await nativeHashFiles(root, ['a.js'], { maxBytes: 1024, env: envFor(b) })).toBeNull();
    expect(fs.readFileSync(logB, 'utf8')).not.toContain('hash');
    expect(fs.readFileSync(logA, 'utf8')).toContain('hash');
  });

  // V5-18 #172
  it.skipIf(!posix)('V5-18 #172 a binary that advertised hash but crashes at execution disables native for the process with the reason', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'hello');
    const env = envFor(fakeBin(respond(['hash'], `process.exit(7)`)));
    expect(await getNativeCapabilities({ env })).toEqual(['hash']);
    expect(await nativeHashFiles(root, ['a.js'], { maxBytes: 1024, env })).toBeNull();
    expect(resolveNativeBackend({ env })).toEqual({ ok: false, reason: 'crashed' });
    expect(describeNativeCapability({ env })).toMatchObject({ backend: 'js-fallback', reason: 'crashed' });
  });

  // V5-18 #172
  it.skipIf(!hasPrebuild)('V5-18 #172 an installed artifact tampered after install is refused at the next resolution', async () => {
    const project = mk();
    await installNativePrebuild({ packageRoot: REPO, projectRoot: project, env: {} });
    const nativeDir = path.join(project, '.claude', 'ukit', 'native');
    expect(resolveNativeBackend({ env: {}, nativeDir }).ok).toBe(true);
    fs.appendFileSync(path.join(nativeDir, EXE), Buffer.from([0]));
    resetNativeBackendCache();
    expect(resolveNativeBackend({ env: {}, nativeDir })).toEqual({ ok: false, reason: 'checksum-mismatch' });
  });
});

describe('V5-18 native parity, failure fallback and preserved v1 semantics', () => {
  // V5-18 #165
  it.skipIf(!hostBin)('V5-18 #165 native hash, strip and grep spans match the JS reference and errors are left to JS', async () => {
    const root = mk();
    const src = "import a from './a.js'; // x\nconst s = '// keep';\n/* block */ export const needle = 1;\n";
    fs.writeFileSync(path.join(root, 'm.js'), src);
    const env = envFor(hostBin);
    const h = await nativeHashFiles(root, ['m.js', 'missing.js'], { maxBytes: 1 << 20, env });
    expect(h.get('m.js')).toBe(await hashFileContent(path.join(root, 'm.js'), Buffer.byteLength(src)));
    expect(h.has('missing.js')).toBe(false);
    const s = await nativeStripFiles(root, ['m.js', 'missing.js'], { maxBytes: 1 << 20, env });
    expect(s.get('m.js')).toBe(stripCommentsStringAware(src));
    expect(s.has('missing.js')).toBe(false);
    const g = await nativeGrepFiles(root, ['m.js', 'missing.js'], ['needle'], { maxBytes: 1 << 20, maxMatchesPerFile: 5, env });
    const jsLines = src.split('\n').map((l, i) => (l.toLowerCase().includes('needle') ? i + 1 : 0)).filter(Boolean);
    expect(g[0]).toEqual({ size: Buffer.byteLength(src), lines: jsLines });
    expect(g[1]).toBeNull();
  });

  // V5-18 #209
  it.skipIf(!posix)('V5-18 #209 a crashing installed backend falls back to JS digests and records crashed as the exact condition', async () => {
    const root = mk();
    fs.writeFileSync(path.join(root, 'a.js'), 'hello');
    process.env.UKIT_NATIVE = '';
    process.env.UKIT_NATIVE_BIN = fakeBin(respond(['hash'], `process.exit(9)`));
    resetNativeBackendCache();
    const files = await discoverProjectFiles(root);
    expect(files.map((f) => f.sha256)).toEqual([HELLO_SHA]);
    expect(getLastNativeStatus()).toMatchObject({ backend: 'js', reason: 'crashed' });
  });

  // V5-18 #209
  it.skipIf(!posix)('V5-18 #209 a native protocol mismatch falls back with the response version recorded', async () => {
    const env = envFor(fakeBin(respond(['hash'], `console.log(JSON.stringify({ok:true,protocol:7,files:[]}));`)));
    const r = await runNativeOp('hash', { root: '/', files: ['a'] }, { env });
    expect(r).toMatchObject({ ok: false, reason: 'protocol-mismatch', detail: 'response 7' });
    expect(resolveNativeBackend({ env }).reason).toBe('protocol-mismatch');
  });

  // V5-18 #210
  it.skipIf(!posix)('V5-18 #210 request-level errors keep the v1 backend usable while backend failures disable it', async () => {
    const env = envFor(fakeBin(respond(['hash'], `console.log(JSON.stringify({ok:false,protocol:1,error:{code:req.files?'bad-request':'unknown-op',message:'m'}}));`)));
    expect(await runNativeOp('hash', { files: [1] }, { env })).toMatchObject({ ok: false, reason: 'bad-request', detail: 'm' });
    expect(await runNativeOp('zzz', {}, { env })).toMatchObject({ ok: false, reason: 'unknown-op' });
    expect(resolveNativeBackend({ env }).ok).toBe(true);
    const crash = envFor(fakeBin(respond([], `process.stdout.write('not json')`)));
    expect((await runNativeOp('hash', {}, { env: crash })).reason).toBe('crashed');
    expect(resolveNativeBackend({ env: crash })).toEqual({ ok: false, reason: 'crashed' });
  });
});
