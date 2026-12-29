// Mission prompt journal, Level A (WP1). Contract, for other workers:
//   recordPrompt({projectRoot, sessionKey, text, origin='user'|'system', engine, ownerStop, missionId?, ts?})
//       -> Promise<{ok, prompt, missionId, eventOk}>   never throws
//     1. redactText BEFORE anything is persisted; inline text capped at 32 KiB (truncated=true). A longer prompt's
//        full redacted text is kept beside the journal (<mid>/prompts/<promptId>.txt, fullRef + fullSha256) so a
//        long master survives intact; readPromptText returns it (verified by hash), else the inline text.
//        textSha256 is the sha256 of the ORIGINAL text (pre-redaction, pre-cap) so duplicates are detectable
//        without storing secrets.
//     2. lock-free fsync append to <mid>/journal*.jsonl (promptId claimed with O_EXCL) -- the prompt is on
//        disk even if the lock is busy.
//     3. then a `prompt` event (under lock, spooled to pending.jsonl on timeout).
//     The journal record is never rewritten; relation/extracted/links live in graph events (see graph.applyPrompt).
//     System prompts (origin:'system') are journaled but callers must not classify them.
//   getPrompt(projectRoot, missionId, promptId) -> record | null
//   listPrompts(projectRoot, missionId, {from, to, origin}={}) -> record[] sorted by numeric prompt order
//   readPromptText(projectRoot, missionId, recordOrId) -> {text, complete}  full redacted text when available
import { detectLanguage } from './language.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { redactText } from './redact.mjs';
import {
  appendEvent, appendJsonlSync, claimPromptId, ensureMission, missionDir, readJsonl, repairTornTail, withMissionLock,
} from './store.mjs';

export const PROMPT_TEXT_CAP = 32 * 1024;

const num = (id) => Number(String(id).replace(/\D/g, '')) || 0;

