#!/usr/bin/env node
// The shipped engine on a real repository with its real tests: how many tests there are, how long finding them takes, and what
// `plan --changed` selects for given one-file edits. Runs no test. Give it clean checkouts to compare; the samples interleave.
//   node scripts/bench/uve-real-repo.mjs --out <file.json> --edit src/a.js,src/b.js <checkout> [<checkout> ...]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { timed } from './uve-scale-shipped.mjs';

const argv = process.argv.slice(2); const opt = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv.splice(i, 2)[1]; };
const out = path.resolve(opt('--out')); const edits = opt('--edit').split(','); const roots = argv.map((d) => fs.realpathSync(d));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-real-'));
const load = () => Math.round(os.loadavg()[0] * 10) / 10;
const git = (root, ...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout.trim();
const idx = (root, f) => path.join(root, 'template_project/.claude/ukit/index', f);
const cost = (r) => ({ exit: r.status, wallMs: r.wallMs, cpuS: r.cpuS, peakRssMb: r.peakRssMb, load: load() });
const rec = { schema: 1, kind: 'uve-real-repo', date: new Date().toISOString(), node: process.version, platform: `${process.platform}-${process.arch}`, cores: os.cpus().length, note: 'shared machine; `load` is the one-minute load average after each sample', checkouts: roots.map((root) => ({ commit: git(root, 'rev-parse', 'HEAD'), dirty: git(root, 'status', '--porcelain', '--untracked-files=no'), discovery: [], caseListing: [], edits: {} })) };
try {
  roots.forEach((root, i) => { rec.checkouts[i].index = cost(timed(root, home, [idx(root, 'refresh-index.mjs'), '--root', root])); });
  const engine = (root, ...a) => timed(root, home, [idx(root, 'test-batches.mjs'), ...a, '--framework', 'vitest', '--root', root, '--json']);
  for (let n = 0; n < 5; n += 1) roots.forEach((root, i) => { const r = engine(root, 'plan', '--changed'); rec.checkouts[i].discovery.push({ ...cost(r), files: r.json?.plan?.universe ?? null, stderr: r.json ? undefined : r.stderr.slice(-300) }); });
  // what the engine selects for one edited file
  for (const e of edits) roots.forEach((root, i) => {
    const p = path.join(root, e); if (!fs.existsSync(p)) return; const s = fs.readFileSync(p, 'utf8');
    try { fs.appendFileSync(p, '\n// edited\n'); const r = engine(root, 'plan', '--changed'); const c = r.json?.plan?.counts ?? null; rec.checkouts[i].edits[e] = { ...cost(r), counts: c, forcedAll: r.json?.plan?.forcedAll ?? null }; } finally { fs.writeFileSync(p, s); }
  });
  roots.forEach((root, i) => { // vitest's own listing: imports every test file, so it is the slow way and the exact case count
    const f = path.join(home, 'cases.json'); const r = timed(root, home, [path.join(root, 'node_modules/vitest/vitest.mjs'), 'list', `--json=${f}`]); let c = null; try { c = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* recorded as null */ }
    rec.checkouts[i].caseListing.push({ ...cost(r), cases: c?.length ?? null, files: c ? new Set(c.map((x) => x.file)).size : null });
  });
} finally { fs.rmSync(home, { recursive: true, force: true }); }
fs.writeFileSync(out, `${JSON.stringify(rec, null, 1)}\n`);
