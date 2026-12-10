#!/usr/bin/env node
// CLI for the M7 staged release. Run from the repo root AFTER `yarn release:verify` PASS + review receipt
// (the publish guard still gates `npm publish` via prepublishOnly). Resumable: re-run the same command.
//   node scripts/release/staged-release.mjs [--ledger <path>] [--from <predecessor version>]
// Verification from a dist-tag: isolated `npm install -g <pkg>@<tag>` (temp prefix/cache/HOME) must install
// the expected version with prebuilds/manifest.json present. After promotion also verify-release --post-publish.
// The real-v3 -> candidate updater run (scripts/e2e/real-v3-upgrade.mjs) packs the local tree, so it is a
// pre-publish gate, run it before this script.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { runStagedRelease, describeRelease, formatReleaseReportVi } from './staged-release-core.mjs';

const root = process.cwd();
const { name, version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const li = process.argv.indexOf('--ledger');
const ledgerPath = li > 0 ? process.argv[li + 1] : path.join(root, '.ukit', 'storage', 'release-guard', `staged-${version}.json`);
const win = process.platform === 'win32';
const npm = (args) => { const r = spawnSync('npm', args, { encoding: 'utf8', shell: win, timeout: 600000 }); return { status: r.status, stdout: r.stdout || '' }; };

function verify(tag) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'ukit-staged-verify-'));
  try {
    const prefix = path.join(tmp, 'prefix');
    const env = { ...process.env, HOME: tmp, USERPROFILE: tmp, npm_config_prefix: prefix, npm_config_cache: path.join(tmp, 'cache'), npm_config_update_notifier: 'false' };
    const i = spawnSync('npm', ['install', '-g', `${name}@${tag}`], { encoding: 'utf8', env, shell: win, timeout: 600000 });
    if (i.status !== 0) return { ok: false, reason: `isolated install of ${name}@${tag} failed: ${(i.stderr || '').slice(-200)}` };
    const pkgDir = win ? path.join(prefix, 'node_modules', name) : path.join(prefix, 'lib', 'node_modules', name);
    const installed = JSON.parse(readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version;
    if (installed !== version) return { ok: false, reason: `${tag} installed ${installed}, expected ${version}` };
    if (!existsSync(path.join(pkgDir, 'prebuilds', 'manifest.json'))) return { ok: false, reason: 'prebuilds/manifest.json missing from installed package' };
  } finally { rmSync(tmp, { recursive: true, force: true }); }
  if (tag === 'latest') {
    const p = spawnSync(process.execPath, ['scripts/release/verify-release.mjs', '--post-publish'], { stdio: 'inherit', timeout: 600000 });
    if (p.status !== 0) return { ok: false, reason: 'verify-release --post-publish failed' };
  }
  return { ok: true };
}

// Local artifact integrity (npm pack --dry-run --json) lets a pre-existing version with different bytes be reported as a conflict.
function localIntegrity() {
  try { const o = npm(['pack', '--dry-run', '--json']); return JSON.parse(o.stdout)[0]?.integrity ?? null; } catch { return null; }
}
const r = runStagedRelease({ pkg: name, version, npm, ledgerPath, verify, integrity: localIntegrity(), log: (m) => console.log(`[staged-release] ${m}`) });
const fi = process.argv.indexOf('--from');
const updatePath = fi > 0 && process.argv[fi + 1] ? { from: process.argv[fi + 1] } : null;
const limits = `${process.platform}-${process.arch}, node ${process.version}, cài sạch qua npm trong thư mục tạm`;
console.log(formatReleaseReportVi(r.summary, { updatePath, limits }));
if (!r.ok) { console.error(`[staged-release] STOPPED at ${r.stage}: ${r.reason} (ledger ${ledgerPath}; fix and re-run to resume)`); process.exit(1); }
console.log(`[staged-release] state=${describeRelease(r.ledger).state} channel=${describeRelease(r.ledger).channel} integrity=${describeRelease(r.ledger).integrity ?? 'unknown'}`);
console.log(`[staged-release] ${name}@${version} published to next, verified, promoted to latest, verified.`);
