// The whole test corpus of one clean checkout, verified twice in a row by its own shipped engine with nothing changed in between.
//   node l7-corpus-warm.mjs <checkout with node_modules and .claude filled> <out.json> [earlier.json]
// Only a passed run is stored for reuse. A first run that failed therefore makes the second one a first run again; with that record as
// [earlier.json] the missing second run is added, and the failed one stays in the record under `failedRuns`.
// The first run finds no stored pass for these inputs and executes everything; the second one may reuse what is still valid.
// The reuse gate of the checkout must be open for this machine (`test-batches.mjs uve gate`); without it the second run executes everything too.
// Every file of the corpus is accounted for in both runs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const [dir, outFile, earlier] = process.argv.slice(2); const root = fs.realpathSync(dir); const work = fs.mkdtempSync(path.join(os.tmpdir(), 'l7-corpus-'));
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', timeout: 60_000 }).stdout.trim();
const ENGINE = '.claude/ukit/index/test-batches.mjs'; // the installed engine: only it carries the native program
const INPUTS = ['src', 'bin', 'template_project', 'native', 'prebuilds', 'manifests', 'tests', 'package.json', 'yarn.lock', 'vitest.config.js'];
if (git('status', '--porcelain', '--', ...INPUTS)) { console.error('the inputs of the checkout are not committed'); process.exit(2); }
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version; const release = { version, commit: git('rev-parse', '--verify', '-q', `v${version}^{commit}`) };
if (!release.commit) { console.error(`no tag v${version} here`); process.exit(2); }
const WORKERS = 4; // the same in both runs; the default of a project is one
const load = () => Math.round(os.loadavg()[0] * 10) / 10;
async function once(name) {
  const at = new Date().toISOString(); const before = load(); const t = performance.now();
  const args = [ENGINE, 'run', '--changed', '--framework', 'vitest', '--workers', String(WORKERS), '--json', '--out', path.join(work, name)];
  const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, stdio: ['ignore', 'pipe', 'inherit'] });
  let text = ''; child.stdout.on('data', (d) => { text += d; }); const exitCode = await new Promise((r) => child.on('close', r)); const wallMs = Math.round(performance.now() - t);
  const r = JSON.parse(text.slice(text.indexOf('{'))); fs.writeFileSync(`${outFile}.${name}.json`, text); const p = r.plan ?? {};
  return { name, at, load: [before, load()], command: `test-batches.mjs run --changed --framework vitest --workers ${WORKERS} --json`, exitCode, verdict: r.verdict, wallMs, universe: p.universe, counts: p.counts, passed: r.counts?.passed, failed: r.counts?.failed, skippedCases: r.counts?.skipped, forcedAll: p.forcedAll ?? null, selection: r.selection, timing: r.timing, batches: (r.batchDetail ?? []).length, peakMb: Math.max(0, ...(r.batchDetail ?? []).map((b) => b.peakMb ?? 0)), peakSource: (r.batchDetail ?? [])[0]?.peakSource ?? null, dirtyAfter: git('status', '--porcelain', '--', ...INPUTS).split('\n').filter(Boolean) };
}
const gate = JSON.parse(spawnSync(process.execPath, [ENGINE, 'uve', 'gate', '--json'], { cwd: root, encoding: 'utf8', timeout: 120_000 }).stdout);
const rec = { kind: 'ukit-v5-corpus-warm', commit: git('rev-parse', 'HEAD'), release, changedSinceRelease: git('diff', '--name-only', release.commit, 'HEAD').split('\n').filter(Boolean), node: process.version, host: `${process.platform}-${process.arch}`, cpus: os.cpus().length, memoryMb: Math.round(os.totalmem() / 1048576), workers: WORKERS, gate, runs: [] };
if (earlier) {
  const old = JSON.parse(fs.readFileSync(earlier, 'utf8')); const [bad, full] = old.runs;
  if (old.commit !== rec.commit || bad.verdict === 'PASS' || full?.verdict !== 'PASS' || full.counts.cached) { console.error('the earlier record has no failed run followed by a passed full one on this commit'); process.exit(2); }
  const raw = fs.readFileSync(`${earlier}.cold.json`, 'utf8'); rec.failedRuns = [{ ...bad, failedIds: JSON.parse(raw.slice(raw.indexOf('{'))).failedIds }]; rec.runs = [{ ...full, name: 'cold' }];
}
for (const n of earlier ? ['warm'] : ['cold', 'warm']) { rec.runs.push(await once(n)); fs.writeFileSync(outFile, `${JSON.stringify(rec, null, 1)}\n`); }
fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }); console.log(JSON.stringify(rec.runs.map((r) => [r.name, r.verdict, r.wallMs, r.counts])));
