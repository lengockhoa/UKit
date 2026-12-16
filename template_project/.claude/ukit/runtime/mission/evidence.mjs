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

// V5-01 #228: the execution environment a proof was produced in. Only platform + arch are stamped by default: the
// recording process is the `ukit mission verify` CLI, not the runner that executed the check, so its Node major
// (nvm/.nvmrc, a different engine shell PATH) says nothing about the proof and must not reopen verified work.
// A caller that knows the runner's environment passes evidence.env explicitly; only the keys both sides carry compare.
export const envOf = () => ({ platform: process.platform, arch: process.arch });
const ENV_KEYS = ['platform', 'arch', 'node'];
const sameEnv = (a, b) => ENV_KEYS.every((k) => a?.[k] === undefined || b?.[k] === undefined || a[k] === b[k]);

// Who produced a piece of evidence: engine (from the host's own env markers), session (sha256 of the key cut to 12 hex,
// never the raw key), controller generation (integer|null) and the path it came through. Never throws.
export function engineOf(env = process.env) {
  try {
    const keys = Object.keys(env || {}).filter((k) => env[k]);
    if (String(env.UKIT_HARNESS || '').toLowerCase() === 'claude-code' || env.CLAUDECODE) return 'claude-code';
    if (keys.some((k) => k.startsWith('CODEX_')) || String(env.UKIT_HARNESS || '').toLowerCase() === 'codex') return 'codex';
    if (keys.some((k) => k.startsWith('OMP_')) || String(env.UKIT_HARNESS || '').toLowerCase() === 'omp') return 'omp';
  } catch { /* unknown */ }
  return 'unknown';
}
export function producerOf({ sessionKey, generation, env = process.env } = {}) {
  let session = null;
  try { if (sessionKey) session = crypto.createHash('sha256').update(String(sessionKey)).digest('hex').slice(0, 12); } catch { /* none */ }
  return { engine: engineOf(env), session, generation: Number.isInteger(generation) ? generation : null, via: 'mission-verify' };
}
// Display label; records written before 5.2.70 carry no producer.
export const producerLabel = (p) => (p && typeof p === 'object' ? `${p.engine || 'unknown'}/${p.session || 'unknown'} gen ${p.generation ?? 'n/a'}` : 'unknown (pre-5.2.70)');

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

// Per-file hashes stay authoritative; evidence without checkable hashes (no files, or none hashed at record time)
// falls back to the candidate: recorded candidate differing from the current one => 'candidate-changed'.
export function evidenceStale(projectRoot, ev, current = candidateOf(projectRoot), env = envOf()) {
  if (ev?.env && typeof ev.env === 'object' && !sameEnv(ev.env, env)) return { reason: 'environment-changed', files: [] };
  const hashed = (ev?.files || []).filter((f) => ev.hashes?.[f]);
  if (hashed.length) { const files = staleFiles(projectRoot, { files: hashed, hashes: ev.hashes }); return files.length ? { files } : null; }
  const rec = ev?.candidate;
  if (!rec || typeof rec !== 'object') return null;
  if (rec.head === current.head && rec.dirtySha === current.dirtySha) return null;
  // Same content under a new HEAD (e.g. the verified diff was committed): working tree vs the recorded HEAD still equals the recorded diff.
  if (rec.head && rec.dirtySha && rec.head !== current.head) {
    const diff = run(projectRoot, ['diff', rec.head]);
    if (diff != null && crypto.createHash('sha1').update(diff).digest('hex').slice(0, 12) === rec.dirtySha) return null;
  }
  return { reason: 'candidate-changed', files: [] };
}
