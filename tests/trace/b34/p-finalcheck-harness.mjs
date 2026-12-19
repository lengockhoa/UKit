// @test-size large — honest resource profile: one real `npm pack` of the exact current candidate
// (cached per worker, torn down in afterAll) + real publish-guard subprocess drives per workstream.
// Shared harness for the b34 lane-P family 447 driving tests (p-finalcheck-447-a/b.test.js): the
// existing final check, review and acceptance entry points driven on the EXACT integrated candidate.
//
// Entry points driven (the master sentence's three clauses):
//   final check  — scripts/release/release-steps.mjs releaseSteps (the official verify-release phase
//                  list), imported BOTH from the repo and from the REAL packaged tarball entry point;
//   review       — scripts/release/publish-guard.mjs review-receipt gates (schema
//                  'ukit-release-review-receipt/1'; exactly-APPROVED final verdict), via the real
//                  subprocess with a result.json fixture bound to the current candidate fingerprint;
//   acceptance   — the publish-guard argv gate (missing evidence args / unknown argument / missing
//                  --check-remote value → exit-2 usage refusals) and the packaged installed-copy
//                  drive (packaged publish-guard.mjs fails closed: the release gate is maintainer-only).
// Candidate binding: repo candidateFingerprint at drive time + sha256 over the sorted packaged
// tarball contents (the b33 candidate-fingerprint pattern) + packaged package.json version identity.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll } from 'vitest';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { releaseSteps as repoSteps } from '../../../scripts/release/release-steps.mjs';
import { ROOT } from './p-helpers.mjs';

export { ROOT, repoSteps };

export const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
export const GUARD = path.join(ROOT, 'scripts/release/publish-guard.mjs');

// The publish-guard subprocess (real entry point invocation). Returns {status, stderr, stdout}.
// guardPath is overridable: the packaged-entry drive spawns the PACKAGED wrapper (whose sibling
// core is absent, so the installed copy fails closed) — spawning the repo wrapper would resolve
// the repo core regardless of cwd.
export const runGuard = (args, cwd = ROOT, timeout = 60_000, guardPath = GUARD) =>
  spawnSync('node', [guardPath, ...args], { cwd, encoding: 'utf8', timeout });

// A result.json fixture the guard accepts structurally: result 'passed', exit 0, phases bound to the
// official step list (exact labels, order, count) at the given candidate fingerprint.
export const resultFixture = (fp, version) => ({
  result: 'passed',
  exitCode: 0,
  candidate: fp,
  version,
  startedAt: new Date(Date.now() - 60_000).toISOString(),
  finishedAt: new Date().toISOString(),
  phases: repoSteps.map((s) => ({
    label: s.label,
    nativeExitCode: 0,
    terminationReason: 'native-exit',
    signal: null,
    candidateBefore: fp,
    candidateAfter: fp,
  })),
});

// ---------------------------------------------------------------------------
// The packaged-artifact harness: one real npm pack of the current candidate per worker process.
// ---------------------------------------------------------------------------
let packCtx = null;
let packPromise = null;

const walkFiles = (dir, pre = '') =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walkFiles(path.join(dir, e.name), `${pre}${e.name}/`) : [`${pre}${e.name}`]);

const buildPack = async () => {
  const packDir = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b34-p447-pack-')));
  const out = execFileSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 240_000, stdio: ['ignore', 'pipe', 'ignore'] });
  const tgz = path.join(packDir, out.trim().split('\n').pop().trim());
  const tarballSha = sha256File(tgz);
  const extractDir = path.join(packDir, 'extract');
  fs.mkdirSync(extractDir);
  execFileSync('tar', ['-xzf', tgz, '-C', extractDir], { timeout: 120_000 });
  const packagedRoot = path.join(extractDir, 'package');
  // candidate fingerprint of the EXACT packaged bytes: sha256 over the sorted relative packaged
  // file paths + per-file contents (the b33 candidate-fingerprint hashing pattern, tarball edition).
  const hash = createHash('sha256');
  const packagedFiles = walkFiles(packagedRoot).sort();
  for (const rel of packagedFiles) {
    hash.update(JSON.stringify(rel));
    hash.update('\0');
    hash.update(fs.readFileSync(path.join(packagedRoot, rel)));
    hash.update('\0');
  }
  const packagedFingerprint = hash.digest('hex');
  // the packaged final-check entry point: the packaged step list, imported from the unpacked
  // tarball bytes (a real packaged-entry invocation, never a source-only read).
  const packagedStepsUrl = pathToFileURL(path.join(packagedRoot, 'scripts', 'release', 'release-steps.mjs')).href;
  const packagedSteps = (await import(packagedStepsUrl)).releaseSteps;
  return { packDir, tgz, tarballSha, packagedRoot, packagedFiles, packagedFingerprint, packagedSteps };
};

export const ensurePackagedCandidate = () => {
  packPromise ??= buildPack().then((ctx) => { packCtx = ctx; return ctx; });
  return packPromise;
};

afterAll(() => {
  if (packCtx?.packDir) fs.rmSync(packCtx.packDir, { recursive: true, force: true });
  packCtx = null;
  packPromise = null;
});

// The repo candidate fingerprint is recomputed per call (cheap, ~300 ms) so a fixture is never
// bound to a stale value.
export const currentCandidateFingerprint = () => candidateFingerprint(ROOT);

export const repoVersion = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
