import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from './fileOps.js';
import { readFileSync } from 'node:fs';

// Plain read, not a JSON import attribute: `with { type: 'json' }` needs Node >= 20.10 and
// package.json declares engines >=20, so an attribute import would crash install on 20.0-20.9.
const shippedHashes = JSON.parse(readFileSync(new URL('./data/userPlaybookShippedHashes.json', import.meta.url), 'utf8'));

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
const toBuffer = (content) => (Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8'));

// Decide, per seeded playbook file, whether the on-disk copy is an unedited UKit seed
// (refresh to the current template) or an owner override (keep + report). Runs after the
// seed apply. `recordedFiles` is the `files` map from the previous ~/.ukit/install.json
// (absent for a v3 seed: then only byte-equality with a known shipped version counts).
// Owner files are never deleted; non-regular files (symlink, dir) are left alone.
export async function refreshUserPlaybooks({ diff, userRoot, recordedFiles }) {
  const recorded = recordedFiles && typeof recordedFiles === 'object' ? recordedFiles : {};
  const files = { ...recorded };
  const refreshed = [];
  const overrides = [];

  for (const entry of diff) {
    if (entry.type === 'link') continue;
    const rel = path.relative(userRoot, entry.targetPath).split(path.sep).join('/');
    if (!rel.startsWith('playbooks/')) continue;

    const template = toBuffer(entry.renderedContent);
    const templateHash = sha256(template);

    let stat;
    try {
      stat = await fs.lstat(entry.targetPath);
    } catch {
      continue; // not seeded — nothing to record
    }
    if (!stat.isFile()) continue;
    const installedHash = sha256(await fs.readFile(entry.targetPath));

    if (installedHash === templateHash) {
      files[rel] = templateHash;
      continue;
    }
    const known = recorded[rel]
      ? recorded[rel] === installedHash
      : (shippedHashes[rel] ?? []).includes(installedHash);
    if (!known) {
      overrides.push(rel);
      continue;
    }
    await writeFileAtomic(entry.targetPath, template);
    files[rel] = templateHash;
    refreshed.push(rel);
  }
  return { files, refreshed, overrides };
}
