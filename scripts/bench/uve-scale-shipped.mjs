#!/usr/bin/env node
// Scale bench of the SHIPPED engine: every number comes from `test-batches.mjs` / `refresh-index.mjs` run as a user runs them on
// generated git projects (layered modules, JSON fixtures, a real SQLite database per test file, real vitest).
//   node scripts/bench/uve-scale-shipped.mjs --sizes 1000,5000 --out <file.json> [--full-max 10000] [--shared-max 10000] [--workers 2]
// The project's own gate must be open before anything is skipped, so each project first gets the evidence of `uve shadow` run on
// the smallest generated project (same generator, same rules, same machine key); that calibration is recorded in the output.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { generate } from './uve-scale.mjs';
import { repoPrebuiltBin } from '../../template_project/.claude/ukit/index/uve.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const IDX = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index');
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const DB = "const { DatabaseSync } = process.getBuiltinModule('node:sqlite');\nimport { beforeAll, afterAll } from 'vitest';\nlet db;\nbeforeAll(() => { db = new DatabaseSync(':memory:'); db.exec('create table entry(id integer primary key, hours integer)'); const s = db.prepare('insert into entry(hours) values (?)'); for (let i = 0; i < 50; i += 1) s.run(i); });\nafterAll(() => db.close());\n";
const DB_CASE = "  it('database', () => { expect(db.prepare('select sum(hours) s from entry').get().s).toBe(1225); });\n";

export function makeProject(dir, cases) {
  const g = generate(dir, cases);
  const contracts = Math.max(1, Math.round(g.files / 100)); // one response contract per ~100 test files
  fs.mkdirSync(path.join(dir, 'src/contract'), { recursive: true });
  for (let i = 0; i < contracts; i += 1) fs.writeFileSync(path.join(dir, `src/contract/api${i}.js`), `export const strict = true;\nexport const LIMIT = ${i} + 7;\n`);
  // One region whose size never changes: five test files, whatever the project size.
  fs.mkdirSync(path.join(dir, 'src/zone'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'src/zone/rate.js'), 'export const rate = (n) => n * 2;\n');
  for (let i = 0; i < 5; i += 1) fs.writeFileSync(path.join(dir, `tests/zone${i}.test.js`), `import { describe, it, expect } from 'vitest';\nimport { rate as m0 } from '../src/zone/rate.js';\ndescribe('zone ${i}', () => {\n  it('rate', () => { expect(m0(${i})).toBe(${i * 2}); });\n});\n`);
  g.files += 5;
  // Real expectations: the value every imported module returns now is written into the test, so a wrong calculation fails.
  const tests = fs.readdirSync(path.join(dir, 'tests'));
  const golden = path.join(dir, 'golden.mjs');
  fs.writeFileSync(golden, `import fs from 'node:fs';const out={};for(const f of fs.readdirSync('tests')){const s=fs.readFileSync('tests/'+f,'utf8');out[f]=[];for(const m of s.matchAll(/import \\{ (\\w+) as m\\d+ \\} from '\\.\\.\\/(.+?)'/g))out[f].push((await import(process.cwd()+'/'+m[2]))[m[1]](3));}process.stdout.write(JSON.stringify(out));`);
  const g0 = spawnSync(process.execPath, [golden], { timeout: 600_000, cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 }); if (g0.status !== 0) throw new Error(`golden: ${g0.stderr.slice(0, 300)}`);
  const want = JSON.parse(g0.stdout); fs.rmSync(golden);
  tests.forEach((f, i) => {
    const p = path.join(dir, 'tests', f); const s = fs.readFileSync(p, 'utf8');
    const at = s.indexOf('describe('); const body = s.indexOf('\n', at) + 1;
    const values = `  it('values', () => { expect([${want[f].map((_, k) => `m${k}(3)`).join(', ')}]).toEqual(${JSON.stringify(want[f])}); });\n`;
    const c = i % 10 === 0 ? Math.floor(i / 10) % contracts : null;
    const imp = c == null ? '' : `import { strict, LIMIT } from '../src/contract/api${c}.js';\n`;
    const contract = c == null ? '' : `  it('contract', () => { expect([strict, LIMIT]).toEqual([true, ${c + 7}]); });\n`;
    fs.writeFileSync(p, `${s.slice(0, at)}${imp}${DB}${s.slice(at, body)}${DB_CASE}${values}${contract}${s.slice(body)}`);
  });
  fs.rmSync(path.join(dir, '.cache'), { recursive: true, force: true });
  fs.writeFileSync(path.join(dir, '.gitignore'), 'node_modules\n.cache\n.ukit\n.home\n');
  fs.mkdirSync(path.join(dir, '.home'), { recursive: true });
  g.extraCases = 5 + tests.length * 2 + Math.ceil(tests.length / 10); g.contracts = contracts;
  return g;
}

