import path from 'node:path';
import fs from 'node:fs/promises';
import { tightenMode } from './fileOps.js';

// Earlier versions wrote their copies of an owner file with default permissions, so a 0600 settings file had 0644
// copies. Only UKit's own copies are touched, and only narrowed to their source's mode.
export async function tightenOwnCopies({ projectRoot, backupRoot, installMetaPath }) {
  const settings = path.join(projectRoot, '.claude', 'settings.json');
  await tightenMode(`${settings}.ukit-backup`, settings);
  await tightenMode(installMetaPath, path.join(projectRoot, '.omp', 'config.yml'));
  for (const file of await listFiles(backupRoot)) {
    const rel = path.relative(backupRoot, file).replace(/\.\d+(\.edited)?\.bak$/, '');
    await tightenMode(file, path.join(projectRoot, rel));
  }
  const snapshots = path.join(path.dirname(installMetaPath), 'update-snapshots');
  for (const file of await listFiles(snapshots)) {
    const [, area, ...rel] = path.relative(snapshots, file).split(path.sep);
    if (area === 'files') await tightenMode(file, path.join(projectRoot, ...rel));
  }
}

// Regular files only: a symlink is neither followed nor changed.
async function listFiles(dir, found = []) {
  const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await listFiles(full, found);
    else if (entry.isFile()) found.push(full);
  }
  return found;
}
