// Records one real run of the V5-01 admission tests: which cases were selected, what each one gave, and what was not run.
// `node tests/trace/b48/l5-admission-runs.mjs <out.json>`; the committed record is read by l5-admission-runs.test.js.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCOPE = {
  'installed admission': ['l5-admission-intake.test.js'],
  'owner steering': ['l5-admission-steering.test.js', 'l5-admission-prior.test.js'],
  'resume and durable recovery': ['l5-recovery.test.js', 'l5-recovery-stop.test.js', 'l5-long-master-restore.test.js'],
  'sol and verification packets': ['l5-admission-review.test.js', 'l5-sol-next-session.test.js', 'l5-sol-takeover-context.test.js'],
  'end-to-end closure': ['l5-claim-proof.test.js', 'l5-admission-authority.test.js'],
};
export const DIR = 'tests/trace/b48';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = (...a) => spawnSync('git', a, { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }).stdout.trim();
  const dirty = git('status', '--porcelain', '--', 'src', 'bin', 'template_project', 'native', 'prebuilds', 'package.json', 'scripts');
  if (dirty) throw new Error('commit the package sources first: the record names a commit');
  const files = [...new Set(Object.values(SCOPE).flat())].map((f) => `${DIR}/${f}`); const report = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'l5-runs-')), 'report.json');
  const args = ['vitest', 'run', '--maxWorkers=2', '--reporter=json', `--outputFile=${report}`, ...files];
  const run = spawnSync('npx', args, { cwd: ROOT, encoding: 'utf8', timeout: 3_000_000, maxBuffer: 5e7 }); const r = JSON.parse(fs.readFileSync(report, 'utf8'));
  const cases = r.testResults.flatMap((f) => f.assertionResults.map((a) => ({ file: path.basename(f.name), title: a.title, status: a.status, ms: Math.round(a.duration ?? 0) })));
  const rec = {
    kind: 'v5-b48-l5-admission-runs', recordedAt: new Date(r.startTime).toISOString(), commit: git('rev-parse', 'HEAD'), platform: `${process.platform}-${process.arch}`, node: process.version,
    command: `npx ${args.map((a) => a.replace(report, '<report>')).join(' ')}`, exit: run.status, totals: { files: r.testResults.length, cases: r.numTotalTests, passed: r.numPassedTests, failed: r.numFailedTests, skipped: r.numPendingTests + r.numTodoTests },
    scope: SCOPE, sha256: Object.fromEntries(files.map((f) => [path.basename(f), crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, f))).digest('hex')])), cases,
    notRun: ['the full test suite', 'Windows and Linux', 'a live host or a live reviewer: these cases drive the packed package with scripted hook payloads and a stand-in reviewer', 'the published 5.2.84 package'],
  };
  fs.writeFileSync(path.resolve(process.argv[2]), `${JSON.stringify(rec, null, 1)}\n`); console.log(JSON.stringify(rec.totals), 'exit', run.status);
}
