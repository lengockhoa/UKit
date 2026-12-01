#!/usr/bin/env node
// Lean Intelligence benchmark (fixtures only, built in a mkdtemp dir, cleaned afterwards).
// Arm A = naive baseline an agent might dump (full printable strings / all JS bytes);
// Arm B = `leanRecon` projected through projectForModel (the text an agent actually sees).
// Per fixture: cold/warm wall ms, child maxRSS, projection bytes (~tokens = bytes/4) and fact recall
// against regex answer keys. Usage: node scripts/bench/tech-intel-tools.mjs [--json] [--out file.json]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildEnvelope, projectForModel } from '../../src/core/techIntel/evidence.js';
import { LEAN_VERSION, leanRecon, resolveTrustedTool } from '../../src/core/techIntel/lean.js';

const SELF = fileURLToPath(import.meta.url);

// ---------- child mode: one process per measurement so maxRSS is honest ----------
if (process.argv[2] === '--child') {
  const [, , , real, kind, findsJson] = process.argv;
  const finds = JSON.parse(findsJson || '[]');
  const run = async () => {
    const t = process.hrtime.bigint();
    const r = await leanRecon({ real, kind, finds });
    const env = buildEnvelope({ runId: 'run_bench', target: { relPath: path.basename(real), digest: 'bench' }, provider: { id: 'lean', version: LEAN_VERSION, op: 'recon' }, resultKey: 'bench', result: r });
    return { ms: Number(process.hrtime.bigint() - t) / 1e6, text: projectForModel(env) };
  };
  const cold = await run();
  const warm = await run();
  process.stdout.write(JSON.stringify({ cold: cold.ms, warm: warm.ms, maxRssKb: process.resourceUsage().maxRSS, text: cold.text }));
  process.exit(0);
}

const asJson = process.argv.includes('--json');
const outIdx = process.argv.indexOf('--out');
const outFile = outIdx > 0 ? process.argv[outIdx + 1] : null;

const WEB_MAIN = `const { app, BrowserWindow, ipcMain } = require('electron');
ipcMain.handle('vault:unlock', async (e, pw) => 1);
ipcMain.on('vault:lock', () => {});
function create() { return new BrowserWindow({ webPreferences: { preload: 'preload.js', contextIsolation: true, nodeIntegration: false } }); }
module.exports = { create };
//# sourceMappingURL=main.js.map
`;
const WEB_PRELOAD = `const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('vaultApi', { unlock: (pw) => ipcRenderer.invoke('vault:unlock', pw) });
`;

function packAsar(files) {
  const tree = { files: {} }; const chunks = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const parts = name.split('/'); let node = tree;
    for (const p of parts.slice(0, -1)) node = (node.files[p] ??= { files: {} });
    const buf = Buffer.from(content);
    node.files[parts.at(-1)] = { size: buf.length, offset: String(offset) }; offset += buf.length; chunks.push(buf);
  }
  const json = Buffer.from(JSON.stringify(tree));
  const pad = (4 - (json.length % 4)) % 4;
  const payload = 4 + json.length + pad;
  const head = Buffer.alloc(16);
  head.writeUInt32LE(4, 0); head.writeUInt32LE(payload + 4, 4); head.writeUInt32LE(payload, 8); head.writeUInt32LE(json.length, 12);
  return Buffer.concat([head, json, Buffer.alloc(pad), ...chunks]);
}

