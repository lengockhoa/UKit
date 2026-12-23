#!/usr/bin/env node
// What does analysing a project cost the first time, and after one localized source change? Analysis is what a user waits for before
// any test starts: building the index of imports, finding the test files and choosing what to run. The shipped commands are run on a
// clean copy (nothing recorded, nothing cached), then again after each change.
//   node scripts/bench/uve-analysis-cost.mjs --checkout <clean git checkout> --files a.js,b.js [--home <empty dir>] [--out <json>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { timed } from './uve-scale-shipped.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const IDX = path.join(ROOT, 'template_project/.claude/ukit/index');

/** One step: refresh the index (whole, or for the changed file) and plan; the two wall times and what the plan says. */
export function analyse(dir, home, changed = null) {
  const load1 = Number(os.loadavg()[0].toFixed(1));
  const index = timed(dir, home, [path.join(IDX, 'refresh-index.mjs'), '--root', dir, ...(changed ? ['--changed', changed] : [])]);
  const plan = timed(dir, home, [path.join(IDX, 'test-batches.mjs'), 'plan', '--changed', '--framework', 'vitest', '--root', dir, '--json']);
  return { changed, load1, indexMs: index.wallMs, indexCpuS: index.cpuS, indexExit: index.status, planMs: plan.wallMs, planCpuS: plan.cpuS, planExit: plan.status, totalMs: index.wallMs + plan.wallMs, verdict: plan.json?.verdict ?? null };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : null; };
  const dir = fs.realpathSync(arg('checkout')); const files = arg('files').split(',');
  const home = arg('home') ?? fs.mkdtempSync(path.join(os.tmpdir(), 'uve-analysis-home-'));
  const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', timeout: 60_000 }).trim();
  if (git('status', '--porcelain')) throw new Error('the checkout has changes; the first analysis must start from a clean copy');
  const first = analyse(dir, home); const again = analyse(dir, home); const changes = [];
  for (const f of files) {
    const p = path.join(dir, f); const s = fs.readFileSync(p, 'utf8');
    fs.appendFileSync(p, '\nexport const analysedAgain = true;\n');
    try { changes.push(analyse(dir, home, f)); } finally { fs.writeFileSync(p, s); }
    analyse(dir, home, f);
  }
  const out = { schema: 1, kind: 'uve-analysis-cost', date: new Date().toISOString(), commit: git('rev-parse', 'HEAD'), testFiles: git('ls-files', 'tests').split('\n').filter((f) => /\.test\.m?js$/.test(f)).length, files: git('ls-files').split('\n').length, machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, node: process.version }, first, again, changes };
  const text = `${JSON.stringify(out, null, 1)}\n`; if (arg('out')) fs.writeFileSync(arg('out'), text); process.stdout.write(text);
}
