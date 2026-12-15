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
 * Report any command registered more than once for the same event + matcher (same file).
 * Scans .claude/settings(.local).json, .codex/settings(.local).json (`hooks`) and .omp/config.yml (`hooks`).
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
  const seen = new Map();
  const dups = [];
  for (const r of regs) {
    const key = JSON.stringify([r.file, r.event, r.matcher, r.command]);
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n === 2) dups.push({ file: r.file, event: r.event, matcher: r.matcher, command: r.command });
  }
  return dups.map((d) => ({ ...d, count: seen.get(JSON.stringify([d.file, d.event, d.matcher, d.command])) }));
}

const entriesOf = (manifest) => (Array.isArray(manifest?.files) ? manifest.files : [])
  .map((e) => (typeof e === 'string' ? { p: norm(e) } : { p: norm(e?.p), h: e?.h, t: e?.t }))
  .filter((e) => e.p);

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/**
 * Managed paths in `beforeManifest` but not `afterManifest` must be gone from disk. Allowed leftovers:
 *  - paths listed in `kept` (the installer's keptModified report),
 *  - regular files whose current bytes differ from the hash UKit recorded (owner-modified, kept by design),
 *  - tombstoned paths (retired; whatever sits there is owner content).
 * Everything else still on disk is a stale file the update failed to retire.
 */
export function findStaleManagedFiles(projectDir, beforeManifest, afterManifest, { kept = [] } = {}) {
  const after = new Set(entriesOf(afterManifest).map((e) => e.p));
  const keptSet = new Set(kept.map(norm));
  const tomb = new Set((Array.isArray(afterManifest?.tombstones) ? afterManifest.tombstones : []).map((t) => norm(t?.p)));
  const stale = [];
  for (const e of entriesOf(beforeManifest)) {
    if (after.has(e.p) || keptSet.has(e.p) || tomb.has(e.p)) continue;
    const abs = path.join(projectDir, e.p);
    let st;
    try { st = fs.lstatSync(abs); } catch { continue; }
    if (st.isDirectory() && !st.isSymbolicLink()) continue; // directories are not recorded as content
    if (st.isFile() && typeof e.h === 'string') {
      try { if (sha256(abs) !== e.h) continue; } catch { continue; }
    }
    stale.push(e.p);
  }
  return stale;
}

/** The install manifest of a project (first location that exists), or null. */
export function readInstallManifest(projectDir) {
  for (const rel of ['.claude/ukit/.ukit/install.json', '.ukit/install.json', '.ukit/storage/install.json']) {
    const j = readJson(path.join(projectDir, rel));
    if (j) return j;
  }
  return null;
}
