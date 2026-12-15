// Pure post-update hygiene checkers for the e2e harnesses (V5-16 #346). No side effects besides reads.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

const readText = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
const readJson = (p) => { const t = readText(p); if (t == null) return null; try { return JSON.parse(t); } catch { return null; } };
const norm = (p) => String(p ?? '').replace(/\\/g, '/').replace(/^\.\//, '');

/** Every hook registration under a Claude-style `hooks` object: { [event]: [{ matcher?, hooks: [{ command }] }] }. */
function collectRegistrations(hooks, file, out) {
  if (!hooks || typeof hooks !== 'object') return;
  for (const [event, groups] of Object.entries(hooks)) {
    if (!Array.isArray(groups)) continue;
    groups.forEach((group, gi) => {
      if (typeof group === 'string') { out.push({ file, event, matcher: '', command: group }); return; }
      const inner = Array.isArray(group?.hooks) ? group.hooks : [group];
      const matcher = typeof group?.matcher === 'string' ? group.matcher : `#group${gi}`;
      for (const h of inner) {
        const command = typeof h === 'string' ? h : (h?.command ?? h?.path ?? h?.script);
        if (typeof command === 'string' && command.trim()) {
          // groups without a matcher all share one scope per event (they all fire), so key them together
          out.push({ file, event, matcher: typeof group?.matcher === 'string' ? matcher : '', command: command.trim() });
        }
      }
    });
  }
}

/**
 * Report any command registered more than once for the same event + matcher within one engine.
 * Scans .claude/settings(.local).json, .codex/settings(.local).json (`hooks`) and .omp/config.yml (`hooks`).
 * settings.json and settings.local.json of one engine are merged by the host, so the same command in
 * both fires twice and counts as a duplicate (reported under `file` = the second file, `files` = all).
 * The same command under two DIFFERENT matchers is a legitimate registration, not a duplicate.
 */
export function findDuplicateHooks(projectDir) {
  const regs = [];
  for (const rel of ['.claude/settings.json', '.claude/settings.local.json', '.codex/settings.json', '.codex/settings.local.json']) {
    collectRegistrations(readJson(path.join(projectDir, rel))?.hooks, rel, regs);
  }
  const ompText = readText(path.join(projectDir, '.omp', 'config.yml'));
  if (ompText) {
    let cfg = null;
    try { cfg = YAML.parse(ompText); } catch { cfg = null; }
    if (cfg?.hooks && !Array.isArray(cfg.hooks)) collectRegistrations(cfg.hooks, '.omp/config.yml', regs);
    else if (Array.isArray(cfg?.hooks)) collectRegistrations({ hooks: cfg.hooks }, '.omp/config.yml', regs);
  }
  const engineOf = (file) => file.split('/')[0]; // .claude | .codex | .omp
  const seen = new Map();
  const dups = [];
  for (const r of regs) {
    const key = JSON.stringify([engineOf(r.file), r.event, r.matcher, r.command]);
    const s = seen.get(key) ?? { count: 0, files: [] };
    s.count += 1;
    if (!s.files.includes(r.file)) s.files.push(r.file);
    seen.set(key, s);
    if (s.count === 2) dups.push({ key, file: r.file, event: r.event, matcher: r.matcher, command: r.command });
  }
  return dups.map(({ key, ...d }) => ({ ...d, count: seen.get(key).count, files: seen.get(key).files }));
}

const entriesOf = (manifest) => (Array.isArray(manifest?.files) ? manifest.files : [])
  .map((e) => (typeof e === 'string' ? { p: norm(e) } : { p: norm(e?.p), h: e?.h, t: e?.t }))
  .filter((e) => e.p);

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/**
 * Managed paths in `beforeManifest` but not `afterManifest` (= retired by the update) must be gone from disk.
 * Allowed leftovers:
 *  - paths listed in `kept` (the installer's keptModified report),
 *  - regular files whose current bytes differ from the hash UKit recorded (owner-modified, kept by design),
 *  - tombstoned paths with no recorded hash (`unverifiable`: the retirement was intentional and UKit cannot
 *    tell its own bytes from owner bytes; counted, never silently passed as checked).
 * A tombstone does NOT excuse a leftover: a tombstoned path still holding the exact bytes UKit recorded is
 * stale (the installer tombstones every retired path, so skipping tombstones would make this check vacuous).
 * Returns { stale, retired, removed, ownerModified, kept, unverifiable } — lists of paths.
 */
export function checkStaleManagedFiles(projectDir, beforeManifest, afterManifest, { kept = [] } = {}) {
  const after = new Set(entriesOf(afterManifest).map((e) => e.p));
  const keptSet = new Set(kept.map(norm));
  const tombHash = new Map((Array.isArray(afterManifest?.tombstones) ? afterManifest.tombstones : [])
    .filter((t) => t?.p).map((t) => [norm(t.p), typeof t.h === 'string' ? t.h : null]));
  const r = { stale: [], retired: [], removed: [], ownerModified: [], kept: [], unverifiable: [] };
  for (const e of entriesOf(beforeManifest)) {
    if (after.has(e.p)) continue;
    r.retired.push(e.p);
    if (keptSet.has(e.p)) { r.kept.push(e.p); continue; }
    const abs = path.join(projectDir, e.p);
    let st;
    try { st = fs.lstatSync(abs); } catch { r.removed.push(e.p); continue; }
    if (st.isDirectory() && !st.isSymbolicLink()) { r.removed.push(e.p); continue; } // directories are not recorded as content
    const recorded = typeof e.h === 'string' ? e.h : (tombHash.get(e.p) ?? null);
    if (st.isFile() && recorded) {
      let cur = null;
      try { cur = sha256(abs); } catch { cur = null; }
      if (cur !== recorded) { r.ownerModified.push(e.p); continue; }
      r.stale.push(e.p);
      continue;
    }
    if (tombHash.has(e.p)) { r.unverifiable.push(e.p); continue; }
    r.stale.push(e.p);
  }
  return r;
}

/** Paths a supported update failed to retire (see checkStaleManagedFiles). */
export function findStaleManagedFiles(projectDir, beforeManifest, afterManifest, opts = {}) {
  return checkStaleManagedFiles(projectDir, beforeManifest, afterManifest, opts).stale;
}

/** The install manifest of a project (first location that exists), or null. */
export function readInstallManifest(projectDir) {
  for (const rel of ['.claude/ukit/.ukit/install.json', '.ukit/install.json', '.ukit/storage/install.json']) {
    const j = readJson(path.join(projectDir, rel));
    if (j) return j;
  }
  return null;
}
