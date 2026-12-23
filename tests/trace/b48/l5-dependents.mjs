// Records one run of every test file that names a product file the V5-01 slice changed: what was selected, what each file gave.
// `node tests/trace/b48/l5-dependents.mjs <out.json>`; the committed record is read by l5-dependents.test.js.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SLICES = ['docs/release/evidence/v5-b48-l5-admission-slice.json', 'docs/release/evidence/v5-b48-l7-review-slice.json'];
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** The product files the two slice records name. */
export const changedFiles = () => [...new Set(SLICES.flatMap((f) => JSON.parse(read(f)).changes.map((c) => c.file)))].sort();
const walk = (d) => fs.readdirSync(path.join(ROOT, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(`${d}/${e.name}`) : [`${d}/${e.name}`]));
// tests/handoff holds plain scripts that vitest.config excludes: node runs them, exit 0 is a pass. Fixture suites are run by the tests that own them.
export const isScript = (f) => f.startsWith('tests/handoff/');
/** Every test file that names one of them by its last two path parts. */
export function dependents() {
  const keys = changedFiles().map((f) => f.split('/').slice(-2).join('/'));
  return walk('tests').filter((f) => /\.test\.m?js$/.test(f) && !f.startsWith('tests/fixtures/') && !f.endsWith('/l5-dependents.test.js')).filter((f) => { const t = read(f); return keys.some((k) => t.includes(k)); }).sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }).stdout.trim();
  if (git('status', '--porcelain', '--', 'src', 'bin', 'template_project', 'native', 'prebuilds', 'package.json', 'scripts', 'tests')) throw new Error('commit sources and tests first: the record names a commit');
  const commit = git('rev-parse', 'HEAD'); const files = dependents(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l5-dep-')); const at = Date.now(); const out = {}; const failed = []; const exits = [];
  const run = (list, n) => {
    const report = path.join(dir, `${n}.json`); const p = spawnSync('npx', ['vitest', 'run', '--maxWorkers=2', '--reporter=json', `--outputFile=${report}`, ...list], { cwd: ROOT, encoding: 'utf8', timeout: 3_000_000, maxBuffer: 5e7 });
    return { exit: p.status, results: fs.existsSync(report) ? JSON.parse(fs.readFileSync(report, 'utf8')).testResults : [] };
  };
  const bad = (f) => f.assertionResults.filter((a) => a.status === 'failed').map((a) => ({ title: a.title.slice(0, 200), message: String(a.failureMessages?.[0] ?? '').split('\n')[0].split(ROOT).join('<repo>').split(os.tmpdir()).join('<tmp>').slice(0, 300) }));
  const script = (f) => { const p = spawnSync(process.execPath, [f], { cwd: ROOT, encoding: 'utf8', timeout: 600_000, maxBuffer: 5e7 }); return { exit: p.status, text: `${p.stdout}${p.stderr}`.trim().split('\n').at(-1).slice(0, 300) }; };
  const suites = files.filter((f) => !isScript(f));
  for (const f of files.filter(isScript)) { const r = script(f); exits.push(r.exit); out[f] = { passed: r.exit === 0 ? 1 : 0, failed: r.exit === 0 ? 0 : 1, skipped: 0 }; if (r.exit !== 0) failed.push({ file: f, first: [{ title: 'script', message: r.text }], load: null }); }
  for (let i = 0; i < suites.length; i += 60) {
    const r = run(suites.slice(i, i + 60), i); exits.push(r.exit); console.log(`batch ${i / 60 + 1}: exit ${r.exit}`);
    for (const f of r.results) {
      const name = path.relative(ROOT, f.name); const n = (s) => f.assertionResults.filter((a) => a.status === s).length; out[name] = { passed: n('passed'), failed: n('failed'), skipped: f.assertionResults.length - n('passed') - n('failed') };
      if (f.status !== 'passed') failed.push({ file: name, first: bad(f), load: f.assertionResults.length ? null : String(f.message ?? '').split('\n')[0].slice(0, 300) });
    }
  }
  // one rerun alone for each failed file; both results stay in the record
  for (const x of failed) { const r = isScript(x.file) ? { ...script(x.file), results: [] } : run([x.file], `again-${failed.indexOf(x)}`); x.alone = { exit: r.exit, failed: r.results.flatMap(bad) }; }
  const sum = (k) => Object.values(out).reduce((a, x) => a + x[k], 0);
  const rec = { kind: 'v5-b48-l5-dependents', recordedAt: new Date(at).toISOString(), wallMs: Date.now() - at, commit, platform: `${process.platform}-${process.arch}`, node: process.version, command: 'npx vitest run --maxWorkers=2, 60 files at a time; node <file> for the scripts under tests/handoff', changedFiles: changedFiles(), exits, totals: { files: files.length, reported: Object.keys(out).length, passed: sum('passed'), failed: sum('failed'), skipped: sum('skipped') }, failed, files: out, notRun: ['test files that name none of the changed product files', 'Windows and Linux'] };
  fs.writeFileSync(path.resolve(process.argv[2]), `${JSON.stringify(rec, null, 1)}\n`); console.log(JSON.stringify(rec.totals), failed.length, 'files failed first,', failed.filter((x) => x.alone.exit !== 0).length, 'alone');
}
