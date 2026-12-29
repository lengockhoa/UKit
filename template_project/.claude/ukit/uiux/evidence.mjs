// evidence.mjs — storage layout + baseline comparison for verification runs (.ukit/storage/uiux/evidence/<runId>/).
import fs from 'node:fs';
import path from 'node:path';

export const uiuxDir = (root) => path.join(root, '.ukit', 'storage', 'uiux');
export const evidenceDir = (root, runId) => path.join(uiuxDir(root), 'evidence', runId);
const validId = (id) => /^[A-Za-z0-9._-]+$/.test(String(id ?? '')) && !String(id).includes('..');

export function readEvidence(root, runId) {
  if (!validId(runId)) return null;
  try { return JSON.parse(fs.readFileSync(path.join(evidenceDir(root, runId), 'evidence.json'), 'utf8')); } catch { return null; }
}
export function writeEvidence(root, runId, ev) {
  const dir = evidenceDir(root, runId); fs.mkdirSync(dir, { recursive: true });
  const f = path.join(dir, 'evidence.json'); const t = `${f}.${process.pid}.tmp`;
  fs.writeFileSync(t, `${JSON.stringify(ev, null, 1)}\n`); fs.renameSync(t, f);
}
export function listRuns(root) {
  const d = path.join(uiuxDir(root), 'evidence');
  try { return fs.readdirSync(d).filter((n) => fs.existsSync(path.join(d, n, 'evidence.json'))).sort(); } catch { return []; }
}
export const findingKey = (f) => `${f.rule}|${f.selector ?? ''}|${f.viewport ?? ''}`;

/** Viewports a run asked for but never audited (no browser, server down, deadline): it knows nothing about their findings. */
export const uncheckedViewports = (ev) => (ev.viewports ?? []).map((v) => v.name).filter((n) => ev.perViewport && !ev.perViewport.some((v) => v.viewport === n));

/** Compare a run to a baseline run: findings fixed/new/persisting + per-screenshot change. */
export function compareRuns(root, baselineId, current) {
  const base = readEvidence(root, baselineId);
  if (!base) return { baseline: baselineId, error: 'baseline run not found' };
  const bk = new Map(base.findings.map((f) => [findingKey(f), f])); const ck = new Map(current.findings.map((f) => [findingKey(f), f]));
  const shots = []; const audited = current.perViewport && new Set(current.perViewport.map((v) => v.viewport));
  const gone = [...bk.keys()].filter((k) => !ck.has(k)).map((k) => bk.get(k)); const checked = (f) => !audited || !f.viewport || audited.has(f.viewport);
  for (const s of current.screenshots) {
    const old = base.screenshots.find((b) => path.basename(b.path).replace(/^.*?-/, '') === path.basename(s.path).replace(/^.*?-/, '') && b.viewport === s.viewport) ?? base.screenshots.find((b) => b.viewport === s.viewport);
    if (!old) { shots.push({ viewport: s.viewport, status: 'new' }); continue; }
    let ratio = null;
    if (old.sha256 !== s.sha256 && old.bytes === s.bytes) {
      try { const a = fs.readFileSync(path.resolve(root, old.path)); const b = fs.readFileSync(path.resolve(root, s.path)); let d = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++; ratio = Math.round((d / a.length) * 1e4) / 1e4; } catch { /* ignore */ }
    }
    shots.push({ viewport: s.viewport, status: old.sha256 === s.sha256 ? 'same' : 'changed', bytesDelta: s.bytes - old.bytes, byteDiffRatio: ratio });
  }
  return {
    baseline: baselineId,
    fixed: gone.filter(checked),
    notChecked: gone.filter((f) => !checked(f)),
    new: [...ck.keys()].filter((k) => !bk.has(k)).map((k) => ck.get(k)),
    persisting: [...ck.keys()].filter((k) => bk.has(k)).map((k) => ck.get(k)),
    screenshots: shots,
  };
}
