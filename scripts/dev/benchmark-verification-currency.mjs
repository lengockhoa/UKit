// Maintainer-only local benchmark; disposable Git repositories, no network or cache.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { verdictCurrent } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Exercise the private helper verbatim without adding a production test-only export.
const source = fs.readFileSync(new URL('../../template_project/.claude/ukit/runtime/execution-ledger.mjs', import.meta.url), 'utf8');
const body = source.slice(source.indexOf('function verificationDirtyFingerprint('), source.indexOf('// A workspace delta'));
const fingerprint = new Function('execFileSync', 'crypto', 'path', 'fsSync', `${body}; return verificationDirtyFingerprint;`)(execFileSync, crypto, path, fs);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-currency-bench-'));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000 }).trim();
const measure = (fn) => {
  const samples = Array.from({ length: 15 }, () => { const start = performance.now(); fn(); return performance.now() - start; });
  const sorted = [...samples].sort((a, b) => a - b);
  return { firstMs: +samples[0].toFixed(2), medianMs: +sorted[7].toFixed(2), p95Ms: +sorted[14].toFixed(2), meanMs: +(samples.reduce((a, b) => a + b) / samples.length).toFixed(2) };
};
const results = [];
try {
  git('init'); git('config', 'user.name', 'Benchmark'); git('config', 'user.email', 'benchmark@example.invalid');
  fs.writeFileSync(path.join(root, 'source.js'), 'export const n = 1;\n');
  git('add', '.'); git('commit', '-m', 'baseline');
  const run = (scenario) => {
    const verdict = { headSha: git('rev-parse', 'HEAD'), dirtyFp: fingerprint(root) };
    results.push({ scenario, snapshotAvailable: Boolean(verdict.dirtyFp), fingerprint: measure(() => fingerprint(root)), verdictCurrent: measure(() => verdictCurrent(verdict, { cwd: root })) });
    return verdict;
  };
  const clean = run('clean');
  fs.writeFileSync(path.join(root, 'source.js'), 'export const n = 2;\n');
  if (verdictCurrent(clean, { cwd: root }).current) throw new Error('same-HEAD change accepted');
  run('dirty-tracked');
  fs.writeFileSync(path.join(root, 'new.js'), 'export const added = true;\n');
  run('untracked');
  fs.mkdirSync(path.join(root, 'large'));
  for (let i = 0; i < 3000; i++) fs.writeFileSync(path.join(root, 'large', `${i}.js`), `export const n = ${i};\n`);
  git('add', '.'); git('commit', '-m', 'large-repository');
  run('large-3002-tracked-files');
  for (let i = 0; i < 100; i++) fs.writeFileSync(path.join(root, 'large', `${i}.js`), `export const n = ${i + 1};\n`);
  run('large-dirty-100-files');
  fs.writeFileSync(path.join(root, 'oversize.bin'), Buffer.alloc(17 * 1024 * 1024));
  const failed = run('snapshot-failure-over-16MiB');
  if (verdictCurrent(failed, { cwd: root }).current) throw new Error('failed snapshot accepted');
  console.log(JSON.stringify({ samplesPerLane: 15, repeatedInvocations: true, cache: 'none', coldFilesystemClaim: false, sameHeadChangeRejected: true, snapshotFailureRejected: true, results }, null, 2));
} finally { fs.rmSync(root, { recursive: true, force: true }); }
