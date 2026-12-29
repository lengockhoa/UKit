// review.mjs — visual review ledger + bounded critique loop. "Visually reviewed" is only ever claimed
// after a named reviewer inspected screenshots that exist in that run's evidence.
import fs from 'node:fs';
import path from 'node:path';
import { readEvidence, writeEvidence, findingKey, uncheckedViewports } from './evidence.mjs';

export const MAX_CYCLES = { light: 1, standard: 2, deep: 3 };

export const PERSPECTIVE_KEYS = ['firstImpression', 'hierarchy', 'color', 'spacing', 'typography', 'alignment', 'information', 'workflow', 'engineering', 'performance'];
/** Returns an error string, or null when `p` is a plain object of known keys with string values. */
export function validatePerspectives(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return '--perspectives must be a JSON object file';
  const bad = Object.keys(p).filter((k) => !PERSPECTIVE_KEYS.includes(k));
  if (bad.length) return `unknown perspective key(s): ${bad.join(', ')} (allowed: ${PERSPECTIVE_KEYS.join(', ')})`;
  const nonStr = Object.entries(p).filter(([, v]) => typeof v !== 'string').map(([k]) => k);
  return nonStr.length ? `perspective values must be strings: ${nonStr.join(', ')}` : null;
}

export function recordReview(root, runId, { reviewer, screenshots = [], verdict, notes = '', findings = [], perspectives = null } = {}) {
  const ev = readEvidence(root, runId);
  if (!ev) return { ok: false, reason: `run not found: ${runId}` };
  if (!reviewer || !String(reviewer).trim()) return { ok: false, reason: 'reviewer identity is required' };
  if (!screenshots.length) return { ok: false, reason: 'name at least one screenshot that was inspected' };
  if (perspectives) { const pe = validatePerspectives(perspectives); if (pe) return { ok: false, reason: pe }; }
  const known = new Map(ev.screenshots.map((s) => [path.resolve(root, s.path), s.path]));
  const resolved = [];
  for (const sp of screenshots) {
    const abs = path.resolve(root, sp); const rel = known.get(abs) ?? [...known.entries()].find(([k]) => path.basename(k) === sp)?.[0];
    const a = known.has(abs) ? abs : rel;
    if (!a || !fs.existsSync(a)) return { ok: false, reason: `screenshot is not part of run ${runId} evidence: ${sp}` };
    resolved.push(known.get(a));
  }
  const subj = findings.map((f, i) => ({ id: f.id ?? `review-${Date.now().toString(36)}-${i}`, kind: f.kind === 'objective' ? 'objective' : 'subjective', severity: f.severity ?? 'warn', rule: f.rule ?? 'visual-review', selector: f.selector ?? null, viewport: f.viewport ?? null, detail: String(f.detail ?? f.text ?? '').slice(0, 400), source: 'visual-review' }));
  ev.findings.push(...subj);
  const vi = ev.visualInspection ?? { reviewed: [] };
  const reviewed = new Set([...(vi.reviewed ?? []), ...resolved]);
  ev.visualInspection = { status: 'reviewed', reviewedBy: String(reviewer).trim(), verdict: verdict ?? null, notes: String(notes).slice(0, 1000), ...(perspectives ? { perspectives: Object.fromEntries(Object.entries(perspectives).map(([k, v]) => [k, v.slice(0, 400)])) } : {}), reviewed: [...reviewed], allScreenshotsReviewed: ev.screenshots.every((s) => reviewed.has(s.path)), at: new Date().toISOString() };
  writeEvidence(root, runId, ev);
  return { ok: true, status: 'reviewed', reviewed: [...reviewed], added: subj.length, allScreenshotsReviewed: ev.visualInspection.allScreenshotsReviewed };
}

/** Decide whether another fix+verify cycle is worthwhile, from the ordered list of runs. */
export function critiquePlan(root, { depth = 'standard', runs = [] } = {}) {
  const max = MAX_CYCLES[depth] ?? MAX_CYCLES.standard;
  const evs = runs.map((id) => ({ id, ev: readEvidence(root, id) }));
  const missing = evs.filter((e) => !e.ev).map((e) => e.id);
  const have = evs.filter((e) => e.ev);
  if (!have.length) return { cycle: 0, maxCycles: max, continue: false, reason: missing.length ? `runs not found: ${missing.join(', ')}` : 'no verification run yet — run `verify` first', openObjective: [], subjective: [] };
  const last = have[have.length - 1].ev; const cycle = have.length;
  const objective = (e) => e.findings.filter((f) => f.kind === 'objective' && f.severity === 'error');
  const open = objective(last); const subjective = last.findings.filter((f) => f.kind === 'subjective');
  const base = { cycle, maxCycles: max, openObjective: open, subjective, ...(missing.length ? { missingRuns: missing } : {}) };
  const unchecked = uncheckedViewports(last);
  if (!open.length && unchecked.length) return { ...base, continue: false, reason: `the last run did not check ${unchecked.join(', ')}; that is not a clean result: fix its limitations and run \`verify\` again` };
  if (!open.length) return { ...base, continue: false, reason: 'no open objective findings' + (subjective.length ? '; subjective notes never block' : '') };
  if (cycle >= max) return { ...base, continue: false, reason: `cycle cap reached (${max} for ${depth}); remaining objective findings are reported, not looped` };
  if (cycle === 1) return { ...base, continue: true, reason: `${open.length} open objective finding(s); fix and verify again` };
  const prev = objective(have[have.length - 2].ev); const k = (f) => findingKey(f); const prevKeys = new Set(prev.map(k)); const curKeys = new Set(open.map(k));
  const same = prevKeys.size === curKeys.size && [...curKeys].every((x) => prevKeys.has(x));
  if (same) return { ...base, continue: false, reason: 'no material improvement: same objective set twice' };
  if (open.length < prev.length) return { ...base, continue: true, reason: `objective findings reduced ${prev.length} -> ${open.length}; one more cycle` };
  const added = open.filter((f) => !prevKeys.has(k(f)));
  if (added.length) return { ...base, continue: true, reason: `${added.length} new objective finding(s) with new evidence` };
  return { ...base, continue: false, reason: 'no material improvement' };
}
