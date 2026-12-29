import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const realPath = (dir) => { try { return fs.realpathSync(dir); } catch { return path.resolve(dir); } };
// The installed runtime, not `.ukit`: a command run in the wrong folder leaves a stray `.ukit` behind.
const hasRuntime = (dir) => ['runtime', 'index'].some((part) => fs.existsSync(path.join(dir, '.claude', 'ukit', part)));

// Commands typed in a subfolder belong to the installed project above it. A folder with its own install keeps it; the
// walk ends at a repository root (a submodule or worktree included) and before HOME, whose `.ukit` is the user layer.
export function installedRoot(from, { homeDir = os.homedir() } = {}) {
  const home = realPath(homeDir);
  for (let dir = path.resolve(from); realPath(dir) !== home; dir = path.dirname(dir)) {
    if (hasRuntime(dir)) return dir === path.resolve(from) ? from : dir;
    if (fs.existsSync(path.join(dir, '.git')) || path.dirname(dir) === dir) break;
  }
  return from;
}

// File arguments stay relative to the folder they were typed in. `flags` name a file that must exist and become
// relative to the project root; `outputs` may not exist yet and become absolute (their writers resolve against the
// shell's folder); `positional(argv, index)` picks argument positions: true for root-relative, 'absolute' otherwise.
export function rebaseFileArgs(argv, { cwd, root, flags = [], outputs = [], positional = () => false }) {
  const rebase = (value, keepAbsolute = false) => {
    const absolute = path.resolve(cwd, value);
    if (keepAbsolute) return absolute;
    return fs.existsSync(absolute) ? path.relative(root, absolute) || '.' : value;
  };
  const named = [...flags, ...outputs];
  return argv.map((arg, index) => {
    const eq = arg.indexOf('=');
    const inline = eq > 0 ? arg.slice(0, eq) : '';
    if (named.includes(inline)) return `${inline}=${rebase(arg.slice(eq + 1), outputs.includes(inline))}`;
    const previous = argv[index - 1];
    if (named.includes(previous)) return rebase(arg, outputs.includes(previous));
    const picked = !arg.startsWith('-') && positional(argv, index);
    if (!picked) return arg;
    return picked === 'absolute' && !fs.existsSync(path.resolve(cwd, arg)) ? arg : rebase(arg, picked === 'absolute');
  });
}
