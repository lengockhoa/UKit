// V5-04 scheduling: heavy-job class, same-file write ownership, and the scheduling/resource evidence report.
//   classifyHeavy(text) -> 'test-suite'|'release-verify'|'build'|'bench'|null   (command-shaped text only)
//   declaredFiles(input, text) -> string[]   explicit `files`/`target_files` field, else paths in a write-intent brief
//   isReadOnlyBrief(text) -> boolean          the brief forbids every write and orders none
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

// V5-04/05: a brief that forbids every write ("do not edit, create or delete any file", "change no files") owns no file and
// carries no destructive risk, whatever paths and verbs it mentions. Only a total ban counts: one limited to some files or
// a time ("any file outside src", "until the test fails"), or followed by a write order, is not a read-only brief.
const BAN_VERB = '(?:edit|modify|writ(?:e|ing)|creat(?:e|ing)|chang(?:e|ing)|delet(?:e|ing)|remov(?:e|ing)|touch|updat(?:e|ing)|renam(?:e|ing)|modifying|prun(?:e|ing)|tick(?:ing)?|(?:re)?classify(?:ing)?|mark(?:ing)?|mov(?:e|ing)|add(?:ing)?|fix(?:ing)?|commit(?:ting)?|stag(?:e|ing)|stash(?:ing)?)';
const TOTAL_BAN = new RegExp(`(?:\\b(?:do\\s+not|don['’]t|never|must\\s+not|without)\\s+(?:${BAN_VERB}(?:ing)?(?:\\s*,\\s*(?:or\\s+|and\\s+)?|\\s+or\\s+|\\s+and\\s+|\\s+))+(?:any\\s+(?:files?|code)|anything|files?)|\\b${BAN_VERB}\\s+(?:nothing|no\\s+(?:files?|code)))(?:\\s+in\\s+(?:the|this)\\s+(?:project|repo(?:sitory)?|codebase|worktree))?(?:\\s+or\\s+(?:the\\s+)?git\\s+state)?(?=\\s*(?:[.,;:!)(\\n—–]|-\\s|$))(?!\\s*[,(—–-]?\\s*(?:except|other\\s+than|apart|but|unless|until|before|outside|then)\\b)[^.\\n;]*(?:\\.(?=\\w)[^.\\n;]*)*`, 'gi');
// The verb is looked for first and what stands before it second: matched left to right, a long run of dots or blank lines was
// re-read from every one of its own characters.
const WRITE_ORDER = /(?=(?:edit|modify|write|implement|fix|repair|update|refactor|create|change|patch|rewrite|rename|delete|remove|apply|add|append|insert|extend|replace|move|generate|convert|migrate|save)\s+(?!nothing\b|no\b)\S)(?<=(?:^|[\n.;:,!]|\b(?:then|and|please|must|should|you\s+to|is\s+to)\s)[-*\d.)\s]*)/i;
// "do not create files" alone still allows editing the ones that exist, so it bans nothing here.
const BANS_EDIT = /\b(?:edit|modify|writ|chang|touch|updat)/i;
// A brief with a line that opens with "Read-only." says the same (a title and a [ukit-task ...] line may stand above it).
// The leading blanks stay on one line: every line is tried on its own, and `^\s*` re-read a run of blank lines from each.
const READ_ONLY_OPENING = /^[^\S\n\r\u2028\u2029]*(?:\[[^\]\n]*\]\s*)?read[- ]only\s*[.,;:]/im;
export function withoutWriteBan(text = '') { return String(text).replace(TOTAL_BAN, (m) => (BANS_EDIT.test(m) ? ' ' : m)); }
export function isReadOnlyBrief(text = '') {
  const rest = withoutWriteBan(text);
  return (rest !== String(text) || READ_ONLY_OPENING.test(rest)) && !WRITE_ORDER.test(rest);
}

