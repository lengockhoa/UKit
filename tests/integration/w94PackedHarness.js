// Wave 9 (N=4) helpers: the REAL packed artifact (`npm pack` tarball of this checkout), extracted and installed into a
// disposable git project with the packaged `bin/ukit install`, then driven through the hook commands the installed
// `.claude/settings.json` declares (executed by sh with CLAUDE_PROJECT_DIR, as Claude Code does) and the packaged CLI.
// No network: dependencies resolve through a symlink to this checkout's node_modules; HOME is a temp dir.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { npmExecSync, npmPath } from '../helpers/npmExec.mjs';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const sha256 = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const tmp = [];
export function removeTmp() { while (tmp.length) fs.rmSync(tmp.pop(), { recursive: true, force: true }); }

const cleanEnv = (extra = {}) => {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!/^(UKIT_|CLAUDE_|CODEX_|OMP_|npm_)/.test(k)) env[k] = v;
  return { ...env, ...extra };
};

/** npm pack this checkout, verify the tarball is the one npm reported, extract it. */
export function packArtifact() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w94-pack-')); tmp.push(dir);
  const out = npmExecSync(['pack', '--ignore-scripts', '--json', '--pack-destination', npmPath(dir), '--cache', npmPath(path.join(dir, 'c'))], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const meta = JSON.parse(out)[0];
  const tgz = path.join(dir, meta.filename);
  const shasum = crypto.createHash('sha1').update(fs.readFileSync(tgz)).digest('hex');
  fs.mkdirSync(path.join(dir, 'x'));
  spawnSync('tar', ['-xzf', tgz, '-C', path.join(dir, 'x')]);
  const pkg = path.join(dir, 'x', 'package');
  fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(pkg, 'node_modules'));
  return { meta, tgz, shasum, pkg, home: path.join(dir, 'home') };
}

/** A disposable git project with the packed artifact installed by its own `bin/ukit install`. */
export function installedProject(art) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w94-proj-'))); tmp.push(root);
  spawnSync('git', ['init', '-q'], { cwd: root });
  fs.mkdirSync(art.home, { recursive: true });
  const ukit = (...argv) => {
    const r = spawnSync(process.execPath, [path.join(art.pkg, 'bin', 'ukit'), ...argv], { cwd: root, encoding: 'utf8', env: cleanEnv({ HOME: art.home }), timeout: 60000 });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  const install = () => {
    const r = ukit('install', '--tools=none');
    if (r.code !== 0) throw new Error(`packed install failed: ${r.out.slice(-800)}`);
    // keep the decision-plane shadow child (detached) from racing the temp dir cleanup
    const cfgPath = path.join(root, '.ukit/storage/config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg, decisionPlane: { ...(cfg.decisionPlane || {}), enabled: false } }, null, 2));
    return r;
  };
  /** Run the hook command the installed settings.json declares for `event` whose matcher accepts `target`. */
  const hook = (event, target, payload) => {
    const s = JSON.parse(fs.readFileSync(path.join(root, '.claude/settings.json'), 'utf8'));
    const entries = s.hooks[event].filter((m) => (m.matcher == null ? true : new RegExp(`^(?:${m.matcher})$`).test(target)));
    let last = null;
    for (const e of entries) {
      const r = spawnSync('sh', ['-c', e.hooks[0].command], { cwd: root, input: JSON.stringify({ session_id: 's1', hook_event_name: event, ...payload }), encoding: 'utf8', env: cleanEnv({ CLAUDE_PROJECT_DIR: root, HOME: art.home }), timeout: 60000 });
      const line = r.stdout.split('\n').find((l) => l.includes('hookSpecificOutput'));
      const out = line ? JSON.parse(line).hookSpecificOutput : null;
      last = { code: r.status, out, raw: `${r.stdout}${r.stderr}`, command: e.hooks[0].command, deny: out?.permissionDecision === 'deny' ? out.permissionDecisionReason : null };
      if (last.deny || last.code === 2) return last;
    }
    return last;
  };
  const say = (prompt, sid = 's1') => hook('UserPromptSubmit', '', { session_id: sid, prompt });
  const tool = (name, input = {}, more = {}) => hook('PreToolUse', name, { tool_name: name, tool_input: input, ...more });
  const missionDir = () => {
    const d = path.join(root, '.ukit', 'storage', 'mission');
    return path.join(d, fs.readdirSync(d).find((n) => n.startsWith('M-')));
  };
  const events = () => fs.readFileSync(path.join(missionDir(), 'events.jsonl'), 'utf8').split('\n').filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  return { root, ukit, install, hook, say, tool, events, missionDir };
}
