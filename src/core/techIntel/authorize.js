// authorize.js — where may recon read? Project root by default; wider only via USER-level config
// (~/.ukit/config.json techIntel.allowedRoots). Project config can never widen scope.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { checkTargetArg } from './policy.js';
import { hostJsonText, parseHostJson } from '../fileOps.js';

export function userConfigPath(homeDir = os.homedir()) {
  return path.join(homeDir, '.ukit', 'config.json');
}

export async function readAllowedRoots(homeDir = os.homedir()) {
  try {
    const doc = parseHostJson(await fs.readFile(userConfigPath(homeDir), 'utf8'));
    const roots = doc?.techIntel?.allowedRoots;
    return Array.isArray(roots) ? roots.filter((r) => typeof r === 'string' && path.isAbsolute(r)) : [];
  } catch { return []; }
}

const AGENT_ENV = [/^CLAUDECODE$/, /^CLAUDE_CODE/, /^CODEX_/, /^OMP/];
export function isAgentEnv(env = process.env) {
  return Object.keys(env).some((k) => env[k] && AGENT_ENV.some((re) => re.test(k)));
}

const inside = (root, p) => p === root || p.startsWith(root.endsWith(path.sep) ? root : root + path.sep);

/** -> {ok:true, real, rel, root} | {ok:false, code} */
export async function authorizeTarget({ projectRoot, target, homeDir = os.homedir() }) {
  const arg = checkTargetArg(target);
  if (!arg.ok) return arg;
  const abs = path.resolve(projectRoot, target);
  let real;
  try { real = await fs.realpath(abs); } catch { return { ok: false, code: 'denied:not-found' }; }
  let realProject = projectRoot;
  try { realProject = await fs.realpath(projectRoot); } catch { /* keep */ }
  const roots = [realProject];
  for (const r of await readAllowedRoots(homeDir)) {
    try { roots.push(await fs.realpath(r)); } catch { /* stale entry */ }
  }
  const root = roots.find((r) => inside(r, real));
  if (!root) return { ok: false, code: 'denied:outside-allowed-roots' };
  return { ok: true, real, root, rel: path.relative(realProject, real) || '.', insideProject: root === realProject };
}

/** `ukit intel allow <path>`: TTY-only, refused under agent env markers. */
export async function allowRoot(targetPath, { homeDir = os.homedir(), env = process.env, isTTY = Boolean(process.stdin.isTTY && process.stdout.isTTY) } = {}) {
  if (isAgentEnv(env)) return { ok: false, code: 'denied:agent-env', detail: 'allow is refused inside an agent session' };
  if (!isTTY) return { ok: false, code: 'denied:not-tty', detail: 'allow requires an interactive terminal' };
  let real;
  try { real = await fs.realpath(path.resolve(targetPath)); } catch { return { ok: false, code: 'denied:not-found' }; }
  const realHome = await fs.realpath(homeDir).catch(() => homeDir);
  if (real === path.parse(real).root || inside(real, realHome)) {
    return { ok: false, code: 'denied:too-broad', detail: 'refusing filesystem root, home directory, or an ancestor of it' };
  }
  let file = userConfigPath(homeDir);
  let doc = {};
  let raw = '';
  let mode = 0o600;
  // Only a missing or empty file starts new: the owner's other settings are in it, so one UKit cannot read is left alone.
  try {
    file = await fs.realpath(file).catch((error) => { if (error?.code === 'ENOENT') return file; throw error; });
    raw = await fs.readFile(file, 'utf8');
    mode = (await fs.stat(file)).mode & 0o777;
  } catch (error) {
    if (error?.code === 'ENOENT' && await fs.lstat(file).then((st) => st.isSymbolicLink(), () => false)) {
      return { ok: false, code: 'denied:user-config-broken-link', detail: `${file} is a link that leads nowhere; restore the file it points to or remove the link, nothing was changed` };
    }
    if (error?.code !== 'ENOENT') return { ok: false, code: 'denied:user-config-unreadable', detail: `${file} cannot be read (${error?.code ?? error?.message}); nothing was changed` };
  }
  if (raw.replace(/^\uFEFF/, '').trim()) {
    try { doc = parseHostJson(raw); } catch (error) {
      return { ok: false, code: 'denied:user-config-invalid', detail: `${file} is not valid JSON (${error.message}); fix it and run the command again, nothing was changed` };
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { ok: false, code: 'denied:user-config-invalid', detail: `${file} is not a JSON object; fix it and run the command again, nothing was changed` };
  }
  const roots = new Set(Array.isArray(doc?.techIntel?.allowedRoots) ? doc.techIntel.allowedRoots : []);
  roots.add(real);
  doc.techIntel = { ...(doc.techIntel ?? {}), allowedRoots: [...roots] };
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, hostJsonText(raw, doc), { mode });
  await fs.chmod(tmp, mode); // writeFile applies the umask
  await fs.rename(tmp, file);
  return { ok: true, root: real };
}
