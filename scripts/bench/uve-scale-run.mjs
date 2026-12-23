#!/usr/bin/env node
// What a UVE verification costs in projects of 1,000 to 100,000 test cases, measured on the shipped commands themselves:
// refresh-index and `test-batches run --changed`, next to plain vitest over the whole project. (uve-scale.mjs models selection with code of its own.)
//   node scripts/bench/uve-scale-run.mjs --scratch <new dir> --out <file> [--sizes 1000,5000] [--reps 1]
// --sizes none --real <name>=<clone>=<leaf module>=<core module>,... measures existing projects with their own tests instead.
// --narrow measures one fixed change that four test files depend on, in projects whose files declare what they read.
// macOS only: disk I/O and processes come from proc_pid_rusage, sampled every 250 ms over the process tree, so the last
// quarter second of a short process can be missing. Needs a native binary (UKIT_NATIVE_BIN or prebuilds/).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as uve from '../../template_project/.claude/ukit/index/uve.mjs';
import { goodResults, writeShadow } from '../../tests/helpers/uveGateLedger.mjs';
import { generate } from './uve-scale.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INDEX = path.join(HERE, 'template_project/.claude/ukit/index');
const arg = (name, fallback = null) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };

/** Memory, processes and disk traffic of a process tree, sampled from the kernel's own per-process counters (macOS). */
export const SAMPLER = `
import ctypes, json, subprocess, sys, time
lib = ctypes.CDLL('/usr/lib/libproc.dylib'); top = int(sys.argv[1]); seen = {}; peak_rss = 0; peak_n = 0; samples = 0
while True:
    rows = [l.split() for l in subprocess.run(['ps', '-axo', 'pid=,ppid='], capture_output=True, text=True).stdout.splitlines()]
    kids = {}
    for pid, ppid in rows: kids.setdefault(int(ppid), []).append(int(pid))
    if not any(int(p) == top for p, _ in rows): break
    tree = []; todo = [top]
    while todo:
        x = todo.pop(); tree.append(x); todo += kids.get(x, [])
    rss = 0; alive = 0
    for pid in tree:
        b = ctypes.create_string_buffer(512)
        if lib.proc_pid_rusage(pid, 2, b) != 0: continue
        v = (ctypes.c_uint64 * 18).from_buffer_copy(b.raw[16:160]); seen[(pid, v[8])] = (v[16], v[17]); rss += v[6]; alive += 1
    peak_rss = max(peak_rss, rss); peak_n = max(peak_n, alive); samples += 1; time.sleep(0.25)
print(json.dumps({'samples': samples, 'processesSeen': len(seen), 'processesPeak': peak_n, 'treeRssPeakMB': round(peak_rss / 1048576), 'diskReadMB': round(sum(a for a, _ in seen.values()) / 1048576, 1), 'diskWrittenMB': round(sum(b for _, b in seen.values()) / 1048576, 1)}))
`;

/** Runs node with args in cwd: wall and CPU of the finished tree, plus the sampled peak memory, disk I/O and process count. */
export async function measure(args, cwd, env, out) {
  const load = os.loadavg()[0]; const started = performance.now();
  const child = spawn('/usr/bin/time', ['-l', process.execPath, ...args], { cwd, env, stdio: ['ignore', fs.openSync(out, 'w'), 'pipe'] });
  const sampler = spawn('python3', ['-I', '-c', SAMPLER, String(child.pid)], { stdio: ['ignore', 'pipe', 'inherit'] });
  let err = ''; let sampled = ''; child.stderr.on('data', (d) => { err = (err + d).slice(-20_000); }); sampler.stdout.on('data', (d) => { sampled += d; });
  const over = new Promise((r) => sampler.on('close', r));
  const status = await new Promise((r) => child.on('close', r)); const wallMs = Math.round(performance.now() - started); await over;
  const num = (re) => Number(re.exec(err)?.[1] ?? NaN);
  return { status, wallMs, cpuS: +(num(/([\d.]+) user/) + num(/([\d.]+) sys/)).toFixed(2), loadBefore: +load.toFixed(1), ...JSON.parse(sampled) };
}

