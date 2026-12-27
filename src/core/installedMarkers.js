import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Markers of a project someone already ran `ukit install` in; `ukit update` refreshes only those and never scaffolds
// another directory. A plain Claude Code repo has .claude/ + CLAUDE.md too, so those are NOT markers.
const INSTALLED_MARKERS = ['.ukit', '.claude/ukit'];

export function hasUkitInstalled(projectRoot, { homeDir = os.homedir() } = {}) {
  // `~/.ukit` is the user layer every install seeds, so in the home folder it does not mean a project install.
  const realPath = (dir) => { try { return fs.realpathSync(dir); } catch { return path.resolve(dir); } };
  const isHome = realPath(projectRoot) === realPath(homeDir);
  return INSTALLED_MARKERS.some((marker) => !(isHome && marker === '.ukit') && fs.existsSync(path.join(projectRoot, marker)));
}