/** One measured child: wall, CPU of the whole waited process tree, and the largest single process of it. */
export function timed(cwd, home, args) {
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), UKIT_UVE_SLOTS: '0', UKIT_NATIVE_BIN: repoPrebuiltBin(ROOT) ?? '' };
  for (const k of ['VITEST', 'NODE_ENV', 'UKIT_RELEASE_VERIFY']) delete env[k];
  const mac = process.platform === 'darwin';
  const t0 = performance.now();
  const r = spawnSync(mac ? '/usr/bin/time' : process.execPath, mac ? ['-l', process.execPath, ...args] : args, { cwd, env, encoding: 'utf8', maxBuffer: 1 << 29, timeout: 150 * 60 * 1000 });
  const wallMs = Math.round(performance.now() - t0);
  const n = (re) => { const m = re.exec(r.stderr ?? ''); return m ? Number(m[1]) : null; };
  const user = n(/([\d.]+)\s+user/); const sys = n(/([\d.]+)\s+sys/); const rss = n(/(\d+)\s+maximum resident set size/);
  let json = null; try { json = JSON.parse(r.stdout); } catch { /* recorded as null */ }
  return { status: r.status, wallMs, cpuS: user == null ? null : Math.round((user + sys) * 100) / 100, peakRssMb: rss == null ? null : Math.round(rss / 1048576), json, stdout: r.stdout, stderr: r.stderr };
}

export function measureSize({ dir, cases, ledger = null, full = true, home, workers = null }) {
  const g = makeProject(dir, cases);
  const git = (...a) => spawnSync('git', a, { timeout: 60_000, cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28 });
  git('init', '-q'); git('config', 'user.email', 'a@example.invalid'); git('config', 'user.name', 'x'); git('add', '-A'); git('commit', '-qm', 'base');
  const cli = (...a) => timed(dir, home, [path.join(IDX, 'test-batches.mjs'), a[0], '--framework', 'vitest', '--root', dir, '--json', ...(workers && a[0] === 'run' ? ['--workers', String(workers)] : []), ...a.slice(1)]);
  const index = (rel) => timed(dir, home, [path.join(IDX, 'refresh-index.mjs'), '--root', dir, ...(rel ? ['--changed', rel] : [])]);
  const cost = ({ wallMs, cpuS, peakRssMb, status }) => ({ wallMs, cpuS, peakRssMb, exitCode: status });
  const row = (r) => { const p = r.json?.plan; const c = p?.counts ?? {}; return { ...cost(r), verdict: r.json?.verdict ?? null, required: (c.required ?? 0) + (c.executed ?? 0), cached: c.cached ?? null, unaffected: c.unaffected ?? null, selectionRatio: p ? Math.round((((c.required ?? 0) + (c.executed ?? 0)) / g.files) * 1e5) / 1e5 : null }; };
  const out = { cases: cases + g.extraCases, testFiles: g.files, modules: g.modules, importEdges: g.edges, scenarios: {} };
  out.indexFull = cost(index());
  if (ledger) { const d = path.join(dir, '.ukit/storage/uve/shadow'); fs.mkdirSync(d, { recursive: true }); fs.copyFileSync(ledger, path.join(d, path.basename(ledger))); const e = cli('uve', 'gate', '--evaluate'); out.gateOpen = e.json?.open === true; }
  const S = out.scenarios;
  S.coldPlan = row(cli('plan', '--changed'));
  if (full) { S.coldRun = row(cli('run', '--changed')); S.warmUnchanged = row(cli('run', '--changed')); }
  const change = (rel, fn) => { const p = path.join(dir, rel); const s = fs.readFileSync(p, 'utf8'); fs.appendFileSync(p, `// edited ${rel}\n`); const idx = cost(index(rel)); const r = fn(); fs.writeFileSync(p, s); index(rel); return { file: rel, indexUpdate: idx, ...r }; };
  const zone = 'src/zone/rate.js';
  S.isolatedPlan = change(zone, () => row(cli('plan', '--changed')));
  if (full) S.isolatedRun = change(zone, () => row(cli('run', '--changed')));
  const leaf = `src/l5/m${g.perLayer - 1}.js`; const mid = 'src/l3/m0.js'; const core = 'src/core/util0.js';
  S.localizedPlan = change(leaf, () => row(cli('plan', '--changed')));
  if (full && cases <= Number(arg('--full-max', '10000'))) { S.localizedRun = change(leaf, () => row(cli('run', '--changed'))); S.moduleRun = change(mid, () => row(cli('run', '--changed'))); }
  else S.modulePlan = change(mid, () => row(cli('plan', '--changed')));
  S.sharedPlan = change(core, () => row(cli('plan', '--changed')));
  if (full && cases <= Number(arg('--shared-max', arg('--full-max', '10000')))) S.sharedRun = change(core, () => row(cli('run', '--changed')));
  S.configPlan = change('vitest.config.js', () => row(cli('plan', '--changed')));
  { const p = path.join(dir, 'package.json'); const s = fs.readFileSync(p, 'utf8'); fs.writeFileSync(p, s.replace('}', ',"dependencies":{"x":"1.0.0"}}')); const idx = cost(index('package.json')); S.dependencyPlan = { file: 'package.json', indexUpdate: idx, ...row(cli('plan', '--changed')) }; fs.writeFileSync(p, s); index('package.json'); }
  { const p = path.join(dir, 'tests/added.test.js'); fs.writeFileSync(p, "import { it, expect } from 'vitest';\nit('added', () => { expect(1).toBe(1); });\n"); const idx = cost(index('tests/added.test.js')); S.discoveryPlan = { file: 'tests/added.test.js', indexUpdate: idx, ...row(cli('plan', '--changed')) }; fs.rmSync(p); index('tests/added.test.js'); }
  return out;
}