export function prepare(root, cases) {
  const gen = generate(root, cases); fs.rmSync(path.join(root, '.cache'), { recursive: true });
  const write = (f, s) => fs.writeFileSync(path.join(root, f), s);
  // One test file in ten reads its fixture through node:fs, so its result is never reused; the others import it.
  const fixture = (i, s) => (i % 10 === 0 ? s : s.replace(/^import fs .*\n/m, '').replace(/^const fx = .*new URL\('([^']+)'.*$/m, "import fx from '$1';"));
  // Every file also pays for a shared setup module and an asynchronous fixture of its own.
  write('tests/setup.js', "import { beforeEach } from 'vitest';\nbeforeEach(() => { globalThis.now = performance.now(); });\n");
  for (let i = 0; i < gen.files; i += 1) { const f = `tests/t${i}.test.js`; const s = fixture(i, fs.readFileSync(path.join(root, f), 'utf8')); write(f, s.replace('{ describe, it, expect }', '{ beforeAll, describe, it, expect }').replace(/^describe\(.*$/m, (l) => `${l}\n  beforeAll(async () => { await new Promise((r) => setTimeout(r, 5)); });`)); }
  write('vitest.config.js', "export default { test: { include: ['tests/**/*.test.js'], setupFiles: ['./tests/setup.js'] } };\n");
  write('package-lock.json', '{"name":"uve-synth","lockfileVersion":3,"packages":{}}\n'); write('.gitignore', 'node_modules\n.cache\n.ukit\n');
  // Its own copy of the runner, so that a runner update can be measured; everything else is linked.
  const linked = path.join(HERE, 'node_modules'); const own = path.join(root, 'node_modules'); fs.rmSync(own); fs.mkdirSync(own);
  for (const e of fs.readdirSync(linked)) if (e !== 'vitest') fs.symlinkSync(fs.realpathSync(path.join(linked, e)), path.join(own, e));
  fs.cpSync(fs.realpathSync(path.join(linked, 'vitest')), path.join(own, 'vitest'), { recursive: true });
  const git = (...a) => { const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', timeout: 600_000 }); if (r.status !== 0) throw new Error(r.stderr); };
  git('init', '-q'); git('config', 'user.email', 'bench@example.invalid'); git('config', 'user.name', 'bench');
  return { gen, git, write, read: (f) => fs.readFileSync(path.join(root, f), 'utf8') };
}

const openGate = async (root) => { writeShadow(root, goodResults()); await uve.evaluateGate(root, { nativeProbe: async () => true }); }; // a project whose gate is open

/** The steps of one project: `verify` refreshes the index and runs the affected tests, `plain` runs its own runner over everything. */
function stepper({ root, row, git, env, log, runner }) {
  const out = path.join(root, '.git', 'bench-out'); const label = row.name ?? row.cases;
  const refresh = (files) => measure([path.join(INDEX, 'refresh-index.mjs'), '--root', root, ...(files?.length ? ['--changed', files.join(',')] : [])], root, env, out);
  const verifyStep = async (name, files) => {
    const index = await refresh(files); const run = await measure([path.join(INDEX, 'test-batches.mjs'), 'run', '--changed', '--json', '--root', root], root, env, out);
    let body; try { body = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { body = {}; }
    row.steps[name] = { changed: files ?? [], index, run, feedbackMs: index.wallMs + run.wallMs, verdict: body.verdict ?? null, error: body.error ?? null, casesRun: body.counts?.passed ?? null, files: body.plan?.counts ?? null, forcedAll: body.plan?.forcedAll ?? null, timing: body.timing ?? null, gateOpen: body.selection?.gateOpen ?? null };
    log(`${label} ${name}: ${row.steps[name].verdict} ${row.steps[name].casesRun} cases, ${Math.round(row.steps[name].feedbackMs / 1000)} s`);
  };
  return {
    verify: async (name, files) => { await verifyStep(name, files); git('add', '-A'); if (files?.length) git('commit', '-qm', name); },
    plain: async (name) => { row.steps[name] = { run: await measure([path.join(root, runner[0]), ...runner.slice(1)], root, env, out) }; log(`${label} ${name}: status ${row.steps[name].run.status}, ${Math.round(row.steps[name].run.wallMs / 1000)} s`); },
  };
}

/** An existing project with its own tests, in a copy: nothing but a comment is added to one of its leaf modules and to its core module. */
export async function measureReal({ name, dir, leaf, core }, root, env, log = () => {}) {
  fs.cpSync(dir, root, { recursive: true, verbatimSymlinks: true, filter: (f) => !['.ukit', '.cache'].includes(path.relative(dir, f)) });
  const git = (...a) => { const r = spawnSync('git', a, { cwd: root, encoding: 'utf8', timeout: 600_000 }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout.trim(); };
  const row = { name, commit: git('rev-parse', 'HEAD'), steps: {} }; git('config', 'user.email', 'bench@example.invalid'); git('config', 'user.name', 'bench'); git('config', 'commit.gpgsign', 'false'); git('config', 'core.hooksPath', '/dev/null');
  fs.appendFileSync(path.join(root, '.git/info/exclude'), '\nnode_modules\n.cache\n.ukit\n'); await openGate(root); git('add', '-A'); git('commit', '-qm', 'gate');
  const jest = fs.existsSync(path.join(root, 'node_modules/jest')); row.runner = jest ? 'jest' : 'vitest';
  const { verify, plain } = stepper({ root, row, git, env, log, runner: jest ? ['node_modules/jest/bin/jest.js', '--silent'] : ['node_modules/vitest/vitest.mjs', 'run', '--reporter=dot'] });
  const touch = (f) => { fs.appendFileSync(path.join(root, f), '\n// measured\n'); return [f]; };
  await plain('plain'); await verify('cold-cache'); await verify('warm-unchanged', []); await verify('small-change', touch(leaf)); await verify('shared-core-change', touch(core)); await plain('plain-again');
  return row;
}

export async function measureSize(root, cases, env, log = () => {}) {
  const { gen, git, write, read } = prepare(root, cases);
  await openGate(root);
  git('add', '-A'); git('commit', '-qm', 'base');
  const row = { cases, testFiles: gen.files, modules: gen.modules, edges: gen.edges, steps: {} };
  const { verify, plain } = stepper({ root, row, git, env, log, runner: ['node_modules/vitest/vitest.mjs', 'run', '--reporter=dot'] });
  const module = (layer, i = 0) => gen.mods.filter((m) => m.layer === layer)[i].f;
  const rename = (f, api) => { write(f, read(f).replace(/\) % 1000003;/, `) % 1000003 + 0;${api ? '\nexport const added = 1;' : ''}`)); return f; };
  await plain('plain-vitest');
  await verify('cold-cache');
  await verify('warm-unchanged', []);
  await verify('small-change', [rename(gen.mods.filter((m) => m.layer === 5).find((m) => fs.readdirSync(path.join(root, 'tests')).some((t) => t.endsWith('.test.js') && read(`tests/${t}`).includes(`'../${m.f}'`))).f)]);
  await verify('medium-change', [0, 1, 2].map((i) => rename(module(3, i), true)));
  write('src/core/util0.js', `${read('src/core/util0.js')}export const more = 1;\n`); await verify('shared-core-change', ['src/core/util0.js']);
  write('vitest.config.js', read('vitest.config.js').replace("['./tests/setup.js']", "['./tests/setup.js'], retry: 0")); await verify('configuration-change', ['vitest.config.js']);
  write('package-lock.json', read('package-lock.json').replace('{}', '{"node_modules/left":{"version":"1.0.0"}}')); await verify('lockfile-change', ['package-lock.json']);
  const pkg = 'node_modules/vitest/package.json'; write(pkg, read(pkg).replace(/"version": "[^"]+"/, '"version": "2.1.10"')); await verify('runner-update', []);
  await plain('plain-vitest-again');
  return row;
}

/** Every test file that reads its fixture through node:fs says so, the way a project declares it: which file, and why that is all. */
export function declareInputs(root) {
  const evidenceContracts = {};
  for (const n of fs.readdirSync(path.join(root, 'tests'))) {
    const fixture = /^import fs .*[\s\S]*new URL\('\.\.\/([^']+)'/m.exec(fs.readFileSync(path.join(root, 'tests', n), 'utf8'))?.[1];
    if (fixture) evidenceContracts[`tests/${n}`] = { allow: { filesystem: 'reads only its own fixture' }, inputs: [fixture] };
  }
  const file = path.join(root, '.ukit/storage/test-batches.json'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify({ evidenceContracts }));
  return Object.keys(evidenceContracts).length;
}

/** The same narrow change at every size: one module that exactly `reach` test files import, in a project that declares its inputs. */
export async function measureNarrow(root, cases, env, log = () => {}, reach = 4) {
  const { gen, git, write, read } = prepare(root, cases); const declared = declareInputs(root); await openGate(root); git('add', '-A'); git('commit', '-qm', 'base');
  const row = { cases, testFiles: gen.files, declared, reach, steps: {} }; const { verify } = stepper({ root, row, git, env, log });
  const tests = fs.readdirSync(path.join(root, 'tests')).filter((t) => t.endsWith('.test.js')).map((t) => read(`tests/${t}`));
  const target = gen.mods.find((m) => m.layer === 5 && tests.filter((t) => t.includes(`'../${m.f}'`)).length === reach).f;
  await verify('cold-cache'); await verify('warm-unchanged', []);
  write(target, read(target).replace(/\) % 1000003;/, ') % 1000003 + 0;')); await verify('narrow-change', [target]);
  return row;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const scratch = arg('--scratch'); const outFile = arg('--out');
  if (!scratch || !outFile || process.platform !== 'darwin') { console.error('usage (macOS): uve-scale-run.mjs --scratch <new dir> --out <file> [--sizes 1000,5000] [--reps 1]'); process.exit(2); }
  if (fs.existsSync(scratch)) throw new Error('--scratch must not exist yet');
  const home = path.join(scratch, 'home'); fs.mkdirSync(home, { recursive: true });
  Object.assign(process.env, { HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex') }); process.env.UKIT_NATIVE_BIN ??= uve.repoPrebuiltBin(HERE);
  const doc = { schema: 1, kind: 'uve-scale-run', date: new Date().toISOString(), machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), node: process.version }, rulesHash: uve.rulesHash(), casesPerFile: 20, filesReadingTheFilesystem: '1 in 10', note: 'synthetic projects, one after the other on a machine that was also doing other work (loadBefore)', results: [] };
  const sizes = arg('--sizes', '1000,5000,10000,25000,50000,100000');
  for (const spec of (arg('--real') ?? '').split(',').filter(Boolean)) {
    const [name, dir, leaf, core] = spec.split('=');
    doc.results.push(await measureReal({ name, dir: fs.realpathSync(dir), leaf, core }, path.join(fs.realpathSync(scratch), `real-${name}`), process.env, (l) => console.error(`[scale] ${l}`)));
    fs.writeFileSync(outFile, `${JSON.stringify(doc, null, 1)}\n`);
  }
  for (const size of sizes === 'none' ? [] : sizes.split(',').map(Number)) for (let rep = 1; rep <= Number(arg('--reps', '1')); rep += 1) {
    const root = path.join(fs.realpathSync(scratch), `p${size}-${rep}`);
    doc.results.push({ rep, ...await (process.argv.includes('--narrow') ? measureNarrow : measureSize)(root, size, process.env, (l) => console.error(`[scale] ${l}`)) });
    fs.writeFileSync(outFile, `${JSON.stringify(doc, null, 1)}\n`); fs.rmSync(root, { recursive: true, force: true });
  }
}
