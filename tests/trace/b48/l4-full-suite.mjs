// b48 lane 4: the whole suite of one checkout, run directly and through UKit's batch runner, recorded per case.
//   node l4-full-suite.mjs <checkout> <out.json> [<comma list of arms, default direct,batches>]
// A run is appended to the record, so a run on changed inputs stands next to the older one instead of replacing it.
//   direct   vitest in one process with two workers, the whole suite at once
//   batches  the checkout's own shipped test-batches.mjs, default settings
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const INPUTS = ['src', 'bin', 'template_project', 'native', 'prebuilds', 'manifests', 'tests', 'package.json', 'yarn.lock', 'vitest.config.js'];
const git = (cwd, ...args) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; };
const hash = (x) => crypto.createHash('sha256').update(x).digest('hex').slice(0, 16);
/** What the result depends on: one id per input of a commit, plus one for all of them. */
export function inputsOf(cwd, commit = 'HEAD') {
  const ids = Object.fromEntries(INPUTS.map((p) => [p, git(cwd, 'rev-parse', '-q', '--verify', `${commit}:${p}`)]).filter(([, id]) => id));
  return { ids, id: hash(JSON.stringify(ids)) };
}
/** Which recorded run speaks for these inputs, and why an older one no longer does. */
export function reevaluate(record, now) {
  const last = record.runs.at(-1); const current = record.runs.filter((r) => r.inputs.id === now.id).at(-1) ?? null;
  return { current, changed: current || !last ? [] : [...new Set([...Object.keys(last.inputs.ids), ...Object.keys(now.ids)])].filter((k) => last.inputs.ids[k] !== now.ids[k]) };
}
/** The verdict is taken from the recorded cases, times and memory only. */
export function judge(run) {
  const { direct: d, batches: b } = Object.fromEntries(run.samples.map((s) => [s.arm, s]));
  const green = (s) => s.exitCode === 0 && s.failed.length === 0;
  return {
    equivalent: d.files === b.files && d.cases === b.cases && d.outcomes === b.outcomes && green(d) && green(b),
    onceEach: b.executed === b.cases,
    lowerOverhead: b.wallMs < d.wallMs,
    soundResources: b.treePeakMb <= d.treePeakMb * 1.1,
    proven() { return this.equivalent && this.onceEach && (this.lowerOverhead || this.soundResources); },
  };
}

const treeMb = (pid) => {
  const rows = String(spawnSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' }).stdout).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const want = new Set([pid]); let grew = true; while (grew) { grew = false; for (const [p, pp] of rows) if (want.has(pp) && !want.has(p)) { want.add(p); grew = true; } }
  return rows.filter(([p]) => want.has(p)).reduce((n, r) => n + r[2], 0) / 1024;
};
const ARMS = {
  direct: (out) => ['node_modules/vitest/vitest.mjs', 'run', '--maxWorkers=2', '--minWorkers=1', '--reporter=json', `--outputFile=${path.join(out, 'batch-1', 'report.json')}`],
  batches: (out) => ['template_project/.claude/ukit/index/test-batches.mjs', 'run', '--json', '--framework', 'vitest', '--out', out],
};

async function sample(dir, arm) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-full-suite-')); const args = ARMS[arm](out); const at = new Date().toISOString(); const load = Math.round(os.loadavg()[0] * 10) / 10; const t = performance.now();
  const child = spawn(process.execPath, args, { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir }, stdio: ['ignore', 'pipe', 'ignore'] });
  let text = ''; child.stdout.on('data', (d) => { text += d; }); let peak = 0; const poll = setInterval(() => { peak = Math.max(peak, treeMb(child.pid)); }, 1000);
  const exitCode = await new Promise((r) => child.on('close', r)); clearInterval(poll); const wallMs = Math.round(performance.now() - t);
  const rows = []; const files = new Set(); let executed = 0; const real = fs.realpathSync(dir);
  for (const b of fs.readdirSync(out).filter((n) => /^batch-\d+$/.test(n)).sort()) {
    const file = path.join(out, b, 'report.json'); if (!fs.existsSync(file)) continue; const rep = JSON.parse(fs.readFileSync(file, 'utf8')); executed += rep.numTotalTests;
    for (const f of rep.testResults) { const name = path.relative(real, f.name); files.add(name); for (const c of f.assertionResults) rows.push(`${name} > ${c.fullName} = ${c.status}`); }
  }
  rows.sort(); let verdict = null; try { verdict = JSON.parse(text).verdict; } catch { /* the direct arm prints no verdict */ }
  return { arm, at, load, command: ['node', ...args].join(' ').replaceAll(out, '<out>'), exitCode, verdict, wallMs, treePeakMb: Math.round(peak), files: files.size, cases: rows.length, executed, outcomes: hash(rows.join('\n')), skipped: rows.filter((r) => /= (skipped|pending|todo|disabled)$/.test(r)).length, failed: rows.filter((r) => / = failed$/.test(r)).slice(0, 50) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [dir, outFile, arms = 'direct,batches'] = process.argv.slice(2); const root = path.resolve(dir);
  const record = fs.existsSync(outFile) ? JSON.parse(fs.readFileSync(outFile, 'utf8')) : { batch: 48, lane: 4, topic: 'full-suite', runs: [] };
  if (git(root, 'status', '--porcelain', '--', ...INPUTS.filter((p) => fs.existsSync(path.join(root, p))))) { console.error('the inputs of the checkout are not committed'); process.exit(2); }
  const run = { commit: git(root, 'rev-parse', 'HEAD'), inputs: inputsOf(root), node: process.version, host: `${process.platform}-${process.arch}`, cpus: os.cpus().length, memoryMb: Math.round(os.totalmem() / 1048576), samples: [] };
  for (const arm of arms.split(',')) run.samples.push(await sample(root, arm));
  record.runs.push(run); fs.writeFileSync(outFile, `${JSON.stringify(record, null, 1)}\n`); const v = judge(run); console.log(JSON.stringify({ ...v, proven: v.proven() }));
}