async function buildFixtures(root) {
  const fx = [];
  const app = path.join(root, 'app');
  await fs.mkdir(path.join(app, '.webpack'), { recursive: true });
  await fs.mkdir(path.join(app, 'node_modules', 'big'), { recursive: true });
  await fs.writeFile(path.join(app, 'package.json'), JSON.stringify({ name: 'bench-app', version: '1.2.3', main: '.webpack/main.js', dependencies: { electron: '30.0.0' } }));
  await fs.writeFile(path.join(app, '.webpack', 'main.js'), WEB_MAIN);
  await fs.writeFile(path.join(app, '.webpack', 'preload.js'), WEB_PRELOAD);
  await fs.writeFile(path.join(app, 'node_modules', 'big', 'index.js'), `module.exports = '${'x'.repeat(200_000)}';\n`);
  const keysJs = [/bench-app@1\.2\.3/, /vault:unlock/, /vault:lock/, /exposeInMainWorld/, /sourceMappingURL/, /contextIsolation/];
  fx.push({ name: 'js-app-dir', real: app, kind: 'directory', finds: [], keys: keysJs, baseline: 'dir' });
  const asar = path.join(root, 'app.asar');
  await fs.writeFile(asar, packAsar({ 'package.json': await fs.readFile(path.join(app, 'package.json'), 'utf8'), '.webpack/main.js': WEB_MAIN, '.webpack/preload.js': WEB_PRELOAD }));
  fx.push({ name: 'app.asar', real: asar, kind: 'file', finds: [], keys: keysJs, baseline: 'file' });

  const goBin = ['/usr/local/go/bin/go', resolveTrustedTool('go')].find((p) => p && existsSync(p));
  if (goBin) {
    const gd = path.join(root, 'gosrc'); await fs.mkdir(gd);
    await fs.writeFile(path.join(gd, 'go.mod'), 'module example.com/benchgo\n\ngo 1.21\n');
    await fs.writeFile(path.join(gd, 'main.go'), 'package main\nimport "fmt"\nfunc main() { fmt.Println("hello-bench-go") }\n');
    const out = path.join(root, 'benchgo');
    const r = spawnSync(goBin, ['build', '-o', out, '.'], { cwd: gd, env: { PATH: '/usr/bin:/bin', HOME: root, GOCACHE: path.join(root, 'gocache'), GOFLAGS: '-mod=mod', GOTOOLCHAIN: 'local' }, encoding: 'utf8', timeout: 120000 });
    if (r.status === 0) fx.push({ name: 'go-binary', real: out, kind: 'file', finds: [], keys: [/Go toolchain go1\./, /example\.com\/benchgo/], baseline: 'file' });
  }
  const cc = ['/usr/bin/clang', '/usr/bin/cc', '/usr/bin/gcc'].find((p) => existsSync(p));
  if (cc) {
    const c = path.join(root, 'lib.c');
    await fs.writeFile(c, 'int bench_public_add(int a, int b) { return a + b; }\nconst char *bench_public_name(void) { return "bench-lib"; }\n');
    const out = path.join(root, process.platform === 'darwin' ? 'libbench.dylib' : 'libbench.so');
    const r = spawnSync(cc, process.platform === 'darwin' ? ['-dynamiclib', '-o', out, c] : ['-shared', '-fPIC', '-o', out, c], { env: { PATH: '/usr/bin:/bin', HOME: root, TMPDIR: root }, encoding: 'utf8', timeout: 60000 });
    if (r.status === 0) fx.push({ name: 'c-shared-lib', real: out, kind: 'file', finds: [], keys: [/bench_public_add/, /bench_public_name/], baseline: 'file' });
  }
  const sq = resolveTrustedTool('sqlite3');
  if (sq) {
    const db = path.join(root, 'bench.db');
    const r = spawnSync(sq, [db, 'CREATE TABLE accounts(id INTEGER PRIMARY KEY, email TEXT); CREATE TABLE sessions(token TEXT, account_id INTEGER);'], { env: { PATH: '/usr/bin:/bin', HOME: root }, encoding: 'utf8', timeout: 30000 });
    if (r.status === 0) fx.push({ name: 'sqlite-db', real: db, kind: 'file', finds: [], keys: [/accounts/, /sessions/], baseline: 'file' });
  }
  return fx;
}

async function naiveBaseline(fx) {
  // What an agent would dump: all JS bytes of the directory (incl. vendored) or every printable string.
  const files = [];
  const walk = async (d) => { for (const e of await fs.readdir(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) await walk(f); else files.push(f); } };
  if (fx.baseline === 'dir') await walk(fx.real); else files.push(fx.real);
  const parts = [];
  for (const f of files) {
    const buf = await fs.readFile(f);
    if (fx.baseline === 'dir') parts.push(buf.toString('latin1'));
    else parts.push(buf.toString('latin1').replace(/[^\x20-\x7e\n]+/g, '\n'));
  }
  return parts.join('\n');
}

const recall = (text, keys) => keys.filter((k) => k.test(text)).length / keys.length;
const q = (n) => (n >= 100 ? n.toFixed(0) : n.toFixed(1));

const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'ukit-lean-bench-'));
const rows = [];
try {
  for (const fx of await buildFixtures(root)) {
    const child = spawnSync(process.execPath, [SELF, '--child', fx.real, fx.kind, JSON.stringify(fx.finds)], { encoding: 'utf8', timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
    if (child.status !== 0) { rows.push({ fixture: fx.name, error: (child.stderr || 'child failed').slice(0, 200) }); continue; }
    const b = JSON.parse(child.stdout);
    const base = await naiveBaseline(fx);
    rows.push({
      fixture: fx.name,
      coldMs: Number(q(b.cold)), warmMs: Number(q(b.warm)), maxRssMb: Math.round(b.maxRssKb / 1024),
      baselineBytes: Buffer.byteLength(base), leanBytes: Buffer.byteLength(b.text),
      baselineTokens: Math.round(Buffer.byteLength(base) / 4), leanTokens: Math.round(Buffer.byteLength(b.text) / 4),
      baselineRecall: Number(recall(base, fx.keys).toFixed(2)), leanRecall: Number(recall(b.text, fx.keys).toFixed(2)),
    });
  }
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

const report = { version: LEAN_VERSION, platform: `${process.platform}-${process.arch}`, node: process.versions.node, rows };
if (outFile) await fs.writeFile(outFile, `${JSON.stringify(report, null, 2)}\n`);
if (asJson) process.stdout.write(`${JSON.stringify(report)}\n`);
else {
  const lines = ['| fixture | cold ms | warm ms | maxRSS MB | A bytes (~tok) | B bytes (~tok) | A recall | B recall |', '|---|---|---|---|---|---|---|---|'];
  for (const r of rows) lines.push(r.error ? `| ${r.fixture} | error: ${r.error} |||||||` : `| ${r.fixture} | ${r.coldMs} | ${r.warmMs} | ${r.maxRssMb} | ${r.baselineBytes} (${r.baselineTokens}) | ${r.leanBytes} (${r.leanTokens}) | ${r.baselineRecall} | ${r.leanRecall} |`);
  process.stdout.write(`${lines.join('\n')}\n`);
}
process.exit(rows.some((r) => r.error) ? 1 : 0);
