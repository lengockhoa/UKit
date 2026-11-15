// observations.js (3.5.4) - observation records: consolidated notes backed by >= 2
// episodes. UKit's part is deterministic: validate evidence (validateObservation)
// and propose candidates from content-bearing episodes (proposeObservations,
// `ukit memory observe`). The running agent decides and writes through the
// mutateMemory gate; nothing here writes, and no hook calls the proposer.
import path from 'node:path';

import { readJsonIfExists } from '../fileOps.js';
import { buildRuntimePaths } from '../runtimePaths.js';
import { readRecordStore } from './recordStore.js';
import { observationEvidenceErrors } from './records.js';
import { ARCHIVE_FILE } from './episodeArchive.js';
import { stripPromptBoilerplate } from './episodes.js';

export const DEFAULT_MIN_SUPPORT = 3;
const MAX_CANDIDATES = 20;
const MAX_EPISODE_IDS = 8;
const FOLLOW_WINDOW = 3;

/** Ids of every episode in the live store and in the episodes archive. */
export async function loadEpisodeIdsFor(projectRoot) {
  const paths = buildRuntimePaths(projectRoot);
  const ids = new Set();
  const store = await readRecordStore(paths.memoryV2RecordsPath);
  for (const r of store.records) if (r.type === 'episode') ids.add(r.id);
  const archive = await readJsonIfExists(path.join(paths.memoryV2Dir, ARCHIVE_FILE)).catch(() => null);
  for (const r of Array.isArray(archive?.records) ? archive.records : []) if (r?.id) ids.add(r.id);
  return ids;
}

/**
 * validateObservation(record, { loadEpisodeIds }) -> { ok, errors }
 * loadEpisodeIds: async () => Set|Array of existing episode ids (store + archive).
 * Non-observation records pass. Fails closed when existence cannot be checked.
 */
export async function validateObservation(record, { loadEpisodeIds } = {}) {
  if (record?.type !== 'observation') return { ok: true, errors: [] };
  const errors = observationEvidenceErrors(record);
  if (errors.length > 0) return { ok: false, errors };
  if (typeof loadEpisodeIds !== 'function') return { ok: false, errors: ['cannot verify evidence: loadEpisodeIds missing'] };
  let known;
  try { known = new Set(await loadEpisodeIds()); } catch { return { ok: false, errors: ['cannot verify evidence: episode lookup failed'] }; }
  const missing = [...new Set(record.meta.evidence.episodes)].filter((id) => !known.has(id));
  if (missing.length > 0) return { ok: false, errors: [`evidence episodes not found in store or archive: ${missing.join(', ')}`] };
  return { ok: true, errors: [] };
}

/**
 * validateObservationEvidence(record, { projectRoot }) -> { ok, reason? }
 * Write-gate entry: validateObservation with the id lookup bound to the store + archive.
 */
export async function validateObservationEvidence(record, { projectRoot } = {}) {
  const res = await validateObservation(record, { loadEpisodeIds: () => loadEpisodeIdsFor(projectRoot) });
  return res.ok ? { ok: true } : { ok: false, reason: res.errors[0] };
}

const isContent =(r) => r?.type === 'episode' && Array.isArray(r.evidence) && r.meta?.verify
  && r.evidence.some((e) => e?.kind === 'file');
const filesOf = (r) => [...new Set(r.evidence.filter((e) => e?.kind === 'file').map((e) => e.locator))];
const stemOf = (p) => path.basename(p).replace(/\.(test|spec)\.[^.]+$/, '').replace(/\.[^.]+$/, '');
const isTest = (p) => /(^|\/)tests?\//.test(p) || /\.(test|spec)\./.test(p);
const stripMirror = (p) => p.replace(/^template_project\//, '');
const isMirror = (src, other) => src !== other && stripMirror(src) === stripMirror(other);
const isTestOf = (src, other) => !isTest(src) && isTest(other) && stemOf(src) === stemOf(other);

// Identity of the TASK behind an episode, so restarts count once. Priority: an explicit handoff
// task id (TASK-xxx) in the prompt or the written files; else the prompt after boilerplate strip.
// Older stored episodes may still carry the boilerplate, so the strip is applied here as well.
const TASK_ID_RE = /\bTASK-[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*\b/;
export function taskIdentity(ep) {
  const text = String(ep?.text ?? '');
  const prompt = (text.match(/^Task: (.*?)(?:\. Wrote: |$)/s) ?? [])[1] ?? '';
  const id = prompt.match(TASK_ID_RE)?.[0]
    ?? filesOf(ep).map((f) => f.match(/(?:^|\/)(TASK-[^/]*)\.md$/)?.[1]).find(Boolean);
  if (id) return `id:${id}`;
  const norm = stripPromptBoilerplate(prompt).toLowerCase().slice(0, 120);
  return norm ? `prompt:${norm}` : `ep:${ep?.id}`;
}

/** Content-bearing episodes, oldest first. */
export function contentEpisodes(records) {
  return (Array.isArray(records) ? records : []).filter(isContent)
    .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0));
}

const ids = (eps) => eps.slice(-MAX_EPISODE_IDS).map((e) => e.id);
const cand = (kind, key, files, text, eps) => {
  const episodes = [...new Set(ids(eps))];
  return { kind, key, files, text, support: eps.length, evidence: { episodes, count: episodes.length } };
};

