import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { buildChildEnv, detectType, leanRecon, resolveTrustedTool, TRUSTED_DIRS } from '../../src/core/techIntel/lean.js';
import { makeApp, tmp } from './helpers.js';

const dirs = [];
const mk = async () => { const d = await tmp('lean-'); dirs.push(d); return d; };
afterEach(async () => { for (const d of dirs.splice(0)) await fs.rm(d, { recursive: true, force: true }); });
const dump = (r) => JSON.stringify(r);
const st = (isDirectory = false, size = 100) => ({ isDirectory: () => isDirectory, size });

function packAsar(files, unpacked = []) {
  const tree = { files: {} }; const chunks = []; let off = 0;
  for (const [name, content] of Object.entries(files)) {
    const parts = name.split('/'); let node = tree;
    for (const p of parts.slice(0, -1)) node = (node.files[p] ??= { files: {} });
    const buf = Buffer.from(content);
    if (unpacked.includes(name)) node.files[parts.at(-1)] = { size: buf.length, unpacked: true };
    else { node.files[parts.at(-1)] = { size: buf.length, offset: String(off) }; off += buf.length; chunks.push(buf); }
  }
  const json = Buffer.from(JSON.stringify(tree));
  const pad = (4 - (json.length % 4)) % 4;
  const payload = 4 + json.length + pad;
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0); head.writeUInt32LE(payload + 4, 4); head.writeUInt32LE(payload, 8); head.writeUInt32LE(json.length, 12);
  return Buffer.concat([head, json, Buffer.alloc(pad), ...chunks]);
}
const recon = (real, kind = 'file', extra = {}) => leanRecon({ real, kind, ...extra });

describe('lean: detection by magic bytes', () => {
  const cases = [
    ['elf', [0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]],
    ['macho', [0xcf, 0xfa, 0xed, 0xfe, 0, 0, 0, 0]],
    ['wasm', [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]],
    ['pe', [0x4d, 0x5a, 0, 0, 0, 0, 0, 0]],
    ['hermes', [0xc6, 0x1f, 0xbc, 0x03, 0, 0, 0, 0]],
    ['zip', [0x50, 0x4b, 3, 4, 0, 0, 0, 0]],
  ];
  for (const [type, bytes] of cases) it(`detects ${type}`, () => expect(detectType(Buffer.from(bytes), st())).toBe(type));
  it('detects sqlite, text, binary and directory', () => {
    expect(detectType(Buffer.from('SQLite format 3\0'), st())).toBe('sqlite');
    expect(detectType(Buffer.from('var a = 1;'), st())).toBe('text');
    expect(detectType(Buffer.from([1, 2, 0, 3, 9]), st())).toBe('binary');
    expect(detectType(Buffer.alloc(0), st(true))).toBe('directory');
  });
  it('is not fooled by a .asar name on text content', async () => {
    const d = await mk(); const f = path.join(d, 'fake.asar'); await fs.writeFile(f, 'plain text, not an archive');
    const r = await recon(f);
    expect(r.targetType).not.toBe('asar');
  });
});

describe('lean: directory recon', () => {
  it('reads package.json, hidden dot-dirs, skips node_modules, extracts surface and channels', async () => {
    const d = await mk();
    await makeApp(d, {
      'package.json': JSON.stringify({ name: 'demo', version: '2.0.1', main: '.webpack/main.js', dependencies: { electron: '30.0.0' } }),
      '.webpack/main.js': "ipcMain.handle('vault:unlock', f);\nconst w = {webPreferences:{contextIsolation:true}};\n//# sourceMappingURL=main.js.map\n",
      'node_modules/dep/index.js': "ipcMain.handle('leak:nodemod', f);",
    });
    const r = await recon(d, 'directory');
    const s = dump(r);
    expect(r.targetType).toBe('directory');
    expect(s).toContain('demo');
    expect(s).toContain('vault:unlock');
    expect(s).toContain('contextIsolation');
    expect(s).toContain('sourceMappingURL');
    expect(s).not.toContain('leak:nodemod');
  });
  it('redacts secrets found in target content', async () => {
    const d = await mk();
    await makeApp(d, { 'a.js': "ipcMain.handle('x:y', f); const k = 'sk-ABCDEF0123456789ABCDEF0123456789';\n" });
    const r = await recon(d, 'directory', { finds: ['sk-ABCDEF'] });
    expect(dump(r)).not.toContain('sk-ABCDEF0123456789ABCDEF0123456789');
  });
});

