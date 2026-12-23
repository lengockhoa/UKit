// b48 lane 5: one test selection run through installed UKit batch runners, interleaved.
//   node l5-suite-ab.mjs <rounds> <files.txt> <out.json> <name>=<project>[@workers] ...
// Every arm is an installed project holding the same sources. Before each sample the runner's learned history is put back to what it
// was when the arm started, so every sample plans from the same knowledge. Arm order rotates per round. The last round repeats the
// selection with L5_CONTROL=fail, which makes one control case fail for real.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** Medians per arm, rounds won against `against`, and whether every sample gave the same per-case outcome. */
export function summarize(samples, against) {
  const main = samples.filter((s) => !s.control); const arms = [...new Set(main.map((s) => s.arm))];
  const by = (arm) => main.filter((s) => s.arm === arm).sort((a, b) => a.round - b.round);
  const ref = by(against);
  return {
    rounds: ref.length,
    arms: Object.fromEntries(arms.map((a) => [a, { wallMs: median(by(a).map((s) => s.wallMs)), treePeakMb: median(by(a).map((s) => s.treePeakMb)), executed: [...new Set(by(a).map((s) => s.executed))], fasterRounds: by(a).filter((s, i) => s.wallMs < ref[i].wallMs).length }])),
    sameOutcomes: new Set(main.map((s) => s.outcomes)).size === 1 && main.every((s) => s.verdict === 'PASS'),
    control: samples.filter((s) => s.control).map((s) => [s.arm, s.verdict, s.exitCode, s.failedIds]),
  };
}

const treeMb = (pid) => {
  const rows = String(spawnSync('ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' }).stdout).trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const want = new Set([pid]); let grew = true; while (grew) { grew = false; for (const [p, pp] of rows) if (want.has(pp) && !want.has(p)) { want.add(p); grew = true; } }
  return rows.filter(([p]) => want.has(p)).reduce((n, r) => n + r[2], 0) / 1024;
};

async function sample({ name, dir, workers, seed }, files, round, control) {
  const store = path.join(dir, '.ukit/storage/test-batches/history.json');
  fs.rmSync(store, { force: true }); if (seed) fs.writeFileSync(store, seed);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'l5-suite-ab-'));
  const args = [path.join(dir, '.claude/ukit/index/test-batches.mjs'), 'run', '--json', '--framework', 'vitest', '--out', out, ...(workers ? ['--workers', String(workers)] : []), '--', ...files];
  const load = os.loadavg()[0]; const startedAt = new Date().toISOString(); const t = performance.now();
  const child = spawn(process.execPath, args, { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ...(control ? { L5_CONTROL: 'fail' } : {}) }, stdio: ['ignore', 'pipe', 'ignore'] });
  let text = ''; child.stdout.on('data', (d) => { text += d; });
  let peak = 0; const poll = setInterval(() => { peak = Math.max(peak, treeMb(child.pid)); }, 1000);
  const exitCode = await new Promise((r) => child.on('close', r)); clearInterval(poll);
  const wallMs = Math.round(performance.now() - t); const s = JSON.parse(text);
  const rows = []; let executed = 0;
  for (const b of fs.readdirSync(out).filter((n) => /^batch-\d+$/.test(n)).sort()) {
    const rep = JSON.parse(fs.readFileSync(path.join(out, b, 'report.json'), 'utf8')); executed += rep.numTotalTests;
    for (const f of rep.testResults) for (const c of f.assertionResults) rows.push(`${path.relative(fs.realpathSync(dir), f.name)} > ${c.fullName} = ${c.status}`);
  }
  const unique = [...new Set(rows)].sort();
  return { arm: name, round, control, startedAt, load: Math.round(load * 10) / 10, wallMs, treePeakMb: Math.round(peak), exitCode, verdict: s.verdict, counts: s.counts, failedIds: s.failedIds, batches: s.batches?.completed, workers: s.workers, executed, distinct: unique.length, outcomes: crypto.createHash('sha256').update(unique.join('\n')).digest('hex').slice(0, 16) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [rounds, list, outFile, ...specs] = process.argv.slice(2);
  const files = fs.readFileSync(list, 'utf8').split('\n').filter(Boolean);
  const arms = specs.map((x) => { const [name, rest] = x.split('='); const [dir, workers] = rest.split('@'); const h = path.join(dir, '.ukit/storage/test-batches/history.json'); return { name, dir, workers: workers ? Number(workers) : null, seed: fs.existsSync(h) ? fs.readFileSync(h) : null }; });
  const samples = [];
  for (let r = 0; r <= Number(rounds); r += 1) {
    const control = r === Number(rounds);
    for (let i = 0; i < arms.length; i += 1) { samples.push(await sample(arms[(i + r) % arms.length], files, r, control)); fs.writeFileSync(outFile, JSON.stringify({ files, node: process.version, host: `${process.platform}-${process.arch}`, cpus: os.cpus().length, samples })); }
  }
}
