// admission.js — walk a target before recon reads it: symlink escape, sensitive files, budgets,
// and a content digest (taken before and after the run to catch TOCTOU).
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_LIMITS = Object.freeze({ maxFiles: 20_000, maxBytes: 512 * 1024 * 1024, walkDeadlineMs: 30_000 });

const SENSITIVE = [/^\.env(\..*)?$/i, /\.pem$/i, /\.p12$/i, /\.pfx$/i, /^id_(rsa|dsa|ecdsa|ed25519)(?!.*\.pub$).*$/i, /^id_[a-z0-9_]+$/i, /^\.npmrc$/i, /^\.netrc$/i, /^credentials(\..*)?$/i];
export function isSensitiveName(name) {
  const lower = String(name);
  if (/\.pub$/i.test(lower)) return false;
  return SENSITIVE.some((re) => re.test(lower));
}

const inside = (root, p) => p === root || p.startsWith(root + path.sep);

async function hashFile(p) {
  const h = crypto.createHash('sha256');
  const fh = await fs.open(p, 'r');
  try {
    const buf = Buffer.allocUnsafe(1 << 20);
    for (;;) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, null);
      if (!bytesRead) break;
      h.update(buf.subarray(0, bytesRead));
    }
  } finally { await fh.close(); }
  return h.digest('hex');
}

/**
 * admitTarget(real, {limits, deadline}) -> {ok:true, kind, digest, files, bytes} | {ok:false, code, detail}
 * `real` is an already-realpath'd path. A directory or file; for `x.asar` a sibling
 * `x.asar.unpacked` is walked under the same rules.
 * `exclude` is a directory left out of the walk and the digest: the run's own storage.
 */
export async function admitTarget(real, { limits = {}, now = Date.now, exclude = null } = {}) {
  const lim = { ...DEFAULT_LIMITS, ...limits };
  const started = now();
  let st;
  try { st = await fs.lstat(real); } catch { return { ok: false, code: 'denied:not-found' }; }
  const lines = [];
  let files = 0;
  let bytes = 0;
  let verdict = null;

  const fileEntry = async (full, rel, root) => {
    if (isSensitiveName(path.basename(full))) return { ok: false, code: 'denied:sensitive-file', detail: rel };
    const fst = await fs.lstat(full);
    files += 1; bytes += fst.size;
    if (files > lim.maxFiles || bytes > lim.maxBytes) return { ok: false, code: 'budget-exceeded', detail: `${files} files / ${bytes} bytes` };
    lines.push(`${rel}\0${fst.size}\0${await hashFile(full)}`);
    return null;
  };

  async function walkDir(dir, rel, root) {
    for (const d of await fs.readdir(dir, { withFileTypes: true })) {
      if (now() - started > lim.walkDeadlineMs) return { ok: false, code: 'budget-exceeded', detail: 'walk deadline' };
      const full = path.join(dir, d.name);
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isSymbolicLink()) {
        let target;
        try { target = await fs.realpath(full); } catch { return { ok: false, code: 'denied:symlink-escape', detail: `${r} (dangling)` }; }
        if (!inside(root, target)) return { ok: false, code: 'denied:symlink-escape', detail: r };
        continue; // in-root links are not followed: their target is walked directly
      }
      if (d.isDirectory()) { if (full === exclude) continue; const v = await walkDir(full, r, root); if (v) return v; continue; }
      if (!d.isFile()) continue;
      const v = await fileEntry(full, r, root);
      if (v) return v;
    }
    return null;
  }

  try {
    if (st.isDirectory()) {
      verdict = await walkDir(real, '', real);
    } else if (st.isFile()) {
      verdict = await fileEntry(real, path.basename(real), path.dirname(real));
      const unpacked = `${real}.unpacked`;
      const unpackedSt = !verdict && /\.asar$/i.test(real) ? await fs.lstat(unpacked).catch(() => null) : null;
      if (unpackedSt?.isSymbolicLink()) return { ok: false, code: 'denied:symlink-escape', detail: '.asar.unpacked is a symlink' };
      if (unpackedSt?.isDirectory()) {
        const base = lines.length;
        verdict = await walkDir(unpacked, '.unpacked', unpacked);
        void base;
      }
    } else {
      return { ok: false, code: 'target-unsupported' };
    }
  } catch (e) {
    return { ok: false, code: 'denied:not-found', detail: e?.code };
  }
  if (verdict) return verdict;
  lines.sort();
  const digest = crypto.createHash('sha256').update(lines.join('\n')).digest('hex');
  return { ok: true, kind: st.isDirectory() ? 'directory' : /\.asar$/i.test(real) ? 'asar' : 'file', digest, files, bytes };
}
