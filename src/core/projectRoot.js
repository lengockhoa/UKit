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

// A file argument means what it meant in the folder it was typed in. A command whose state lives in the project above
// that folder calls this where it reads the argument, and gets a path relative to the project root. Typed at the root
// the value is returned as it is.
export function typedPath(value, cwd, root) {
  if (!value || path.resolve(cwd) === path.resolve(root)) return value;
  return (path.relative(root, path.resolve(cwd, value)) || '.').split(path.sep).join('/');
}
