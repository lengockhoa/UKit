// V5-04 scheduling: heavy-job class, same-file write ownership, and the scheduling/resource evidence report.
//   classifyHeavy(text) -> 'test-suite'|'release-verify'|'build'|'bench'|null   (command-shaped text only)
//   declaredFiles(input, text) -> string[]   explicit `files`/`target_files` field, else paths in a write-intent brief
//   fileConflict(files, running) -> {owner, file}|null
//   resolveHeavyCap(config) -> int >= 1      orchestration.heavyJobCap (default 1)
//   scheduleReport({projectRoot, missionId}) -> evidence derived only from recorded dispatch events
import { readEventsOfKinds } from './store.mjs';

const HEAVY = [
  ['release-verify', /\b(?:release[:\s-]verify|verify-release)\b/i],
  ['test-suite', /\b(?:full|whole|entire|complete)\s+(?:test\s+)?(?:suite|test\s+suite)\b|\btest-batches(?:\.mjs)?\s+run\b|\b(?:yarn|npm|pnpm)\s+(?:run\s+)?test(?:\s+--coverage)?\s*$|\bnpx\s+vitest\s+run\s*$/im],
  ['build', /\b(?:yarn|npm|pnpm)\s+(?:run\s+)?build\b|\b(?:full|production|clean)\s+build\b/i],
  ['bench', /\b(?:yarn|npm|pnpm)\s+(?:run\s+)?bench\w*\b|\bbenchmark\s+(?:suite|run)\b|\brun\s+(?:the\s+)?benchmarks?\b/i],
];
export function classifyHeavy(text) {
  const s = String(text ?? '');
  for (const [name, re] of HEAVY) if (re.test(s)) return name;
  return null;
}
export function resolveHeavyCap(config = null) {
  const n = Math.floor(Number(config?.orchestration?.heavyJobCap));
  return Number.isFinite(n) && n >= 1 ? Math.min(8, n) : 1;
}

const WRITE_INTENT = /\b(?:edit|modify|write|implement|fix|update|refactor|create|change|patch|rewrite|rename)\b/i;
const PATH_RE = /(?:^|[\s"'`(\[])((?:\.{0,2}\/)?(?:[\w@.-]+\/)+[\w@.-]+\.[A-Za-z0-9]{1,6})(?=$|[\s"'`)\],:;])/g;
const normPath = (p) => String(p).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/').slice(0, 200);
export function declaredFiles(input = {}, text = '') {
  const explicit = [input.files, input.target_files, input.ukit_files].find((x) => Array.isArray(x) && x.length);
  let list = explicit ? explicit.filter((x) => typeof x === 'string') : [];
  if (!explicit && WRITE_INTENT.test(String(text))) {
    list = []; const s = String(text); let m;
    PATH_RE.lastIndex = 0;
    while ((m = PATH_RE.exec(s))) list.push(m[1]);
  }
  return [...new Set(list.map(normPath).filter(Boolean))].slice(0, 20);
}
export function fileConflict(files, running) {
  if (!files?.length) return null;
  for (const r of running) {
    const theirs = Array.isArray(r.files) ? r.files : [];
    const file = files.find((f) => theirs.includes(f));
    if (file) return { owner: r.toolUseId, file };
  }
  return null;
}

const DENY_REASONS = new Set(['over-cap', 'heavy-cap', 'file-conflict', 'owner-stop', 'route-blocked']);
export function scheduleReport({ projectRoot, missionId } = {}) {
  const evs = readEventsOfKinds(projectRoot, missionId, ['dispatch', 'dispatch.end']);
  const starts = new Map(); const ends = new Map();
  for (const e of evs) {
    const k = `${e.sessionKey}|${e.data.toolUseId}`;
    if (e.kind === 'dispatch' && !starts.has(k)) starts.set(k, e);
    else if (e.kind === 'dispatch.end' && !ends.has(k)) ends.set(k, e);
  }
  const rep = { missionId, dispatches: 0, admitted: 0, denied: { total: 0, byReason: {} }, peakConcurrency: 0, heavy: { admitted: 0, denied: 0, byClass: {} }, fileConflicts: { denied: 0, items: [] }, waits: { samples: 0, totalMs: 0, maxMs: 0, items: [] } };
  const marks = [];
  for (const [k, s] of starts) {
    rep.dispatches += 1;
    const t0 = Number(s.data.startedAt) || s.ts; const end = ends.get(k);
    const why = end && DENY_REASONS.has(end.data.reason) ? end.data.reason : null;
    if (s.data.heavy) { if (why === 'heavy-cap') rep.heavy.denied += 1; else if (!why) { rep.heavy.admitted += 1; rep.heavy.byClass[s.data.heavy] = (rep.heavy.byClass[s.data.heavy] || 0) + 1; } }
    if (why) {
      rep.denied.total += 1; rep.denied.byReason[why] = (rep.denied.byReason[why] || 0) + 1;
      if (why === 'file-conflict') { rep.fileConflicts.denied += 1; rep.fileConflicts.items.push({ toolUseId: s.data.toolUseId, owner: end.data.owner || null, file: end.data.file || null }); }
      const owner = end.data.owner && ends.get(`${s.sessionKey}|${end.data.owner}`);
      if (owner && !DENY_REASONS.has(owner.data.reason) && owner.ts >= end.ts) {
        const ms = owner.ts - end.ts; rep.waits.samples += 1; rep.waits.totalMs += ms; rep.waits.maxMs = Math.max(rep.waits.maxMs, ms);
        rep.waits.items.push({ toolUseId: s.data.toolUseId, owner: end.data.owner, reason: why, waitMs: ms });
      }
      continue;
    }
    rep.admitted += 1;
    marks.push([t0, 1]); if (end) marks.push([end.ts, -1]);
  }
  marks.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0; for (const [, d] of marks) { cur += d; if (cur > rep.peakConcurrency) rep.peakConcurrency = cur; }
  return rep;
}
