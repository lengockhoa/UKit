#!/usr/bin/env node
// Which shipped files carry each V5 workstream, whether the published package holds exactly the bytes of the verified commit for
// them, and which of the workstream's own test files ran in that release verification. Repository tool; reads only.
//   node scripts/release/workstream-delivery.mjs --version 5.2.84 --package <extracted registry package> --evidence <dir with result.json, receipt-<v>.json> --out <file>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TRACE = 'docs/release/v5-trace';
export const WORKSTREAMS = Array.from({ length: 20 }, (_, i) => `V5-${String(i + 1).padStart(2, '0')}`);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const SHIPPED = /(?:src|bin|template_project|manifests)\/[\w./@-]+\.\w+/g; const RUNTIME = /\.(?:claude|omp)\/[\w./@-]+\.\w+/g;

/** Test files a trace row set cites, and the shipped files at least two of them name. */
export function filesOf(trace, readTest, shipped) {
  const tests = [...new Set(trace.requirements.flatMap((q) => q.evidence.map((e) => String(trace.refs[e] ?? e))).filter((r) => r.startsWith('test:')).map((r) => r.slice(5).split('#')[0]))].sort();
  const seen = new Map();
  for (const t of tests) {
    const text = readTest(t); if (text === null) continue;
    for (const f of new Set([...(text.match(SHIPPED) ?? []), ...(text.match(RUNTIME) ?? []).map((x) => `template_project/${x}`)])) if (shipped.has(f)) seen.set(f, (seen.get(f) ?? 0) + 1);
  }
  return { tests, files: [...seen].filter(([, n]) => n > 1).map(([f]) => f).sort() };
}

/** Test files the verification run reported on, from its own progress records and logs. */
export function executedTests(runDir) {
  const out = new Set();
  for (const n of fs.readdirSync(runDir)) {
    if (/^phase-\d+-progress\.json\./.test(n)) { try { const f = JSON.parse(fs.readFileSync(path.join(runDir, n), 'utf8')).file; if (f) out.add(f.split(path.sep).join('/').replace(/^.*?\/(?=tests\/)/, '')); } catch { /* an unfinished record proves nothing */ } }
    if (/^phase-\d+\.log$/.test(n)) for (const m of fs.readFileSync(path.join(runDir, n), 'utf8').matchAll(/[✓✔]\S*\s+(?:\x1b\[[0-9;]*m)*(tests\/\S+?\.test\.m?js)/g)) out.add(m[1]);
  }
  return out;
}

export function deliveryOf({ traces, readTest, tagFiles, tagBytes, packageBytes, executed }) {
  const rows = {};
  for (const w of WORKSTREAMS) {
    const { tests, files } = filesOf(traces[w], readTest, tagFiles);
    const compared = files.map((f) => { const p = packageBytes(f); return { file: f, sha256: sha(tagBytes(f)), published: p === null ? 'missing' : sha(p) }; });
    rows[w] = { files: Object.fromEntries(compared.map((c) => [c.file, c.sha256])), different: compared.filter((c) => c.published !== c.sha256).map((c) => ({ file: c.file, published: c.published })), tests: { cited: tests.length, executed: tests.filter((t) => executed.has(t)), notExecuted: tests.filter((t) => !executed.has(t)) } };
  }
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const arg = Object.fromEntries(process.argv.slice(2).map((a, i, all) => (a.startsWith('--') ? [a.slice(2), all[i + 1]] : null)).filter(Boolean));
  for (const k of ['version', 'package', 'evidence', 'out']) if (!arg[k]) { console.error(`missing --${k}`); process.exit(2); }
  const tag = `v${arg.version}`; const git = (...a) => execFileSync('git', a, { timeout: 180_000, cwd: ROOT, maxBuffer: 1 << 28 });
  const notPacked = new Set(JSON.parse(git('show', `${tag}:package.json`)).files.filter((f) => f.startsWith('!')).map((f) => f.slice(1))); // development sources the package leaves out on purpose
  const tagFiles = new Set(git('ls-tree', '-r', '--name-only', tag).toString().split('\n').filter((f) => !notPacked.has(f))); const cache = new Map();
  const tagBytes = (f) => { if (!cache.has(f)) cache.set(f, git('show', `${tag}:${f}`)); return cache.get(f); };
  const result = JSON.parse(fs.readFileSync(path.join(arg.evidence, 'result.json'), 'utf8')); const receipt = JSON.parse(fs.readFileSync(path.join(arg.evidence, `receipt-${arg.version}.json`), 'utf8'));
  const workstreams = deliveryOf({
    traces: Object.fromEntries(WORKSTREAMS.map((w) => [w, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE, `${w}.json`), 'utf8'))])),
    readTest: (t) => (tagFiles.has(t) ? tagBytes(t).toString() : null), tagFiles, tagBytes,
    packageBytes: (f) => { try { return fs.readFileSync(path.join(arg.package, f)); } catch { return null; } },
    executed: executedTests(path.dirname(result.phases[0].logFile)),
  });
  const commit = git('rev-parse', `${tag}^{commit}`).toString().trim();
  const out = { kind: 'ukit-v5-workstream-delivery', version: arg.version, recordedAt: new Date().toISOString(), commit, packageVersion: JSON.parse(fs.readFileSync(path.join(arg.package, 'package.json'), 'utf8')).version, verified: { commit: result.invocation.gitHead, candidate: result.candidate, result: result.result, phases: result.phases.length }, review: { verdict: receipt.verdict, candidate: receipt.candidate }, workstreams };
  fs.writeFileSync(arg.out, `${JSON.stringify(out, null, 1)}\n`);
  for (const [w, r] of Object.entries(workstreams)) console.log(`${w}: ${Object.keys(r.files).length} files, ${r.different.length} different, ${r.tests.executed.length}/${r.tests.cited} test files ran`);
}