describe('lean: asar', () => {
  it('parses the pickle header without extracting and sweeps JS', async () => {
    const d = await mk(); const f = path.join(d, 'app.asar');
    await fs.writeFile(f, packAsar({ 'package.json': '{"name":"inasar","version":"1.0.0"}', '.vite/main.js': "ipcMain.on('app:ping', f);" }));
    const r = await recon(f);
    expect(r.targetType).toBe('asar');
    expect(dump(r)).toContain('app:ping');
    expect(dump(r)).toContain('inasar');
    expect(await fs.readdir(d)).toEqual(['app.asar']);
  });
  it('honours the sibling .asar.unpacked directory', async () => {
    const d = await mk(); const f = path.join(d, 'app.asar');
    await fs.writeFile(f, packAsar({ 'main.js': "ipcMain.on('packed:one', f);", 'u.js': "ipcMain.on('unpacked:two', f);" }, ['u.js']));
    await fs.mkdir(path.join(d, 'app.asar.unpacked'));
    await fs.writeFile(path.join(d, 'app.asar.unpacked', 'u.js'), "ipcMain.on('unpacked:two', f);");
    const s = dump(await recon(f));
    expect(s).toContain('packed:one');
    expect(s).toContain('unpacked:two');
  });
  it('rejects entries that escape the archive', async () => {
    const d = await mk(); const f = path.join(d, 'app.asar');
    await fs.writeFile(path.join(d, 'secret.js'), "ipcMain.on('escaped:chan', f);");
    await fs.writeFile(f, packAsar({ 'main.js': 'x' }, []));
    // hand-craft an entry named with traversal
    const buf = packAsar({ 'ok.js': "ipcMain.on('fine:chan', f);" });
    const json = JSON.parse(buf.subarray(16, 16 + buf.readUInt32LE(12)).toString());
    expect(json.files['ok.js']).toBeTruthy();
    const evil = { files: { '..': { files: { 'secret.js': { size: 5, offset: '0', unpacked: true } } } } };
    const j = Buffer.from(JSON.stringify(evil)); const pad = (4 - (j.length % 4)) % 4; const payload = 4 + j.length + pad;
    const head = Buffer.alloc(16); head.writeUInt32LE(4, 0); head.writeUInt32LE(payload + 4, 4); head.writeUInt32LE(payload, 8); head.writeUInt32LE(j.length, 12);
    await fs.writeFile(f, Buffer.concat([head, j, Buffer.alloc(pad), Buffer.from('xxxxx')]));
    await fs.mkdir(path.join(d, 'app.asar.unpacked'));
    expect(dump(await recon(f))).not.toContain('escaped:chan');
  });
  it('survives a corrupt header', async () => {
    const d = await mk(); const f = path.join(d, 'bad.asar');
    const b = packAsar({ 'a.js': 'x' }); b.writeUInt32LE(0x7fffffff, 12);
    await fs.writeFile(f, b);
    const r = await recon(f);
    expect(Array.isArray(r.unknowns)).toBe(true);
  });
});

describe('lean: Go buildinfo', () => {
  const uv = (n) => { const o = []; while (n >= 0x80) { o.push((n & 0x7f) | 0x80); n >>= 7; } o.push(n); return Buffer.from(o); };
  const str = (s) => Buffer.concat([uv(Buffer.byteLength(s)), Buffer.from(s)]);
  it('parses an inline (Go >= 1.18) buildinfo block', async () => {
    const d = await mk(); const f = path.join(d, 'gobin');
    const mod = `${'\0'.repeat(16)}path\texample.com/syn\nmod\texample.com/syn\t(devel)\t\ndep\tgithub.com/x/y\tv1.2.3\th1:abc\nbuild\t-compiler=gc\n${'\0'.repeat(16)}`;
    const hdr = Buffer.concat([Buffer.from('\xff Go buildinf:', 'latin1'), Buffer.from([8, 2]), Buffer.alloc(16), str('go1.22.1'), str(mod)]);
    const elf = Buffer.concat([Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]), Buffer.alloc(56), hdr, Buffer.alloc(64)]);
    await fs.writeFile(f, elf);
    const s = dump(await recon(f));
    expect(s).toContain('go1.22.1');
    expect(s).toContain('example.com/syn');
    expect(s).toContain('github.com/x/y');
  });
});