export async function recordPrompt(input = {}) {
  try {
    const { projectRoot, sessionKey = 'default', origin = 'user', engine = null, ownerStop = false } = input;
    const original = typeof input.text === 'string' ? input.text : '';
    const mid = input.missionId || ensureMission({ projectRoot, sessionKey })?.missionId;
    if (!mid) return { ok: false, reason: 'no-mission' };
    const { text: redacted, redactions } = redactText(original);
    const buf = Buffer.from(redacted, 'utf8');
    const truncated = buf.length > PROMPT_TEXT_CAP;
    let text = truncated ? buf.subarray(0, PROMPT_TEXT_CAP).toString('utf8').replace(/�+$/, '') : redacted;
    // V5-01 (345): a crash between the side-file write and the journal append leaves an orphan prompts/P-n.txt (no
    // journal record). A retry of the same text adopts that promptId instead of writing a duplicate P-(n+1).
    const orphan = truncated ? findOrphanSource(projectRoot, mid, buf) : null;
    const promptId = orphan || claimPromptId(projectRoot, mid);
    let full = null;
    if (truncated) {
      // Full redacted text, written before the journal record so a record never points at a missing file.
      const rel = path.join('prompts', `${promptId}.txt`);
      try {
        const file = path.join(missionDir(projectRoot, mid), rel);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.tmp`;
        const fd = fs.openSync(tmp, 'w', 0o600);
        try { fs.writeSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        fs.renameSync(tmp, file);
        full = { fullRef: rel.split(path.sep).join('/'), fullSha256: crypto.createHash('sha256').update(buf).digest('hex'), fullBytes: buf.length };
      } catch { full = null; }
    }
    const prompt = {
      v: 1, promptId, missionId: mid, seq: num(promptId), ts: input.ts || Date.now(), sessionKey, engine,
      ...(typeof input.sessionId === 'string' && input.sessionId ? { sessionIdHash: crypto.createHash('sha256').update(input.sessionId).digest('hex') } : {}),
      lang: detectLanguage(original).lang, text, textSha256: crypto.createHash('sha256').update(original).digest('hex'), truncated, ...(full || {}), redactions,
      origin: origin === 'system' ? 'system' : 'user', ownerStop: Boolean(ownerStop),
      ...(input.answers?.id ? { answers: { confirmationId: String(input.answers.id), kind: String(input.answers.kind || 'generic') } } : {}),
      ...(input.asked?.length ? { asked: input.asked.map(String) } : {}), // effects the question a bare "ok" answers was about
      ...(typeof input.masterFile === 'string' && input.masterFile ? { masterFile: input.masterFile.split(path.sep).join('/') } : {}),
    };
    const base = path.join(missionDir(projectRoot, mid), 'journal');
    // The cut is a read, then a truncate: without the lock it removes a prompt another process appends in between.
    const locked = await withMissionLock(projectRoot, mid, () => { repairTornTail(base); return appendJsonlSync(base, prompt); });
    // No lock in time: append without cutting (the append starts its own line).
    if (!(locked.ok ? locked.value : appendJsonlSync(base, prompt))) return { ok: false, reason: 'write' };
    const ev = await appendEvent(projectRoot, mid, {
      kind: 'prompt', dedupeKey: promptId, sessionKey, engine, ref: { promptId },
      data: { origin: prompt.origin, textSha256: prompt.textSha256 },
    });
    return { ok: true, prompt, missionId: mid, eventOk: Boolean(ev.ok) };
  } catch (e) { return { ok: false, reason: 'error', error: String(e?.message || e) }; }
}

/**
 * V5-15: the admitted master files of a mission. The newest capture of a file binds it by content hash: `bound` while the
 * file on disk is still that text, `changed` once it is not (what was admitted is no longer what the file says), `missing`
 * when it is gone (the journaled copy stays the admitted text).
 */
export function masterBindings(projectRoot, missionId, prompts = listPrompts(projectRoot, missionId)) {
  const newest = new Map();
  for (const p of prompts) if (p.masterFile) newest.set(p.masterFile, p);
  return [...newest.values()].map((p) => {
    let state = 'missing';
    try { state = crypto.createHash('sha256').update(fs.readFileSync(path.join(projectRoot, p.masterFile), 'utf8')).digest('hex') === p.textSha256 ? 'bound' : 'changed'; } catch { /* gone */ }
    return { file: p.masterFile, promptId: p.promptId, sha256: p.textSha256, state };
  });
}

function findOrphanSource(projectRoot, mid, buf) {
  try {
    const dir = path.join(missionDir(projectRoot, mid), 'prompts');
    const want = crypto.createHash('sha256').update(buf).digest('hex');
    const journaled = new Set(all(projectRoot, mid).map((p) => p.promptId));
    for (const f of fs.readdirSync(dir)) {
      const m = /^(P-\d+)\.txt$/.exec(f);
      if (!m || journaled.has(m[1])) continue;
      if (crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, f))).digest('hex') === want) return m[1];
    }
  } catch { /* no prompts dir yet */ }
  return null;
}

function all(projectRoot, mid) {
  const seen = new Set();
  return readJsonl(path.join(missionDir(projectRoot, mid), 'journal'))
    .filter((p) => p && p.promptId && !seen.has(p.promptId) && seen.add(p.promptId))
    .sort((a, b) => num(a.promptId) - num(b.promptId));
}

export function getPrompt(projectRoot, missionId, promptId) {
  try { return all(projectRoot, missionId).find((p) => p.promptId === promptId) || null; } catch { return null; }
}

export function listPrompts(projectRoot, missionId, { from, to, origin } = {}) {
  try {
    return all(projectRoot, missionId).filter((p) => (from == null || num(p.promptId) >= num(from))
      && (to == null || num(p.promptId) <= num(to)) && (!origin || p.origin === origin));
  } catch { return []; }
}

/**
 * V5-09: the requirement revision work is accepted under right now: the newest owner prompt and, when a master file was
 * admitted, that file with its content hash. A worker or job records it at its start, so a late result shows what it was for.
 */
export function acceptedRevision(projectRoot, missionId, prompts = listPrompts(projectRoot, missionId)) {
  const mine = prompts.filter((p) => p.origin === 'user'); const last = mine.at(-1); if (!last) return null;
  const m = mine.filter((p) => p.masterFile).at(-1);
  return { prompt: last.promptId, ...(m ? { master: { file: m.masterFile, promptId: m.promptId, sha256: m.textSha256 } } : {}) };
}
/** Was this work started under another master text than the one accepted now? */
export const masterMoved = (then, now) => Boolean(then && (then.master?.sha256 ?? null) !== (now?.master?.sha256 ?? null));

// Full redacted prompt text: the side file when the record has one and its hash matches, otherwise the inline
// (possibly truncated) text. complete=false means only a prefix survives (pre-5.0 records or a lost side file).
export function readPromptText(projectRoot, missionId, recordOrId) {
  try {
    const p = typeof recordOrId === 'string' ? getPrompt(projectRoot, missionId, recordOrId) : recordOrId;
    if (!p) return { text: null, complete: false };
    // V5-01 (265): a record belongs to ONE mission; a foreign record (or its digest) never reads this mission's files.
    if (p.missionId && p.missionId !== missionId) return { text: null, complete: false };
    // V5-01 (261): a text stored whole is checked against the hash taken at capture; a redacted one never had that hash.
    if (!p.truncated) return { text: p.text, complete: !p.textSha256 || (p.redactions || []).length > 0 || crypto.createHash('sha256').update(String(p.text ?? '')).digest('hex') === p.textSha256 };
    if (p.fullRef && /^prompts\/P-\d+\.txt$/.test(p.fullRef)) {
      // A lost side file falls back to the inline prefix (also when looked up by id), never to text:null.
      let buf = null;
      try { buf = fs.readFileSync(path.join(missionDir(projectRoot, missionId), p.fullRef)); } catch { /* lost side file */ }
      if (buf && crypto.createHash('sha256').update(buf).digest('hex') === p.fullSha256) return { text: buf.toString('utf8'), complete: true };
    }
    return { text: p.text, complete: false };
  } catch { return { text: typeof recordOrId === 'object' ? recordOrId?.text ?? null : null, complete: false }; }
}
