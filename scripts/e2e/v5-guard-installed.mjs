#!/usr/bin/env node
// Repo-only observation harness (V5-14): the publish/push guard and grant applicability of an INSTALLED package.
// Installs a tarball (or a published version) into an isolated prefix/HOME, runs `ukit install` in a disposable git
// project and drives the installed `ukit mission ...` CLI plus the installed Claude hook command. Every row is what the
// process printed and exited with; nothing is imported from this checkout.
//   node scripts/e2e/v5-guard-installed.mjs --spec <tgz | @ngockhoale/ukit@x.y.z> [--out file.json]
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PKG = '@ngockhoale/ukit';
const NPM = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const SESSION = 'guard-owner';
const sha256 = (d) => crypto.createHash('sha256').update(d).digest('hex');

export function installSpec({ spec, work }) {
  const dirs = Object.fromEntries(['prefix', 'home', 'cache', 'project', 'remote'].map((d) => [d, path.join(work, d)]));
  for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true });
  fs.mkdirSync(path.join(dirs.prefix, 'lib'), { recursive: true });
  const env = { ...process.env, HOME: dirs.home, USERPROFILE: dirs.home, CODEX_HOME: path.join(dirs.home, '.codex'), npm_config_cache: dirs.cache, npm_config_prefix: dirs.prefix, NODE_PATH: '', NODE_OPTIONS: '', CI: '1' };
  for (const k of Object.keys(env)) if (/^(UKIT_|CLAUDE|CODEX)/.test(k)) delete env[k];
  const shell = process.platform === 'win32';
  const r = spawnSync(NPM, ['install', '-g', '--prefix', dirs.prefix, '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline', spec], { env, shell, encoding: 'utf8', timeout: 300_000 });
  if (r.status !== 0) throw new Error(`install failed: ${r.stderr}`);
  const root = [path.join(dirs.prefix, 'lib', 'node_modules', PKG), path.join(dirs.prefix, 'node_modules', PKG)].find((p) => fs.existsSync(p));
  const bin = fs.realpathSync(path.join(root, 'bin', 'ukit'));
  const inst = { ...dirs, env, root: fs.realpathSync(root), bin, version: JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version };
  fs.writeFileSync(path.join(dirs.project, 'package.json'), '{"name":"guard-demo","version":"1.0.1"}\n');
  git(inst, 'init', '-q', '-b', 'main'); git(inst, 'config', 'user.email', 'fixture@example.invalid'); git(inst, 'config', 'user.name', 'fixture');
  spawnSync('git', ['init', '-q', '--bare', dirs.remote], { env });
  git(inst, 'remote', 'add', 'origin', dirs.remote);
  const i = ukit(inst, ['install']);
  if (i.exit !== 0) throw new Error(`ukit install failed: ${i.out}`);
  git(inst, 'add', 'package.json'); git(inst, 'commit', '-qm', 'demo');
  return inst;
}
export const git = (inst, ...a) => spawnSync('git', a, { cwd: inst.project, env: inst.env, encoding: 'utf8', timeout: 60_000 });
export function ukit(inst, args) {
  const r = spawnSync(process.execPath, [inst.bin, ...args], { cwd: inst.project, env: inst.env, encoding: 'utf8', timeout: 120_000 });
  return { exit: r.status, out: `${r.stdout}${r.stderr}`.trim() };
}
/** Replay a payload through the exact PreToolUse Bash commands of the installed .claude/settings.json. */
export function claudeBashHook(inst, command) {
  const settings = JSON.parse(fs.readFileSync(path.join(inst.project, '.claude', 'settings.json'), 'utf8'));
  const payload = JSON.stringify({ session_id: SESSION, cwd: inst.project, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
  const denied = [];
  for (const g of settings.hooks.PreToolUse.filter((x) => !x.matcher || new RegExp(`^(?:${x.matcher})$`).test('Bash'))) {
    for (const h of g.hooks) {
      const r = spawnSync(h.command, { cwd: inst.project, env: { ...inst.env, CLAUDE_PROJECT_DIR: inst.project }, input: payload, shell: process.platform === 'win32' ? 'bash' : true, encoding: 'utf8', timeout: 60_000 });
      for (const l of r.stdout.split('\n')) { try { const o = JSON.parse(l).hookSpecificOutput; if (o?.permissionDecision === 'deny') denied.push(o.permissionDecisionReason); } catch { /* not JSON */ } }
    }
  }
  return { denied };
}
const planFile = (inst, gates) => {
  const f = path.join(inst.project, 'plan-input.json');
  fs.writeFileSync(f, JSON.stringify({ objective: 'publish guard-demo', revision: 'r1', releaseGates: gates, milestones: [{ id: 'M1', title: 'publish', status: 'ready' }] }));
  return f;
};

/** Drives every guard/grant case. Rows: { id, command, exit, out }. */
export function driveGuard(inst) {
  const rows = [];
  const m = (...a) => ukit(inst, ['mission', ...a, '--session', SESSION]);
  const must = (...a) => { const r = m(...a); if (r.exit !== 0) throw new Error(`${a.join(' ')}: ${r.out}`); return r; };
  const guard = (id, command) => { const r = m('guard', command); rows.push({ id, command, ...r }); return r; };
  const head = git(inst, 'rev-parse', 'HEAD').stdout.trim();
  guard('no-mission-plan', 'git push origin main');
  must('capture', 'Publish guard-demo 1.0.1 after verification.');
  must('plan', 'set', planFile(inst, ['release-verify', 'review', 'release-grant']));
  must('plan', 'candidate', head, '1.0.1');
  guard('nothing-proved', 'npm publish');
  must('plan', 'evidence', 'release-verify', 'verify-log'); must('plan', 'evidence', 'review', 'review-1', 'APPROVED');
  guard('review-without-grant', 'npm publish');
  must('plan', 'grant', '1.0.0', '--by', 'owner'); guard('grant-other-version', 'npm publish');
  must('plan', 'grant', '1.0.1', '--by', 'owner', '--channel', 'next'); guard('grant-other-channel', 'npm publish');
  guard('grant-exact-next', 'npm publish --tag next');
  must('plan', 'grant', '1.0.1', '--by', 'owner'); guard('grant-exact', 'npm publish');
  guard('channel-unsettled', 'npm publish --tag $CH');
  guard('inapplicable-test', 'npm test'); guard('inapplicable-pack', 'npm pack');
  must('plan', 'candidate', 'f'.repeat(40), '1.0.1'); guard('candidate-changed', 'npm publish');
  must('plan', 'candidate', head, '1.0.1'); guard('candidate-restored', 'npm publish');
  must('plan', 'set', planFile(inst, ['release-verify', 'review', 'release-grant', 'legal'])); guard('policy-tightened', 'npm publish');
  must('plan', 'set', planFile(inst, ['release-verify', 'review', 'release-grant'])); must('plan', 'candidate', head, '1.0.2');
  guard('version-corrected', 'npm publish');
  must('plan', 'set', planFile(inst, ['release-verify', 'review'])); guard('policy-without-grant', 'npm publish');
  // normal entry -> decision -> side effect -> verification, against a real (local) remote
  const push = guard('push-allowed', 'git push origin main');
  const before = git(inst, 'ls-remote', 'origin').stdout.trim();
  must('plan', 'intent', 'push-main', 'git push', 'origin main');
  const did = push.exit === 0 ? git(inst, 'push', '-q', 'origin', 'main').status : null;
  const after = git(inst, 'ls-remote', 'origin', 'refs/heads/main').stdout.split('\t')[0];
  must('plan', 'receipt', 'push-main', after === head ? 'success' : 'failure', after || 'none');
  const effect = { before, pushExit: did, remoteHeadMatches: after === head, trace: m('plan', 'trace').out, plan: JSON.parse(m('plan', 'json').out) };
  const hookBefore = claudeBashHook(inst, 'git push origin main');
  must('capture', 'dừng lại');
  guard('owner-stop-publish', 'npm publish'); guard('owner-stop-push', 'git push origin main'); guard('owner-stop-inapplicable', 'npm test');
  return { head, rows, effect, hookBefore, hookAfterStop: claudeBashHook(inst, 'git push origin main') };
}
export const outcomes = (rows) => Object.fromEntries(rows.map((r) => [r.id, { exit: r.exit, out: r.out }]));

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
  const spec = opt('--spec'); const work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guard-inst-'));
  const inst = installSpec({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work });
  const run = driveGuard(inst);
  const record = { kind: 'ukit-v5-14-guard-installed', package: PKG, version: inst.version, spec: spec.endsWith('.tgz') ? path.basename(spec) : spec, binSha256: sha256(fs.readFileSync(inst.bin)), platform: `${process.platform}-${process.arch}`, node: process.version, observedAt: new Date().toISOString(), observation: 'installed-cli', outcomes: outcomes(run.rows) };
  const text = `${JSON.stringify(record, null, 2)}\n`;
  if (opt('--out')) fs.writeFileSync(opt('--out'), text); else process.stdout.write(text);
  fs.rmSync(work, { recursive: true, force: true });
}
