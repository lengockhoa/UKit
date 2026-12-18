#!/usr/bin/env node
// Maintainer script (V5-16): build ukit-native for all 8 shipped targets on one dev machine, then
// stage them as `<out>/<key>/ukit-native[.exe]` for `collect-prebuilds.mjs --from <out>`.
//   node scripts/native/build-all-local.mjs [--out <dir>] [--only <key,key>] [--dry-run]
// Toolchain: rustup + cargo; Linux via `cargo zigbuild` (zig, glibc 2.17 floor like CI); Windows via
// `cargo xwin` (MSVC CRT/SDK downloaded by xwin). macOS targets build natively on a macOS host.
// It never touches prebuilds/: review the staged binaries, then run collect-prebuilds yourself.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NATIVE_TARGETS, binaryNameFor } from '../../src/native/prebuilds.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NATIVE = path.join(ROOT, 'native');
const BUILD_TIMEOUT_MS = 30 * 60 * 1000; // one target build (cold xwin CRT download included)

export function buildPlan(target, hostPlatform = process.platform) {
  if (target.platform === 'linux') {
    const t = target.libc === 'gnu' ? `${target.triple}.2.17` : target.triple;
    return { tool: 'zigbuild', args: ['zigbuild', '--release', '--locked', '-p', 'ukit-native', '--target', t] };
  }
  if (target.platform === 'win32') {
    return { tool: 'xwin', args: ['xwin', 'build', '--release', '--locked', '-p', 'ukit-native', '--target', target.triple] };
  }
  if (target.platform === 'darwin' && hostPlatform !== 'darwin') return null; // Apple SDK needed
  return { tool: 'cargo', args: ['build', '--release', '--locked', '-p', 'ukit-native', '--target', target.triple] };
}

function main(argv) {
  const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
  const out = path.resolve(opt('--out') || path.join(NATIVE, 'target', 'staged-prebuilds'));
  const only = opt('--only')?.split(',').filter(Boolean) ?? null;
  const dry = argv.includes('--dry-run');
  const results = [];
  for (const target of NATIVE_TARGETS) {
    if (only && !only.includes(target.key)) continue;
    const plan = buildPlan(target);
    if (!plan) { results.push({ key: target.key, ok: false, reason: 'needs a macOS host' }); continue; }
    if (dry) { results.push({ key: target.key, ok: true, command: `cargo ${plan.args.join(' ')}` }); continue; }
    const r = spawnSync('cargo', plan.args, { cwd: NATIVE, stdio: ['ignore', 'ignore', 'inherit'], timeout: BUILD_TIMEOUT_MS });
    const name = binaryNameFor(target.platform);
    const built = path.join(NATIVE, 'target', target.triple, 'release', name);
    if (r.status !== 0 || !fs.existsSync(built)) { results.push({ key: target.key, ok: false, reason: `cargo ${plan.tool} exit ${r.status ?? r.error?.code}` }); continue; }
    fs.mkdirSync(path.join(out, target.key), { recursive: true });
    fs.copyFileSync(built, path.join(out, target.key, name));
    results.push({ key: target.key, ok: true, staged: path.join(out, target.key, name) });
  }
  process.stdout.write(`${JSON.stringify({ out, results }, null, 2)}\n`);
  return results.every((r) => r.ok) ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
