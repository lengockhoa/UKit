// Mission prompt journal, Level A (WP1). Contract, for other workers:
//   recordPrompt({projectRoot, sessionKey, text, origin='user'|'system', engine, ownerStop, missionId?, ts?})
//       -> Promise<{ok, prompt, missionId, eventOk}>   never throws
//     1. redactText BEFORE anything is persisted; text capped at 32 KiB (truncated=true);
//        textSha256 is the sha256 of the ORIGINAL text (pre-redaction, pre-cap) so duplicates are detectable
//        without storing secrets.
//     2. lock-free fsync append to <mid>/journal*.jsonl (promptId claimed with O_EXCL) -- the prompt is on
//        disk even if the lock is busy.
//     3. then a `prompt` event (under lock, spooled to pending.jsonl on timeout).
//     The journal record is never rewritten; relation/extracted/links live in graph events (see graph.applyPrompt).
//     System prompts (origin:'system') are journaled but callers must not classify them.
//   getPrompt(projectRoot, missionId, promptId) -> record | null
//   listPrompts(projectRoot, missionId, {from, to, origin}={}) -> record[] sorted by numeric prompt order
import crypto from 'node:crypto';
import path from 'node:path';
import { redactText } from './redact.mjs';
import {
  appendEvent, appendJsonlSync, claimPromptId, ensureMission, missionDir, readJsonl, repairTornTail,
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
    const promptId = claimPromptId(projectRoot, mid);
    const prompt = {
      v: 1, promptId, missionId: mid, seq: num(promptId), ts: input.ts || Date.now(), sessionKey, engine,
      ...(typeof input.sessionId === 'string' && input.sessionId ? { sessionIdHash: crypto.createHash('sha256').update(input.sessionId).digest('hex') } : {}),
      text, textSha256: crypto.createHash('sha256').update(original).digest('hex'), truncated, redactions,
      origin: origin === 'system' ? 'system' : 'user', ownerStop: Boolean(ownerStop),
    };
    const base = path.join(missionDir(projectRoot, mid), 'journal');
    repairTornTail(base);
    if (!appendJsonlSync(base, prompt)) return { ok: false, reason: 'write' };
    const ev = await appendEvent(projectRoot, mid, {
      kind: 'prompt', dedupeKey: promptId, sessionKey, engine, ref: { promptId },
      data: { origin: prompt.origin, textSha256: prompt.textSha256 },
    });
    return { ok: true, prompt, missionId: mid, eventOk: Boolean(ev.ok) };
  } catch (e) { return { ok: false, reason: 'error', error: String(e?.message || e) }; }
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
