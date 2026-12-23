#!/usr/bin/env node
// The shipped engine on a real repository with its real tests: how many tests there are, how long finding them takes, and what
// `plan --changed` selects for given one-file edits. Runs no test. Give it clean checkouts with .claude/ filled from template_project/.claude; the samples interleave.
//   node scripts/bench/uve-real-repo.mjs --out <file.json> --edit src/a.js,src/b.js <checkout> [<checkout> ...]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { timed } from './uve-scale-shipped.mjs';

// `--count <file.json>` (internal, run inside the checkout): the framework's own collection. It imports every test file, so it is the
// slow way and the exact case count; a file that cannot be imported is named instead of hiding the count of the others.
if (process.argv[2] === '--count') {
  const { createVitest } = await import(path.resolve('node_modules/vitest/dist/node.js'));
  const v = await createVitest('test', { watch: false, run: true }); const { tests, errors } = await v.collect([]);
  const count = (t) => (t.type === 'suite' ? t.tasks.reduce((n, x) => n + count(x), 0) : 1);
  fs.writeFileSync(process.argv[3], JSON.stringify({ files: tests.length, cases: tests.reduce((n, f) => n + count(f), 0), errors: errors.length, unreadable: tests.filter((f) => f.result?.state === 'fail').map((f) => ({ file: path.relative(process.cwd(), f.filepath), why: String(f.result.errors?.[0]?.message ?? '').split('\n')[0].replaceAll(process.cwd(), '<checkout>').slice(0, 200) })) }));
  await v.close(); process.exit(0);
}
const argv = process.argv.slice(2); const opt = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv.splice(i, 2)[1]; };
const out = path.resolve(opt('--out')); const edits = opt('--edit').split(','); const roots = argv.map((d) => fs.realpathSync(d));
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-real-'));
const load = () => Math.round(os.loadavg()[0] * 10) / 10;
const git = (root, ...a) => spawnSync('git', a, { timeout: 60_000, cwd: root, encoding: 'utf8' }).stdout.trim();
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
  roots.forEach((root, i) => {
    const f = path.join(home, `cases${i}.json`); const r = timed(root, home, [fileURLToPath(import.meta.url), '--count', f]); let c = null; try { c = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { /* recorded as null */ }
    rec.checkouts[i].caseListing.push({ ...cost(r), cases: c?.cases ?? null, files: c?.files ?? null, errors: c?.errors ?? null, unreadable: c?.unreadable ?? null, stderr: c ? undefined : r.stderr.slice(-300) });
  });
} finally { fs.rmSync(home, { recursive: true, force: true }); }
fs.writeFileSync(out, `${JSON.stringify(rec, null, 1)}\n`);
