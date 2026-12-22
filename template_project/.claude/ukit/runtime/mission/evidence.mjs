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

// Producer provenance (V5-17/19/03/15/06 + audit-F #1): which engine produced a record. Mirrors detectHost
// (src/core/agentRuntime/adapters.js) on the identity-first / curated-markers / never-guess spine, with TWO
// deliberate divergences (both per audit-F): engineOf also honours UKIT_HARNESS (detectHost reads UKIT_AGENT_ID
// instead), and an explicit-but-unknown value short-circuits to 'unknown' instead of falling through to markers.
// Ambiguous or absent markers resolve 'unknown' (never a guessed engine). CODEX_HOME is deliberately NOT
// a codex marker: a user shell profile exports it everywhere, so it would mislabel omp and plain shells.
const ENGINE_MARKERS = {
  omp: ['OMP_HOME', 'OMP_SESSION_ID', 'ORCA_OMP_SOURCE_AGENT_DIR'],
  'claude-code': ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT'],
  codex: ['CODEX_SANDBOX', 'CODEX_CI', 'ORCA_CODEX_HOME'],
};
const ENGINES = new Set(Object.keys(ENGINE_MARKERS));

export function engineOf(env = process.env) {
  const src = env && typeof env === 'object' ? env : {};
  const explicit = src.UKIT_HOST ?? src.UKIT_HARNESS;
  if (typeof explicit === 'string' && explicit) return ENGINES.has(explicit) ? explicit : 'unknown';
  const hits = Object.keys(ENGINE_MARKERS).filter((name) => ENGINE_MARKERS[name].some((k) => src[k] != null));
  return hits.length === 1 ? hits[0] : 'unknown';
}

// The canonical producer stamp for evidence records and diagnostics. `session` is a 12-hex digest of the
// session key (the raw key is never persisted); `generation` binds the controller lease only when the caller
// holds it; `command` names the operation that produced the record.
export function producerOf({ sessionKey = null, controllerGeneration = null, command = null, env = process.env } = {}) {
  const p = { engine: engineOf(env) };
  if (sessionKey) p.session = crypto.createHash('sha256').update(String(sessionKey)).digest('hex').slice(0, 12);
  if (Number.isInteger(controllerGeneration) && controllerGeneration > 0) p.generation = controllerGeneration;
  if (command) p.command = String(command).slice(0, 400);
  return p;
}

// Human label for a record's producer (audit-F #2): a record without a producer stamp is current-version data
// with unknown provenance — it gets the neutral label, never a version guess like "pre-5.2.70".
export function producerLabel(record) {
  const p = record?.producer;
  if (!p || typeof p !== 'object' || !p.engine || p.engine === 'unknown') return 'unknown (no producer recorded)';
  return String(p.engine);
}

// Exact resulting status of a review/receipt/commit reference (V5-11). UKit did not run these, so the status is READ
// from what the reference names - a JSON record's own verdict/result/status, or a commit that exists here - and says
// where it came from. A reference that names nothing readable is 'claimed': recorded, never presented as observed.
const FAILED_STATUS = /^(?:fail(?:ed|ure)?|error|refused?|rejected?|declined|blocked|critical|running|(?:not|un)[-_ ]?approved|changes[-_ ]?requested|needs[-_ ]?changes|review[-_ ]?pending|pending|timeout|aborted)$/i;
export function observedRefStatus(projectRoot, kind, ref) {
  const text = String(ref || '');
  if (kind === 'commit') {
    const sha = /\b[0-9a-f]{7,40}\b/i.exec(text)?.[0];
    return sha && run(projectRoot, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`]) ? { status: 'committed', source: sha, failed: false } : { status: 'claimed', source: null, failed: false };
  }
  for (const token of [text.trim(), ...text.split(/[\s"'`<>()]+/)].filter((t) => /\.json$/i.test(t))) {
    try {
      const file = path.resolve(projectRoot, token);
      const st = fs.statSync(file);
      if (!st.isFile() || st.size > 4 * 1024 * 1024) continue;
      const raw = fs.readFileSync(file);
      const doc = JSON.parse(raw.toString('utf8'));
      const value = [doc?.verdict, doc?.review?.verdict, doc?.result, doc?.status, doc?.state].find((v) => typeof v === 'string' && v.trim())
        ?? (typeof doc?.ok === 'boolean' ? (doc.ok ? 'passed' : 'failed') : null);
      if (!value) continue;
      const status = value.trim().slice(0, 40);
      return { status, source: token.slice(0, 200), sha256: crypto.createHash('sha256').update(raw).digest('hex'), failed: FAILED_STATUS.test(status) };
    } catch { /* not a readable record: try the next token */ }
  }
  return { status: 'claimed', source: null, failed: false };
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
