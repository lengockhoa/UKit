#!/usr/bin/env node
// CLI for the M7 staged release. Run from the repo root AFTER `yarn release:verify` PASS + review receipt
// (the publish guard still gates `npm publish` via prepublishOnly). Resumable: re-run the same command.
//   node scripts/release/staged-release.mjs [--ledger <path>] [--from <predecessor version>] [--upgrade-evidence <file>]
// The update path is reported as verified only when the evidence file (written by
// `node scripts/e2e/real-v3-upgrade.mjs --evidence <file>`) names the predecessor and this candidate version.
// Verification from a dist-tag: isolated `npm install -g <pkg>@<tag>` (temp prefix/cache/HOME) must install
// the expected version with prebuilds/manifest.json present, its `ukit` command must run and install a project, and that
// project must get the native binary the package declares for this machine. After promotion also verify-release --post-publish.
// The real-v3 -> candidate updater run (scripts/e2e/real-v3-upgrade.mjs) packs the local tree, so it is a
// pre-publish gate, run it before this script.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { runStagedRelease, describeRelease, formatReleaseReportVi, resolveUpdatePath, resolveNativeTargetClaims, npmRegistryEnv } from './staged-release-core.mjs';
import { candidateFingerprint } from './candidate-state.mjs';
import { installedPackageProblem } from './installed-package-check.mjs';

const root = process.cwd();
const { name, version, bin } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
// A repeated flag: the last occurrence wins (usual CLI override order).
const li = process.argv.lastIndexOf('--ledger');
const ledgerPath = li > 0 && process.argv[li + 1] ? process.argv[li + 1] : path.join(root, '.ukit', 'storage', 'release-guard', `staged-${version}.json`);
const win = process.platform === 'win32';
const baseEnv = npmRegistryEnv(process.env); // `yarn release:staged` must not publish through yarn's registry mirror
const npm = (args) => { const r = spawnSync('npm', args, { encoding: 'utf8', env: baseEnv, shell: win, timeout: 600000 }); return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }; };

function verify(tag) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'ukit-staged-verify-'));
  try {
    const prefix = path.join(tmp, 'prefix');
    const env = { ...baseEnv, HOME: tmp, USERPROFILE: tmp, CODEX_HOME: path.join(tmp, '.codex'), npm_config_prefix: prefix, npm_config_cache: path.join(tmp, 'cache'), npm_config_update_notifier: 'false' };
    const i = spawnSync('npm', ['install', '-g', `${name}@${tag}`], { encoding: 'utf8', env, shell: win, timeout: 600000 });
    if (i.status !== 0) return { ok: false, reason: `isolated install of ${name}@${tag} failed: ${(i.stderr || '').slice(-200)}` };
    const pkgDir = win ? path.join(prefix, 'node_modules', name) : path.join(prefix, 'lib', 'node_modules', name);
    const installed = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version;
    if (installed !== version) return { ok: false, reason: `${tag} installed ${installed}, expected ${version}` };
    if (!existsSync(path.join(pkgDir, 'prebuilds', 'manifest.json'))) return { ok: false, reason: 'prebuilds/manifest.json missing from installed package' };
    const problem = bin ? installedPackageProblem({ prefix, pkgDir, version, dir: tmp, env }) : null;
    if (problem) return { ok: false, reason: `${name}@${tag}: ${problem}` };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  if (tag === 'latest') {
    const p = spawnSync(process.execPath, ['scripts/release/verify-release.mjs', '--post-publish', '--source-parity'], { stdio: 'inherit', env: baseEnv, timeout: 600000 });
    if (p.status !== 0) return { ok: false, reason: 'verify-release --post-publish failed' };
  }
  return { ok: true };
}

// Local artifact integrity (npm pack --dry-run --json) lets a pre-existing version with different bytes be reported as a conflict.
// The same record names the exact artifact (file, hashes, size) persisted with the publish intent.
function localArtifact() {
  try {
    const p = JSON.parse(npm(['pack', '--dry-run', '--json']).stdout)[0];
    return p?.integrity ? { filename: p.filename, integrity: p.integrity, shasum: p.shasum, size: p.size, entryCount: p.entryCount } : null;
  } catch { return null; }
}
const artifact = localArtifact();
const headRun = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', timeout: 10000 });
const sourceCommit = headRun.status === 0 ? headRun.stdout.trim() : null;
// Identity of this release run in the ledger (local file): caller-supplied, else unique per run.
const controller = process.env.UKIT_RELEASE_CONTROLLER || `staged-release-${new Date().toISOString()}-pid${process.pid}`;
const r = runStagedRelease({ pkg: name, version, npm, ledgerPath, verify, integrity: artifact?.integrity ?? null, artifact, sourceCommit, controller, log: (m) => console.log(`[staged-release] ${m}`) });
const argOf = (flag) => { const i = process.argv.lastIndexOf(flag); return i > 0 ? process.argv[i + 1] ?? null : null; };
const evidencePath = argOf('--upgrade-evidence') ?? path.join(root, '.ukit', 'storage', 'release-guard', `upgrade-${version}.json`);
let upgradeEvidence = null;
try { upgradeEvidence = JSON.parse(readFileSync(evidencePath, 'utf8')); } catch { /* no evidence: any --from stays unverified */ }
let candidate = null;
try { candidate = candidateFingerprint(root); } catch { /* not a git checkout: no candidate line rather than an invented one */ }
const updatePath = resolveUpdatePath({ from: argOf('--from'), evidence: upgradeEvidence, version, fingerprint: candidate });
const limits = `${process.platform}-${process.arch}, node ${process.version}, cài sạch qua npm trong thư mục tạm`;
const readJsonOr = (f, d) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return d; } };
const evDir = path.join(root, 'docs', 'release', 'uve-evidence');
let evidenceDocs = [];
try { evidenceDocs = readdirSync(evDir).filter((f) => f.endsWith('.json')).map((f) => readJsonOr(path.join(evDir, f), null)); } catch { /* no evidence directory: every target stays unverified */ }
const nativeTargets = resolveNativeTargetClaims({ manifest: readJsonOr(path.join(root, 'prebuilds', 'manifest.json'), null), evidenceDocs });
console.log(formatReleaseReportVi(r.summary, { candidate, updatePath, limits, nativeTargets }));
if (!r.ok) { console.error(`[staged-release] STOPPED at ${r.stage}: ${r.reason} (ledger ${ledgerPath}; fix and re-run to resume)`); process.exit(1); }
console.log(`[staged-release] state=${describeRelease(r.ledger).state} channel=${describeRelease(r.ledger).channel} integrity=${describeRelease(r.ledger).integrity ?? 'unknown'}`);
console.log(`[staged-release] ${name}@${version} published to next, verified, promoted to latest, verified.`);
