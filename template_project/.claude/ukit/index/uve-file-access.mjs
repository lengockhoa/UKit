// Keeps tests from depending on mutable files outside their declared environment (UVE 283/284). Off unless the project asks for it
// in .ukit/storage/test-batches.json: { "fileAccess": "restricted", "fileAccessAllow": ["../shared-fixtures"] }; one run can ask
// with UKIT_TEST_FILE_ACCESS=restricted|open. A restricted batch cannot read or write the content of files in home folders and
// mounted disks, except the project, its linked packages, temporary folders, the tools on PATH, tool caches and what is declared.
// macOS uses sandbox-exec, Linux uses bubblewrap when it is installed. Elsewhere the run says that nothing was restricted.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const PERSONAL = ['/Users', '/home', '/root', '/Volumes', '/mnt', '/media', '/srv'];
const CACHES = ['.cache', '.npm', '.yarn', '.pnpm-store', '.bun', '.deno', '.nvm', '.volta', '.fnm', '.asdf', '.pyenv', '.rbenv', '.local', '.cargo', '.rustup', '.gradle', '.m2', '.sdkman', 'go', 'Library/Caches', 'Library/pnpm', 'Library/Python'];
const real = (p) => { try { return fs.realpathSync(p); } catch { return null; } };
const within = (p, dir) => p === dir || p.startsWith(dir.endsWith('/') ? dir : `${dir}/`);
const readConfig = (root) => { try { return JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'test-batches.json'), 'utf8').replace(/^\uFEFF/, '')) ?? {}; } catch { return {}; } };

/** 'restricted' or 'open': the run's own choice first, then the project's. */
export function fileAccessMode(root, { env = process.env, config = readConfig(root) } = {}) {
  const v = env.UKIT_TEST_FILE_ACCESS || config.fileAccess;
  return v === 'restricted' ? 'restricted' : 'open';
}

/** What a stored pass must have been made with: '' for open access, else whether this system has the tool that restricts it. */
export function fileAccessKey(root, { platform = process.platform, env = process.env, ...o } = {}) {
  if (fileAccessMode(root, { env, ...o }) === 'open') return '';
  const cmd = SYSTEMS[platform]?.cmd;
  const found = cmd && (path.isAbsolute(cmd) ? [cmd] : String(env.PATH ?? '').split(path.delimiter).map((d) => path.join(d, cmd))).some((f) => fs.existsSync(f));
  return found ? 'restricted' : 'restriction not available';
}

/** The line a run prints: what was closed, or that nothing was. */
export const describeAccess = (a) => (a.applied
  ? `files outside the project were closed to the tests (${a.system}: ${a.closed.join(', ')}); a test that needs one fails with "operation not permitted" or "no such file": declare the path in fileAccessAllow of .ukit/storage/test-batches.json`
  : `file access was NOT restricted: ${a.reason}`);

// Packages linked from another folder (`link:`, workspaces) are part of what the project declares.
function linkedPackages(root) {
  const out = []; const base = path.join(root, 'node_modules');
  const look = (dir) => {
    let list; try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (e.isSymbolicLink()) { const r = real(path.join(dir, e.name)); if (r) out.push(r); } else if (e.isDirectory() && dir === base && e.name.startsWith('@')) look(path.join(dir, e.name));
    }
  };
  const own = real(base); if (own) out.push(own);
  look(base);
  return out;
}

/** What a restricted batch may touch inside the closed folders, and the folders that are closed. */
export function accessRules(root, { env = process.env, config = readConfig(root), home = os.homedir(), extra = [] } = {}) {
  const closed = [...new Set([home, ...PERSONAL].map(real).filter((p) => p && p !== '/'))].filter((p, _, all) => !all.some((o) => o !== p && within(p, o)));
  // A tool on PATH needs its installation, not only its bin folder: <prefix>/bin/node loads <prefix>/lib.
  const tools = [...String(env.PATH ?? '').split(path.delimiter), path.dirname(process.execPath)].filter((p) => path.isAbsolute(p)).map(real).filter(Boolean)
    .flatMap((p) => { const up = path.dirname(p); return path.basename(p) === 'bin' && up !== real(home) && !closed.includes(up) ? [p, up] : [p]; });
  const declared = (Array.isArray(config.fileAccessAllow) ? config.fileAccessAllow : []).filter((p) => typeof p === 'string' && p).map((p) => real(path.resolve(root, p.replace(/^~(?=\/|$)/, home)))).filter(Boolean);
  const allowed = [root, import.meta.dirname, ...linkedPackages(root), os.tmpdir(), ...tools, ...CACHES.map((c) => path.join(home, c)), ...declared, ...extra].map(real).filter((p) => p && closed.some((c) => within(p, c) && p !== c));
  return { closed, allowed: [...new Set(allowed)].filter((p, _, all) => !all.some((o) => o !== p && within(p, o))).sort() };
}

const quoted = (p) => `"${p.replace(/["\\]/g, '\\$&')}"`;
const macProfile = ({ closed, allowed }) => {
  const set = (list) => list.map((p) => `(subpath ${quoted(p)})`).join(' ');
  return `(version 1)(allow default)(deny file-read-data file-write* ${set(closed)})${allowed.length ? `(allow file-read-data file-write* ${set(allowed)})` : ''}`;
};
const SYSTEMS = {
  darwin: { cmd: '/usr/bin/sandbox-exec', name: 'sandbox-exec', args: (r) => ['-p', macProfile(r)] },
  linux: { cmd: 'bwrap', name: 'bubblewrap', args: (r) => ['--dev-bind', '/', '/', ...r.closed.flatMap((p) => ['--tmpfs', p]), ...r.allowed.flatMap((p) => ['--bind', p, p]), '--die-with-parent', '--'] },
};

/**
 * How a batch of this project starts. `prefix` goes in front of the command; it is empty when access is open or the system offers
 * no way to restrict it, and `reason` then says which.
 */
export function fileAccess(root, { platform = process.platform, run = spawnSync, ...o } = {}) {
  const mode = fileAccessMode(root, o);
  if (mode === 'open') return { mode, applied: false, prefix: [] };
  const sys = SYSTEMS[platform];
  if (!sys) return { mode, applied: false, prefix: [], reason: `${platform} has no supported way to restrict file access` };
  const rules = accessRules(root, o); const prefix = [sys.cmd, ...sys.args(rules)];
  const probe = run(prefix[0], [...prefix.slice(1), process.execPath, '-e', '0'], { cwd: root, encoding: 'utf8', timeout: 20_000 });
  if (probe.error || probe.status !== 0) return { mode, applied: false, prefix: [], reason: `${sys.name} is not usable here: ${String(probe.error?.code ?? probe.stderr ?? '').trim().slice(0, 160) || `exit ${probe.status}`}` };
  return { mode, applied: true, system: sys.name, prefix, ...rules };
}