describe('lean: other formats', () => {
  it('lists zip central directory and infers Android', async () => {
    const d = await mk(); const f = path.join(d, 'a.apk');
    const names = ['classes.dex', 'lib/arm64-v8a/libflutter.so'];
    const locals = []; const central = []; let off = 0;
    for (const n of names) {
      const nb = Buffer.from(n); const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(nb.length, 26);
      const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(nb.length, 28); ch.writeUInt32LE(off, 42);
      locals.push(lh, nb); central.push(ch, nb); off += 30 + nb.length;
    }
    const cd = Buffer.concat(central); const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(2, 8); eocd.writeUInt16LE(2, 10); eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16);
    await fs.writeFile(f, Buffer.concat([...locals, cd, eocd]));
    const r = await recon(f);
    expect(r.targetType).toBe('zip');
    expect(dump(r)).toContain('classes.dex');
    expect(dump(r)).toMatch(/Android/i);
    expect(dump(r)).toMatch(/Flutter/i);
  });
  it('reads wasm imports and exports', async () => {
    const d = await mk(); const f = path.join(d, 'm.wasm');
    const nm = (s) => Buffer.concat([Buffer.from([s.length]), Buffer.from(s)]);
    const imp = Buffer.concat([Buffer.from([1]), nm('env'), nm('log'), Buffer.from([0, 0])]);
    const exp = Buffer.concat([Buffer.from([1]), nm('run_it'), Buffer.from([0, 0])]);
    const sec = (id, b) => Buffer.concat([Buffer.from([id, b.length]), b]);
    await fs.writeFile(f, Buffer.concat([Buffer.from([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]), sec(2, imp), sec(7, exp)]));
    const r = await recon(f);
    expect(r.targetType).toBe('wasm');
    expect(dump(r)).toContain('run_it');
    expect(dump(r)).toContain('log');
  });
  it('reports hermes version and the missing decompiler', async () => {
    const d = await mk(); const f = path.join(d, 'i.hbc');
    const b = Buffer.alloc(64); Buffer.from([0xc6, 0x1f, 0xbc, 0x03]).copy(b); b.writeUInt32LE(96, 8);
    await fs.writeFile(f, b);
    const r = await recon(f);
    expect(r.targetType).toBe('hermes');
    expect(dump(r)).toMatch(/not bundled/);
  });
  it('plain js: sourceMappingURL and literal needle (regex chars escaped)', async () => {
    const d = await mk(); const f = path.join(d, 'a.min.js');
    await fs.writeFile(f, `var q=1;function f(){return a.b(c)}//x\n${'z'.repeat(300)} needle(a.b) ${'y'.repeat(300)}\n//# sourceMappingURL=a.min.js.map\n`);
    const r = await recon(f, 'file', { finds: ['needle(a.b)'] });
    expect(dump(r)).toContain('needle(a.b)');
    expect(dump(r)).toContain('sourceMappingURL');
  });
  it('caps needle hits at 20', async () => {
    const d = await mk(); const f = path.join(d, 'm.js');
    await fs.writeFile(f, Array.from({ length: 100 }, (_, i) => `HIT${i} marker_x ${'.'.repeat(500)}`).join('\n'));
    const r = await recon(f, 'file', { finds: ['marker_x'] });
    expect((dump(r).match(/marker_x/g) || []).length).toBeLessThanOrEqual(45);
  });
  it('sqlite without a trusted tool falls back to header info', async () => {
    const d = await mk(); const f = path.join(d, 'x.db');
    const b = Buffer.alloc(4096); Buffer.from('SQLite format 3\0').copy(b); b.writeUInt16BE(4096, 16);
    await fs.writeFile(f, b);
    const r = await recon(f, 'file', { trustedDirs: [] });
    expect(r.targetType).toBe('sqlite');
  });
  void zlib;
});

describe('lean: trusted tools and limits', () => {
  it('resolver ignores PATH and cwd', async () => {
    const d = await mk(); const fake = path.join(d, 'otool'); await fs.writeFile(fake, '#!/bin/sh\n', { mode: 0o755 });
    const prev = process.env.PATH; process.env.PATH = `${d}:${prev}`;
    try { expect(resolveTrustedTool('otool', { dirs: ['/nonexistent-dir'] })).toBeNull(); } finally { process.env.PATH = prev; }
    expect(resolveTrustedTool('../otool', { dirs: [d] })).toBeNull();
    expect(resolveTrustedTool('otool', { dirs: [d] })).toBe(fake);
    expect(resolveTrustedTool('otool', { dirs: ['relative/dir'] })).toBeNull();
    expect(resolveTrustedTool('otool', { dirs: [d], platform: 'win32' })).toBeNull();
    for (const t of TRUSTED_DIRS) expect(path.isAbsolute(t)).toBe(true);
  });
  it('child env uses fixed dirs and no secrets', () => {
    process.env.GITHUB_TOKEN = 'ghp_secret';
    const env = buildChildEnv({ tmpDir: '/tmp/x' });
    delete process.env.GITHUB_TOKEN;
    expect(JSON.stringify(env)).not.toContain('ghp_secret');
    expect(env.PATH).toBe(TRUSTED_DIRS.join(path.delimiter));
    expect(env.HOME).toBe('/tmp/x');
  });
  it('stopCheck aborts before any probe', async () => {
    const d = await mk(); await makeApp(d);
    let ran = 0;
    const r = await recon(d, 'directory', { stopCheck: async () => true, toolRunner: async () => { ran += 1; return { ok: true, stdout: '' }; } });
    expect(r.aborted).toBe('stop-active');
    expect(ran).toBe(0);
  });
  it('missing tool becomes an unknown, never a failure', async () => {
    const d = await mk(); const f = path.join(d, 'lib.so');
    const b = Buffer.alloc(256); Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0]).copy(b); Buffer.from('some_printable_symbol_name').copy(b, 100);
    await fs.writeFile(f, b);
    const r = await recon(f, 'file', { trustedDirs: [], platform: 'linux' });
    expect(r.targetType).toBe('elf');
    expect(r.unknowns.length).toBeGreaterThan(0);
    expect(r.tools).toEqual([]);
  });
  it('output stays bounded on a large directory', async () => {
    const d = await mk();
    const files = {};
    for (let i = 0; i < 200; i += 1) files[`f${i}.js`] = `ipcMain.on('c${i}:ev${i}', f);\n`.repeat(50);
    await makeApp(d, files);
    const r = await recon(d, 'directory');
    expect(dump(r).length).toBeLessThan(64 * 1024);
  });
});
