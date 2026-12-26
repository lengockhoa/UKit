// Smoke of an installed @ngockhoale/ukit: the entry point npm linked, and the native binary a project gets from it.
// Everything runs in the caller's throwaway directory with an isolated HOME and CODEX_HOME.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';

const win = process.platform === 'win32';

/** null when the installed package works, otherwise the reason it does not. */
export function installedPackageProblem({ prefix, pkgDir, version, dir, env }) {
  const home = path.join(dir, 'smoke-home'); const project = path.join(dir, 'smoke-project');
  for (const d of [home, project]) mkdirSync(d, { recursive: true });
  const bin = win ? path.join(prefix, 'ukit.cmd') : path.join(prefix, 'bin', 'ukit');
  const e = { ...env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), CLAUDE_CONFIG_DIR: path.join(home, '.claude'), CI: '1' };
  const run = (cmd, args) => { const r = spawnSync(cmd, args, { cwd: project, env: e, encoding: 'utf8', timeout: 300000, input: '', shell: win && cmd === bin }); return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}${r.error?.message ?? ''}` }; };
  if (!existsSync(bin)) return 'the installed package has no ukit command';
  const v = run(bin, ['--version']);
  if (!v.ok || !v.out.trim().endsWith(` ${version}`)) return `the installed ukit command does not report ${version}: ${v.out.trim().slice(-200)}`;
  const g = run('git', ['init', '-q']); if (!g.ok) return `git init failed: ${g.out.slice(-200)}`;
  const i = run(bin, ['install']);
  if (!i.ok) return `ukit install from the installed package failed: ${i.out.slice(-300)}`;
  // the project's binary must be the one this package declares for this machine, and must answer
  try {
    const nativeDir = path.join(project, '.claude', 'ukit', 'native');
    const got = JSON.parse(readFileSync(path.join(nativeDir, 'manifest.json'), 'utf8'));
    const want = JSON.parse(readFileSync(path.join(pkgDir, 'prebuilds', 'manifest.json'), 'utf8')).targets[got.target];
    const file = path.join(nativeDir, win ? 'ukit-native.exe' : 'ukit-native');
    const sha = crypto.createHash('sha256').update(readFileSync(file)).digest('hex');
    if (got.version !== version || !want || sha !== want.sha256) return `the project got native binary ${got.target} ${got.version} ${sha.slice(0, 12)}, not the one ${version} ships`;
    const r = spawnSync(file, [], { input: `${JSON.stringify({ protocol: got.protocol, op: 'handshake' })}\n`, encoding: 'utf8', timeout: 30000 });
    if (JSON.parse(r.stdout).ok !== true) return `native binary ${got.target} refused the handshake`;
  } catch (error) { return `no usable native binary for ${process.platform}-${process.arch}: ${String(error?.message ?? error).slice(0, 200)}`; }
  return null;
}
