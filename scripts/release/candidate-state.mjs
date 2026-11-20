import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';

// Runtime receipts are outputs of verification, not release candidate inputs.
// docs/memory/topics/ = hook-derived notes (memory-topics.mjs), not in package.json "files"; hooks rewrite them mid-gate.
// Canonical template_project runtime sources are deliberately NOT excluded.
const mutable = /^(?:\.ukit\/storage\/|\.claude\/ukit\/runtime\/\.ukit\/storage\/|\.cache\/|docs\/memory\/topics\/|node_modules\/)/;

export function candidateFingerprint(root) {
  // `git ls-files --others` lists an untracked nested repository (a running test's temp project
  // with its own `.git`) as one `dir/` entry. It is not a candidate input; it is dropped before
  // hashing, so its appearing/vanishing mid-run neither crashes nor drifts the fingerprint.
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, timeout: 30_000,
  }).split('\0').filter((file) => file && !file.endsWith('/') && !mutable.test(file));
  const hash = createHash('sha256');
  for (const file of [...new Set(files)].sort()) {
    hash.update(JSON.stringify(file));
    const absolute = path.join(root, file);
    let stat;
    try { stat = lstatSync(absolute); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      hash.update('\0deleted\0');
      continue;
    }
    hash.update(`\0${stat.mode}\0`);
    if (stat.isSymbolicLink()) hash.update(`link\0${readlinkSync(absolute)}`);
    else if (stat.isFile()) hash.update(readFileSync(absolute));
    else throw new Error(`Unsupported candidate entry: ${file}`);
    hash.update('\0');
  }
  return hash.digest('hex');
}
