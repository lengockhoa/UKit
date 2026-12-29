#!/usr/bin/env node
// Prepare an isolated, release-verifiable git worktree (see docs/release/release-worktree.md).
//   node scripts/release/prepare-release-worktree.mjs --ref <commit> --dir <path> [--source <repo root>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const USAGE = 'usage: prepare-release-worktree.mjs --ref <commit> --dir <path> [--source <repo root>]';

function realish(p) {
  // Resolve symlinks of the deepest existing ancestor (macOS /tmp -> /private/tmp).
  let cur = path.resolve(p);
  const rest = [];
  while (!fs.existsSync(cur) && path.dirname(cur) !== cur) { rest.unshift(path.basename(cur)); cur = path.dirname(cur); }
  return path.join(fs.realpathSync(cur), ...rest);
}

export function isUnderTmp(dir) {
  const target = realish(dir);
  const roots = new Set(['/tmp', '/private/tmp', os.tmpdir()].map(realish));
  for (const r of roots) {
    const rel = path.relative(r, target);
    if (rel === '' || (!/^\.\.(?=$|[\\/])/.test(rel) && !path.isAbsolute(rel))) return true;
  }
  return false;
}

export function parseArgs(argv, cwd = process.cwd()) {
  const out = { ref: '', dir: '', source: cwd };
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    const v = argv[i + 1];
    if (!['--ref', '--dir', '--source'].includes(k)) throw new Error(`unknown flag: ${k}\n${USAGE}`);
    if (!v || v.startsWith('--')) throw new Error(`missing value for ${k}\n${USAGE}`);
    out[k.slice(2)] = v;
  }
  if (!out.ref) throw new Error(`--ref is required\n${USAGE}`);
  if (!out.dir) throw new Error(`--dir is required\n${USAGE}`);
  out.dir = path.resolve(out.dir);
  out.source = path.resolve(out.source);
  if (isUnderTmp(out.dir)) {
    throw new Error(`refusing --dir under an OS temp path (${out.dir}): release tests behave differently there; use a non-temp directory`);
  }
  return out;
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { stdio: opts.quiet ? 'pipe' : 'inherit', encoding: 'utf8', timeout: 1_200_000, ...opts });
  if (r.status !== 0 && !opts.allowFail) {
    throw new Error(`${cmd} ${args.join(' ')} failed (${r.error ? r.error.message : r.signal ? `signal ${r.signal}` : `exit ${r.status}`})${r.stderr ? `\n${r.stderr}` : ''}`);
  }
  return r;
}

const hashFile = (f) => (fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : '');
const step = (m) => console.log(`[prepare-release-worktree] ${m}`);

export function ensureWorktree({ source, dir, ref }) {
  const sha = run('git', ['-C', source, 'rev-parse', '--verify', `${ref}^{commit}`], { quiet: true }).stdout.trim();
  if (fs.existsSync(path.join(dir, '.git'))) {
    step(`updating worktree ${dir} -> ${sha.slice(0, 8)}`);
    run('git', ['-C', dir, 'checkout', '--detach', '--force', sha]);
  } else {
    step(`creating detached worktree ${dir} at ${sha.slice(0, 8)}`);
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    run('git', ['-C', source, 'worktree', 'add', '--detach', dir, sha]);
  }
  return sha;
}

function ensureNodeModules({ source, dir }) {
  const dst = path.join(dir, 'node_modules');
  const marker = path.join(dst, '.ukit-lock-hash');
  const want = hashFile(path.join(dir, 'yarn.lock'));
  let st = null;
  try { st = fs.lstatSync(dst); } catch { /* absent */ }
  if (st && !st.isSymbolicLink() && fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === want) {
    step('node_modules up to date (same lockfile hash)');
    return;
  }
  if (st?.isSymbolicLink()) fs.unlinkSync(dst);
  else if (st) fs.rmSync(dst, { recursive: true, force: true });
  const src = path.join(source, 'node_modules');
  if (!fs.existsSync(src)) throw new Error(`source has no node_modules: ${src}`);
  step('copying real node_modules');
  let ok = false;
  if (process.platform === 'darwin') ok = run('cp', ['-cR', src, dst], { allowFail: true, quiet: true }).status === 0;
  if (!ok) { fs.rmSync(dst, { recursive: true, force: true }); run('cp', ['-R', src, dst]); }
  fs.writeFileSync(marker, want);
}

export function main(argv) {
  const { ref, dir, source } = parseArgs(argv);
  const sha = ensureWorktree({ source, dir, ref });
  ensureNodeModules({ source, dir });
  // Rendered mirrors via the project's own installer (never copy raw template vars).
  step('running project installer (renders .claude, CLAUDE.md/AGENTS.md, config, index)');
  run('node', [path.join(dir, 'bin/ukit'), 'install', '--tools=all'], { cwd: dir, stdio: 'pipe' });
  run('node', ['scripts/docs/render-instructions.mjs', '--write'], { cwd: dir, stdio: 'pipe' });
  const srcCfg = path.join(source, '.ukit/storage/config.json');
  const dstCfg = path.join(dir, '.ukit/storage/config.json');
  if (fs.existsSync(srcCfg) && !fs.existsSync(dstCfg)) {
    fs.mkdirSync(path.dirname(dstCfg), { recursive: true });
    fs.copyFileSync(srcCfg, dstCfg);
  }
  if (!fs.existsSync(path.join(dir, '.cache/index/tests-map.json'))) {
    run('node', ['.claude/ukit/index/refresh-index.mjs'], { cwd: dir, stdio: 'pipe' });
  }
  run('git', ['-C', dir, 'checkout', '--', 'docs/memory/topics'], { allowFail: true, stdio: 'pipe' });
  // Cheap deterministic gates that otherwise fail minutes into release:verify (5.2.0: a new symbol name broke the index gold floor).
  step('preflight: npx vitest run tests/consistency tests/bench/indexGold.test.js');
  const pre = run('npx', ['vitest', 'run', 'tests/consistency', 'tests/bench/indexGold.test.js'], { cwd: dir, allowFail: true, stdio: 'pipe' });
  if (pre.status !== 0) {
    process.stdout.write(`${pre.stdout || ''}${pre.stderr || ''}`.split('\n').slice(-40).join('\n'));
    console.error(`\n[prepare-release-worktree] PREFLIGHT FAILED in ${dir} (ref ${sha.slice(0, 8)}). Fix before running release:verify.`);
    return 1;
  }
  console.log(`\n[prepare-release-worktree] preflight PASS (ref ${sha.slice(0, 8)}). Next:\n  cd ${dir} && yarn release:verify`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { process.exit(main(process.argv.slice(2))); } catch (e) { console.error(e.message); process.exit(2); }
}