// The ONE noise rule for co-write pairs: run bookkeeping (anything under docs/AI_HANDOFF/,
// or INDEX.md / RUN.md / TASK-*.md anywhere) is always written together by the handoff
// process itself, so a pair where BOTH files are bookkeeping says nothing about the code.
export const isBookkeeping = (f) => /^docs\/AI_HANDOFF\//.test(f) || /(^|\/)(INDEX\.md|RUN\.md|TASK-[^/]*\.md)$/.test(f);
// Living-status / log docs are touched by nearly every task; a pair with EITHER of them says
// nothing about the code. A hub file (in more than HUB_SHARE of all content episodes) co-occurs
// with everything for the same reason, so pairs involving it are dropped too.
export const isLivingStatusDoc = (f) => /^(docs\/(STATUS|WORKLOG|TASKS)\.md|CHANGELOG\.md)$/.test(f) || /^docs\/AI_HANDOFF\//.test(f);
export const HUB_SHARE = 0.3;
const HUB_MIN_EPISODES = 10; // below this the share is too noisy to call anything a hub

/**
 * proposeObservations(records, { minSupport }) -> candidates (pure).
 * kinds: co-write (file pair in >= N episodes), repeated-fail (file mostly in
 * failed-verify episodes), follow-up (mirror/test written later than its source).
 */
export function proposeObservations(records, { minSupport = DEFAULT_MIN_SUPPORT, existingKeys = new Set() } = {}) {
  const eps = contentEpisodes(records);
  const out = [];
  const byFile = new Map();
  const pairs = new Map();
  for (const ep of eps) {
    const files = filesOf(ep).sort();
    for (const f of files) {
      if (!byFile.has(f)) byFile.set(f, []);
      byFile.get(f).push(ep);
    }
    for (let i = 0; i < files.length; i += 1) {
      for (let j = i + 1; j < files.length; j += 1) {
        const k = `${files[i]}\u0000${files[j]}`;
        if (!pairs.has(k)) pairs.set(k, []);
        pairs.get(k).push(ep);
      }
    }
  }
  for (const [k, list] of pairs) {
    const [a, b] = k.split('\u0000');
    if (isBookkeeping(a) && isBookkeeping(b)) continue;
    if (isLivingStatusDoc(a) || isLivingStatusDoc(b)) continue;
    if (eps.length >= HUB_MIN_EPISODES
      && (byFile.get(a).length / eps.length > HUB_SHARE || byFile.get(b).length / eps.length > HUB_SHARE)) continue;
    const base = Math.min(byFile.get(a).length, byFile.get(b).length);
    if (list.length < minSupport || list.length / base < 0.5) continue;
    out.push(cand('co-write', `co-write:${a}|${b}`, [a, b],
      `Editing ${a} usually also touches ${b} (written together in ${list.length} episodes).`, list));
  }
  for (const [f, list] of byFile) {
    if (isBookkeeping(f) || isLivingStatusDoc(f)) continue;
    // Restarts of one task are ONE failure: count distinct tasks, keep one episode per task.
    const byTask = new Map();
    for (const e of list) {
      const t = taskIdentity(e);
      const slot = byTask.get(t) ?? { failed: null, any: e };
      if (e.meta.verify === 'fail') slot.failed = e;
      byTask.set(t, slot);
    }
    const failed = [...byTask.values()].filter((s) => s.failed).map((s) => s.failed);
    if (failed.length < minSupport || failed.length / byTask.size < 0.5) continue;
    out.push(cand('repeated-fail', `repeated-fail:${f}`, [f],
      `Tasks editing ${f} often end with a failed verify (${failed.length} of ${byTask.size} tasks).`, failed));
  }
  for (const src of byFile.keys()) {
    for (const other of byFile.keys()) {
      const kind = isMirror(src, other) ? 'mirror' : (isTestOf(src, other) ? 'test' : null);
      if (!kind) continue;
      const srcOnly = byFile.get(src).filter((e) => !filesOf(e).includes(other));
      const followed = srcOnly.filter((e) => {
        const at = eps.indexOf(e);
        return eps.slice(at + 1, at + 1 + FOLLOW_WINDOW).some((n) => filesOf(n).includes(other));
      });
      if (followed.length < minSupport) continue;
      out.push(cand('follow-up', `follow-up:${src}|${other}`, [src, other],
        `${other} (${kind} of ${src}) is usually edited in a later task after ${src} (${followed.length} times); update it in the same task.`, followed));
    }
  }
  return out.filter((c) => !existingKeys.has(c.key))
    .sort((x, y) => y.support - x.support || x.key.localeCompare(y.key)).slice(0, MAX_CANDIDATES);
}

/** `ukit memory observe [--json] [--min N]` - proposes only; never writes. */
export async function runObserve(projectRoot, rest = []) {
  const json = rest.includes('--json');
  const at = rest.indexOf('--min');
  const minSupport = at >= 0 && Number(rest[at + 1]) >= 2 ? Number(rest[at + 1]) : DEFAULT_MIN_SUPPORT;
  const store = await readRecordStore(buildRuntimePaths(projectRoot).memoryV2RecordsPath);
  const existingKeys = new Set(store.records.filter((r) => r.type === 'observation' && r.meta?.key).map((r) => r.meta.key));
  const content = contentEpisodes(store.records);
  const candidates = proposeObservations(store.records, { minSupport, existingKeys });
  if (json) {
    console.log(JSON.stringify({ episodes: content.length, minSupport, candidates }, null, 2));
    return { episodes: content.length, candidates };
  }
  console.log(`[UKit] observe: ${content.length} content-bearing episode(s), ${candidates.length} candidate(s) (min support ${minSupport})`);
  for (const c of candidates) {
    console.log(`- [${c.kind}] ${c.text}\n  evidence: ${c.evidence.count} episodes ${c.evidence.episodes.join(' ')}`);
  }
  if (candidates.length > 0) {
    console.log('Proposals only: write one through the memory write gate as type=observation with meta.evidence={episodes,count} and meta.key=<key>.');
  }
  return { episodes: content.length, candidates };
}