const WRITE_INTENT = /\b(?:edit|modify|write|implement|fix|repair|update|refactor|create|change|patch|rewrite|rename)\b/i;
const PATH_RE = /(?:^|[\s"'`(\[])((?:\.{0,2}\/)?(?:[\w@.-]+\/)+[\w@.-]+\.[A-Za-z0-9]{1,6})(?=$|[\s"'`)\],:;]|[.!?](?:\s|$))/g;
// A verb inside "don't modify it" is a ban, not an intent to write; "don't edit anything except src/a.js" still names one.
const BANNED_WRITE = new RegExp(`\\b(?:do\\s+not|don['’]t|never|must\\s+not|without)\\s+${BAN_VERB}\\b(?!(?:[^.;\\n]|\\.(?=\\w))*\\b(?:except|other\\s+than|outside|beyond|besides|but|only|until|unless|before)\\b)(?:[^.;\\n]|\\.(?=\\w))*`, 'gi');
// Generated files are owned like written ones ("rebuild dist/bundle.js"). Shared project metadata sits at the root, so it has no folder in its name. It is a write target only as the direct object
// of a write verb ("update package.json and yarn.lock"), never when it is just mentioned.
const ROOT_META = /(?<![\w./-])(?:package(?:-lock)?\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|tsconfig\.json|CHANGELOG\.md|Cargo\.(?:toml|lock)|go\.(?:mod|sum)|pyproject\.toml|(?:poetry|uv)\.lock|composer\.(?:json|lock)|Gemfile(?:\.lock)?)(?![\w/-]|\.\w)/g;
const WRITES_IT = /\b(?:edit|modify|write|fix|repair|update|refactor|create|change|patch|rewrite|bump|(?:re-?)?generate|re-?build)\s+(?:(?:the|and|both|root|shared|only)\s+|["'`]?[\w@./-]+\.[A-Za-z0-9]{1,6}["'`]?\s*,?\s*)*["'`]?$/i;
// Two writers told to read the same guide do not contend for it.
const GUIDE_FILE = /(?:^|\/)(?:SKILL|AGENTS|CLAUDE)\.md$/;
const READ_BEFORE = /\b(?:read|follow|load|see|consult|open)(?:\s+(?:the|first))*:?[\s"'`(\[]*$/i;
// A file the brief only points at ("per docs/spec.md", "require ./contract.js", "node test/m1.js") or forbids ("do not edit
// docs/spec.md") is not a write target. Naming the same file again as a target still counts.
const REFERENCE_BEFORE = /\b(?:per|against|according\s+to|(?:described|defined|specified|documented|listed)\s+(?:in|by)|requires?|imports?|match(?:es|ing)?(?:\s+the(?:\s+\w+)?\s+style\s+(?:of|in))?|node|run|see)(?:\s+the)?[\s"'`(\[]*$/i;
const FORBIDDEN_BEFORE = new RegExp(`\\b(?:(?:do\\s+not|don['’]t|never|must\\s+not|without)\\s+${BAN_VERB}|no\\s+(?:edits?|changes?)\\s+to)\\b(?:(?!\\b(?:except|outside|other\\s+than|apart|but|unless|until|before|then)\\b)[^;\\n:](?!\\.\\s))*$`, 'i');
// "Another agent is editing src/a.js at the same time: leave that alone", "npm test fails for an unrelated reason (src/b.js is missing)".
const ELSEWHERE_BEFORE = /\b(?:(?:another|an?\s+other|the\s+other|a\s+different|other)\s+(?:agent|worker|subagent|writer|session)s?\s+(?:is|are|was|will|has|have|owns?|handles?|edits?|writes?|creates?)\b|(?:fails?|failing)\s+for\s+an?\s+unrelated\s+reason\b)(?:(?!(?:,|\b(?:and|so|then|now|but|while|you)\b)[^.;:\n]*\b(?:edit|fix|update|create|change|write|implement|modify|rewrite)\b)[^.;:\n]|\.(?=\S))*$/i;
const pointedAt = (before) => REFERENCE_BEFORE.test(before.slice(-60)) || ELSEWHERE_BEFORE.test(before) || FORBIDDEN_BEFORE.test(before.slice(-240));
// "Scope: edit src/a.js only" or "Edit only src/a.js" bounds the write scope: any other file counts only when the brief also orders a write to it.
const FILE_NAME = '["\'`]?(?:\\.{0,2}\\/)?(?:[\\w@.-]+\\/)+[\\w@.-]+\\.[A-Za-z0-9]{1,6}["\'`]?';
const FILE_LIST = `${FILE_NAME}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+)${FILE_NAME})*`;
const ONLY_SCOPE = new RegExp(`(?=(?:edit|modify|create|change|write|update|fix)\\s)(?<=(?:^|[\\n.;:,]|\\b(?:then|and|please|must|should)\\s)[-*\\d.)\\s]*)(?:edit|modify|create|change|write|update|fix)\\s+(?:only\\s+${FILE_LIST}|${FILE_LIST}\\s+only\\b)(?!\\s+(?:if|when|where|once|after|before|until|as|to|for|in)\\b)`, 'i');
const normPath = (p) => String(p).trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+/g, '/').slice(0, 200);
export function declaredFiles(input = {}, text = '') {
  const explicit = [input.files, input.target_files, input.ukit_files].find((x) => Array.isArray(x) && x.length);
  let list = explicit ? explicit.filter((x) => typeof x === 'string') : [];
  if (!explicit && !isReadOnlyBrief(text)) {
    const intent = WRITE_INTENT.test(String(text).replace(BANNED_WRITE, ' ')); const ordered = (before) => { const verb = WRITES_IT.exec(before); return Boolean(verb) && !FORBIDDEN_BEFORE.test(before) && !/\b(?:not|n['’]t|never|without)\s+$/i.test(before.slice(0, verb.index)); };
    list = []; const s = String(text); let m; const bounded = ONLY_SCOPE.test(s);
    PATH_RE.lastIndex = 0;
    while ((m = PATH_RE.exec(s))) {
      const before = s.slice(Math.max(0, m.index - 240), m.index + 1);
      if (!intent || bounded) { if (ordered(s.slice(Math.max(0, m.index - 240), m.index + m[0].length - m[1].length))) list.push(m[1]); continue; }
      if (!pointedAt(before) && !(GUIDE_FILE.test(m[1]) && READ_BEFORE.test(before.slice(-31)))) list.push(m[1]);
    }
    for (const x of s.matchAll(ROOT_META)) { const before = s.slice(Math.max(0, x.index - 240), x.index); if (ordered(before)) list.push(x[0]); }
  }
  return [...new Set(list.map(normPath).filter(Boolean))].slice(0, 20);
}
// V5-04: a write target is owned per writable tree: two dispatches each running in their own claimed isolated worktree never
// contend for the same relative path; only dispatches sharing the same tree (the main tree = null) do.
export function fileConflict(files, running, isolated = null) {
  if (!files?.length) return null;
  for (const r of running) {
    if ((r.isolated || null) !== (isolated || null)) continue;
    const theirs = Array.isArray(r.files) ? r.files : [];
    const file = files.find((f) => theirs.includes(f));
    if (file) return { owner: r.toolUseId, file };
  }
  return null;
}

const DENY_REASONS = new Set(['over-cap', 'heavy-cap', 'file-conflict', 'owner-stop', 'route-blocked', 'memory-pressure']);
// A refusal for one of these ends by itself: the assignment is waiting, not rejected.
const WAIT_REASONS = new Set(['over-cap', 'heavy-cap', 'file-conflict', 'memory-pressure']);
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

// V5-04 section 22: the full evidence report. Everything is derived from recorded dispatch/dispatch.end events;
// a value the journal does not hold is the string 'UNKNOWN' (never estimated).
const UNK = 'UNKNOWN';
export function scheduleEvidence({ projectRoot, missionId } = {}) {
  const base = scheduleReport({ projectRoot, missionId });
  const evs = readEventsOfKinds(projectRoot, missionId, ['dispatch', 'dispatch.end', 'dispatch.async', 'goal.stop', 'goal.close']);
  const starts = new Map(); const ends = new Map(); const acked = new Set(); const stops = []; const closes = [];
  for (const e of evs) {
    const k = `${e.sessionKey}|${e.data.toolUseId}`;
    if (e.kind === 'dispatch' && !starts.has(k)) starts.set(k, e);
    else if (e.kind === 'dispatch.end' && !ends.has(k)) ends.set(k, e);
    else if (e.kind === 'dispatch.async') acked.add(k);
    else if (e.kind === 'goal.stop') stops.push(e);
    else if (e.kind === 'goal.close') closes.push(e);
  }
  // V5-04 #45: where each assignment is now. queued = refused for a condition that clears by itself and not started since (same
  // session, same assignment key); reserved = holds a slot, host launch not confirmed yet; cancelling = STOP asked, end not seen.
  const refused = (e) => WAIT_REASONS.has(ends.get(`${e.sessionKey}|${e.data.toolUseId}`)?.data.reason);
  const settled = (e) => DENY_REASONS.has(ends.get(`${e.sessionKey}|${e.data.toolUseId}`)?.data.reason);
  const after = (list, s, ts) => list.some((e) => e.sessionKey === s.sessionKey && e.data.goalId === s.data.goalId && e.ts >= ts);
  const placeOf = (s, end, startMs) => {
    if (end && refused(s)) {
      const next = s.data.key ? [...starts.values()].find((e) => e.sessionKey === s.sessionKey && e.data.key === s.data.key && e.seq > s.seq && !settled(e)) : null;
      const queuedMs = next ? Math.max(0, (Number(next.data.startedAt) || next.ts) - startMs) : UNK;
      return next ? { state: 'terminal', admittedAs: next.data.toolUseId, queuedMs } : after(closes, s, startMs) ? { state: 'terminal' } : { state: 'queued' };
    }
    if (end) return { state: 'terminal' };
    if (after(stops, s, startMs)) return { state: 'cancelling' };
    return { state: s.data.background && !acked.has(`${s.sessionKey}|${s.data.toolUseId}`) ? 'reserved' : 'active' };
  };
  const rows = []; const marks = [];
  for (const [k, s] of starts) {
    const d = s.data; const end = ends.get(k);
    const startMs = Number(d.startedAt) || s.ts;
    const denied = end && DENY_REASONS.has(end.data.reason) ? end.data.reason : null;
    rows.push({
      toolUseId: d.toolUseId,
      lane: d.lane ?? UNK, tier: d.tier ?? UNK, host: d.host ?? UNK,
      // V5-02 #45: the master requirement map reaches scheduling through the task a dispatch is bound to.
      taskId: d.taskId ?? null, taskRevision: d.taskRevision ?? null,
      heavy: d.heavy ? d.heavy : false,
      resources: d.resources ?? UNK,
      declaredFiles: Array.isArray(d.files) ? d.files : [],
      background: Boolean(d.background),
      startedAt: startMs,
      endedAt: end ? end.ts : UNK,
      durationMs: end ? Math.max(0, end.ts - startMs) : UNK,
      ...placeOf(s, end, startMs),
      outcome: denied ? 'denied' : end ? (end.data.status || UNK) : 'running-or-unrecorded-end',
      denial: denied ? { reason: denied, owner: end.data.owner ?? null, file: end.data.file ?? null, ...(Number.isFinite(end.data.availableMb) ? { availableMb: end.data.availableMb, criticalFreeMb: end.data.criticalFreeMb } : {}) } : null,
    });
    if (!denied) { marks.push([startMs, 1, d.resources ?? UNK]); if (end) marks.push([end.ts, -1]); }
  }
  rows.sort((a, b) => a.startedAt - b.startedAt);
  marks.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  // Idle gaps: spans with zero admitted dispatches running between the first admitted start and the last known end.
  // A dispatch with no recorded end counts as still running, so no idle gap is reported after its start.
  const idleGaps = []; let cur = 0; let idleSince = null; let peakAt = null; let peak = 0; let peakResources = UNK;
  for (const [t, d, res] of marks) {
    if (d === -1 && cur === 1) idleSince = t;
    if (d === 1 && cur === 0 && idleSince !== null) { if (t > idleSince) idleGaps.push({ fromTs: idleSince, toTs: t, ms: t - idleSince }); idleSince = null; }
    cur += d;
    if (cur > peak) { peak = cur; peakAt = t; peakResources = res; }
  }
  const unknown = [];
  if (rows.some((r) => r.lane === UNK)) unknown.push('lane (not recorded on some dispatches)');
  if (rows.some((r) => r.tier === UNK)) unknown.push('tier (not recorded on some dispatches)');
  if (rows.some((r) => r.host === UNK)) unknown.push('host (not recorded on some dispatches)');
  if (rows.some((r) => r.endedAt === UNK)) unknown.push('end time (dispatch still running or end never recorded)');
  const lastOf = (f) => { for (const s of [...starts.values()].reverse()) if (Number.isFinite(s.data[f])) return s.data[f]; return UNK; };
  const caps = { dispatchCap: lastOf('cap'), heavyJobCap: lastOf('heavyCap') };
  if (caps.dispatchCap === UNK || caps.heavyJobCap === UNK) unknown.push('heavyJobCap and dispatch cap values in force (not recorded in the journal)');
  const states = { queued: 0, reserved: 0, active: 0, cancelling: 0, terminal: 0 };
  for (const r of rows) states[r.state] += 1;
  return {
    ...base,
    states,
    schema: 'ukit.schedule-evidence.v1',
    dispatchRows: rows,
    caps,
    peak: { concurrency: peak, at: peakAt ?? UNK, resources: peakResources },
    heavyCapHits: rows.filter((r) => r.denial?.reason === 'heavy-cap').map((r) => ({ toolUseId: r.toolUseId, heavy: r.heavy, owner: r.denial.owner })),
    sameFileConflictsDenied: rows.filter((r) => r.denial?.reason === 'file-conflict').map((r) => ({ toolUseId: r.toolUseId, file: r.denial.file, owner: r.denial.owner })),
    queueWaits: base.waits.samples ? base.waits : { samples: 0, totalMs: UNK, maxMs: UNK, items: [] },
    idleGaps,
    unknown,
  };
}
