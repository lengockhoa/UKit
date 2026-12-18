// @test-size medium
// Wave 9 (N=6): V5-16 real parsing/indexing/discovery workload through the INSTALLED refresh-index.mjs and
// query-index.mjs of a disposable consumer (ordinary install pipeline), with native and JS backends compared.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import fss from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const REPO = path.resolve(import.meta.dirname, '../..');
const ART = ['files.json', 'symbols.json', 'imports.json', 'calls.json', 'relations.json'];
let tmp; let project; let home; const O = {};
const pc = () => ({
  projectRoot: project, templatesRoot: path.join(REPO, 'template_project'), manifestPath: path.join(REPO, 'manifests/platform.full.yaml'),
  userManifestPath: path.join(REPO, 'manifests/platform.user.yaml'), packageRoot: REPO,
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
const write = async (rel, text) => { await fs.mkdir(path.dirname(path.join(project, rel)), { recursive: true }); await fs.writeFile(path.join(project, rel), text); };
const cli = (script, args, extraEnv = {}) => {
  const r = spawnSync(process.execPath, [path.join(project, '.claude/ukit/index', script), ...args], { cwd: project, encoding: 'utf8', timeout: 30000, env: { PATH: process.env.PATH, HOME: home, ...extraEnv } });
  return { out: `${r.stdout}${r.stderr}`, code: r.status };
};
const field = (out, k) => (out.split('\n').find((l) => l.startsWith(`${k}:`)) ?? '').slice(k.length + 1).trim();
const idx = (f) => JSON.parse(fss.readFileSync(path.join(project, '.cache/index', f), 'utf8'));
const snap = () => Object.fromEntries(ART.map((f) => { const o = idx(f); delete o.generatedAt; return [f, JSON.stringify(o)]; }));
const symbolsOf = (file) => idx('symbols.json').items.filter((s) => (s.filePath ?? s.file) === file).map((s) => s.name).sort();
const nativeInstalled = () => fss.existsSync(path.join(project, '.claude/ukit/native/manifest.json'));

beforeAll(async () => {
  tmp = fss.realpathSync(await fs.mkdtemp(path.join(os.tmpdir(), 'w96-index-')));
  project = path.join(tmp, 'project'); home = path.join(tmp, 'home');
  await fs.mkdir(project, { recursive: true }); await fs.mkdir(home, { recursive: true });
  const l = console.log; const w = console.warn; console.log = () => {}; console.warn = () => {};
  try { await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc(), dryRun: false, homeDir: home }); } finally { console.log = l; console.warn = w; }
  await write('web/a.js', 'import { b } from "./b.js";\nexport function alpha() { return b(); }\n');
  await write('web/b.js', 'export function b() { return 1; }\n');
  await write('web/c.js', 'export function gamma() { return 3; }\n');
  O.full = cli('refresh-index.mjs', ['--force']);
  O.symA1 = symbolsOf('web/a.js'); O.symC1 = symbolsOf('web/c.js');
  O.filesA1 = idx('files.json').items.find((f) => f.filePath === 'web/a.js');
  O.metaFp1 = idx('meta.json').sourceFingerprint.digest;
  // material input change: one file gains a symbol
  await write('web/b.js', 'export function b() { return 2; }\nexport function betaRenamedHelper() {}\n');
  O.inc = cli('refresh-index.mjs', ['--changed', 'web/b.js']);
  O.query = cli('query-index.mjs', ['betaRenamedHelper']);
  O.metaFp2 = idx('meta.json').sourceFingerprint.digest;
  O.afterInc = snap();
  // corrective change of the same file: the newer result replaces the older one, never a reused stale entry
  await write('web/b.js', 'export function b() { return 3; }\n');
  O.inc2 = cli('refresh-index.mjs', ['--changed', 'web/b.js']);
  O.queryGone = cli('query-index.mjs', ['betaRenamedHelper']);
  // injected failure: a corrupted artifact is rebuilt by the next full refresh
  await fs.writeFile(path.join(project, '.cache/index/symbols.json'), '{ not json');
  O.repair = cli('refresh-index.mjs', ['--force']);
  O.afterRepair = snap();
  // backend parity: same workload, native backend vs forced JS fallback, from a clean index each time
  await fs.rm(path.join(project, '.cache/index'), { recursive: true, force: true });
  O.nativeRun = cli('refresh-index.mjs', ['--force']); O.nativeSnap = snap();
  await fs.rm(path.join(project, '.cache/index'), { recursive: true, force: true });
  O.jsRun = cli('refresh-index.mjs', ['--force'], { UKIT_NATIVE: '0' }); O.jsSnap = snap();
}, 90000);
afterAll(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('V5-16 indexing workload through the installed runtime CLI', () => {
  // V5-16 #317
  it('the installed refresh-index builds a full index of the consumer and parses each source file once', () => {
    expect(O.full.code).toBe(0);
    expect(field(O.full.out, 'mode')).toBe('full');
    expect(field(O.full.out, 'parsed')).toBe('3');
    expect(field(O.full.out, 'root')).toBe(project);
    expect(O.symA1).toEqual(['alpha']); expect(O.symC1).toEqual(['gamma']);
  });

  // V5-16 #320 #432
  it('changing one file reparses only that file and keeps the untouched entries exactly as they were', () => {
    expect(field(O.inc.out, 'mode')).toBe('incremental');
    expect(field(O.inc.out, 'parsed')).toBe('1');
    expect(field(O.inc.out, 'reused')).toBe('2');
    expect(symbolsOf('web/a.js')).toEqual(O.symA1);
    expect(symbolsOf('web/c.js')).toEqual(O.symC1);
    expect(idx('files.json').items.find((f) => f.filePath === 'web/a.js').sha256).toBe(O.filesA1.sha256);
    expect(O.metaFp2).not.toBe(O.metaFp1);
  });

  // V5-16 #316
  it('the user facing query finds the new symbol in the changed file with its outline line', () => {
    expect(O.query.code).toBe(0);
    expect(O.query.out).toMatch(/1\. web\/b\.js \(score=\d+\)/);
    expect(O.query.out).toMatch(/reasons: symbol_exact:betaRenamedHelper/i);
    expect(O.query.out).toMatch(/2: export function betaRenamedHelper\(\)/);
  });

  // V5-16 #312
  it('after a corrective edit the earlier indexed symbol is dropped instead of being reused', () => {
    expect(field(O.inc2.out, 'parsed')).toBe('1');
    expect(JSON.parse(O.afterInc['symbols.json']).items.some((s) => s.name === 'betaRenamedHelper')).toBe(true);
    expect(idx('symbols.json').items.some((s) => s.name === 'betaRenamedHelper')).toBe(false);
    expect(O.queryGone.out).not.toMatch(/export function betaRenamedHelper/);
  });

  // V5-16 #318
  it('an injected corrupt symbols artifact is rebuilt by the next full refresh to valid symbols', () => {
    expect(O.repair.code).toBe(0);
    const sy = JSON.parse(O.afterRepair['symbols.json']);
    expect(sy.items.map((s) => s.name).sort()).toEqual(['alpha', 'b', 'gamma']);
  });

  // V5-16 #424 #431
  it('the native backend and the forced JS fallback produce identical index artifacts for the same workload', () => {
    expect(O.nativeRun.code).toBe(0); expect(O.jsRun.code).toBe(0);
    for (const f of ART) expect(O.nativeSnap[f], f).toBe(O.jsSnap[f]);
    expect(JSON.parse(O.nativeSnap['files.json']).items.length).toBeGreaterThan(3);
  });

  // V5-16 #424
  it.skipIf(!fss.existsSync(path.join(REPO, 'prebuilds/manifest.json')))('the parity comparison really used the installed native backend on the native run', async () => {
    if (!nativeInstalled()) return; // host without a shipped prebuild: parity above is JS vs JS
    const probe = path.join(tmp, 'probe.mjs');
    await fs.writeFile(probe, "import { pathToFileURL } from 'node:url';\nconst n = await import(pathToFileURL(process.argv[2]).href);\nprocess.stdout.write(JSON.stringify(n.describeNativeCapability()));\n");
    const r = spawnSync(process.execPath, [probe, path.join(project, '.claude/ukit/index/lib/native.mjs')], { cwd: project, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home } });
    expect(JSON.parse(r.stdout)).toMatchObject({ backend: 'native', reason: 'installed' });
    const off = spawnSync(process.execPath, [probe, path.join(project, '.claude/ukit/index/lib/native.mjs')], { cwd: project, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home, UKIT_NATIVE: '0' } });
    expect(JSON.parse(off.stdout)).toMatchObject({ backend: 'js-fallback', reason: 'disabled' });
  });
});