function main() {
  const sizes = arg('--sizes', '1000').split(',').map(Number);
  const runMax = Number(arg('--run-max', '100000'));
  const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uve-scale-')));
  const home = path.join(tmp, 'home'); fs.mkdirSync(home);
  const outFile = path.resolve(arg('--out', path.join(tmp, 'out.json')));
  const out = { schema: 1, measured: 'shipped test-batches.mjs / refresh-index.mjs', date: new Date().toISOString().slice(0, 10), commit: spawnSync('git', ['rev-parse', 'HEAD'], { timeout: 60_000, cwd: ROOT, encoding: 'utf8' }).stdout.trim(), node: process.version, platform: `${process.platform}-${process.arch}`, cores: os.cpus().length, ramGB: Math.round(os.totalmem() / 2 ** 30), command: `node scripts/bench/uve-scale-shipped.mjs ${process.argv.slice(2).filter((a, i, l) => a !== '--out' && l[i - 1] !== '--out').join(' ')}`, loadAvgStart: os.loadavg().map((x) => Math.round(x * 10) / 10), note: 'shared machine; peakRssMb is the largest single process', sizes: [] };
  const save = () => fs.writeFileSync(outFile, `${JSON.stringify(out, null, 2)}\n`);
  try {
    const cal = path.join(tmp, 'cal'); makeProject(cal, 1000);
    const git = (...a) => spawnSync('git', a, { timeout: 60_000, cwd: cal, encoding: 'utf8' });
    git('init', '-q'); git('config', 'user.email', 'a@example.invalid'); git('config', 'user.name', 'x'); git('add', '-A'); git('commit', '-qm', 'base');
    timed(cal, home, [path.join(IDX, 'refresh-index.mjs'), '--root', cal]);
    const c = timed(cal, home, [path.join(IDX, 'test-batches.mjs'), 'uve', 'shadow', '--limit', '36', '--framework', 'vitest', '--root', cal, '--json']);
    out.calibration = { open: c.json?.open ?? null, stats: c.json?.stats ?? null, reasons: c.json?.reasons ?? null, wallMs: c.wallMs };
    const d = path.join(cal, '.ukit/storage/uve/shadow'); const found = fs.existsSync(d) && fs.readdirSync(d).find((n) => n.startsWith('shadow-')); const ledger = c.json?.open && found ? path.join(d, found) : null;
    if (found) out.calibration.snapshotMs = JSON.parse(fs.readFileSync(path.join(d, found), 'utf8')).snapshot.createMs; save();
    for (const s of sizes) { const dir = path.join(tmp, `n${s}`); process.stderr.write(`size ${s}\n`); out.sizes.push(measureSize({ dir, cases: s, ledger, home, full: s <= runMax, workers: Number(arg('--workers', '0')) || null })); save(); fs.rmSync(dir, { recursive: true, force: true }); }
    out.loadAvgEnd = os.loadavg().map((x) => Math.round(x * 10) / 10); save();
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  process.stdout.write(`${outFile}\n`);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
