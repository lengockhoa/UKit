// Evidence binding helpers (V5-08/V5-10): candidate revision + per-file content hashes. Never throw.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_EVIDENCE_FILES = 20;
const run = (cwd, args) => { try { return execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 700, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };

// {head, dirtySha}: git HEAD + sha1 of the working-tree diff (same notion as the sol-review candidate revision).
export function candidateOf(projectRoot) {
  const head = (run(projectRoot, ['rev-parse', 'HEAD']) || '').trim() || null;
  const diff = run(projectRoot, ['diff', 'HEAD']);
  return { head, dirtySha: diff == null ? null : crypto.createHash('sha1').update(diff).digest('hex').slice(0, 12) };
}

export function hashFile(projectRoot, rel) {
  try { return crypto.createHash('sha1').update(fs.readFileSync(path.resolve(projectRoot, rel))).digest('hex'); } catch { return null; }
}

// -> {files:[...], hashes:{path:sha1|null}} bounded to MAX_EVIDENCE_FILES
export function bindFiles(projectRoot, files) {
  const list = [...new Set((Array.isArray(files) ? files : []).map(String).filter(Boolean))].slice(0, MAX_EVIDENCE_FILES);
  const hashes = {};
  for (const f of list) hashes[f] = hashFile(projectRoot, f);
  return { files: list, hashes };
}

// Files of one evidence record whose current content differs from the recorded hash.
export function staleFiles(projectRoot, ev) {
  if (!ev?.files?.length) return [];
  return ev.files.filter((f) => hashFile(projectRoot, f) !== (ev.hashes?.[f] ?? null));
}
