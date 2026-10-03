// handoff-intent.mjs — durable intent separation for the handoff pipeline.
//
// Why this exists: a single session can carry more than one handoff command over
// its life. The Stop gate (stop-coordinator.mjs) and the SessionStart resume hook
// (handoff-resume.sh) must react to the session's CURRENT intent, not to any
// historical one. A session that ran `/ukit:handoff-fullstack` earlier and is now
// planning with `/ukit:handoff-create` must NOT be bounced into implementing a
// stale RUN.md — while a session actively driving a fullstack run must still be
// held to completion. "Session ran fullstack once" is therefore not ownership;
// "the most recent handoff intent is fullstack" is.
//
// The intent is derived from STRUCTURED transcript evidence only — real user-turn
// slash-command tags, Skill tool calls, and SessionStart resume injections. Raw
// text matching is deliberately NOT used: the marker strings also appear in tool
// output, bash commands and source files that any session may read (TASK-007
// established this; this module keeps it).
//
// Exports (independently testable — callers import the module directly):
//   HANDOFF_FULLSTACK_TAG / HANDOFF_CREATE_TAG — the two user-turn command tags
//   HANDOFF_RESUME_BANNER                       — the SessionStart resume marker
//   classifyHandoffEntry(entry)                 — 'fullstack' | 'create' | null for one JSONL entry
//   classifyHandoffLine(line)                    — same, from a raw JSONL line
//   transcriptHandoffIntent(path, opts)          — { intent, known } for a whole transcript;
//        `intent` is the MOST RECENT qualifying intent, `known=false` when the scan
//        could not complete (missing/unreadable path, budget overrun) — callers keep
//        their fail-closed posture on `known=false`.

import fs from 'node:fs/promises';

export const HANDOFF_FULLSTACK_TAG = /<command-name>\/?(?:ukit:)?handoff-fullstack\b/;
export const HANDOFF_CREATE_TAG = /<command-name>\/?(?:ukit:)?handoff-create\b/;
export const HANDOFF_RESUME_BANNER = 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run';

// Bounds for the tail scan. Recency is what matters, so the reader walks the
// NEWEST lines first and stops at the first qualifying intent. A transcript
// larger than `maxBytes` is scanned from its tail only: a recent intent is still
// found, but "no intent in the window" is reported as `known=false` (fail-closed),
// since the session's single command tag may predate the window. A deadline
// overrun also returns `known=false` rather than a guess.
export const INTENT_SCAN_BUDGET_MS = 1200;
export const INTENT_SCAN_MAX_BYTES = 32 * 1024 * 1024;

/**
 * The user's own words only — a tool_result block is tool output, never intent.
 */
function textOfUserTurn(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n');
}

/**
 * Classify one transcript entry as a handoff intent.
 * @returns {'fullstack' | 'create' | null}
 */
export function classifyHandoffEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (entry.type === 'user' && entry.message && entry.message.role === 'user') {
    // Check the planning tag first: a single turn carrying both is a create turn.
    if (HANDOFF_CREATE_TAG.test(textOfUserTurn(entry.message.content))) return 'create';
    if (HANDOFF_FULLSTACK_TAG.test(textOfUserTurn(entry.message.content))) return 'fullstack';
    return null;
  }
  if (entry.type === 'assistant' && Array.isArray(entry.message?.content)) {
    for (const b of entry.message.content) {
      if (!b || b.type !== 'tool_use' || b.name !== 'Skill') continue;
      const skill = String(b.input?.skill ?? '');
      if (/^(?:ukit:)?handoff-create$/.test(skill)) return 'create';
      if (/^(?:ukit:)?handoff-fullstack$/.test(skill)) return 'fullstack';
    }
    return null;
  }
  if (entry.type === 'attachment' && entry.attachment && entry.attachment.hookEvent === 'SessionStart') {
    const a = entry.attachment;
    if ([a.content, a.stdout, a.text].some((v) => typeof v === 'string' && v.includes(HANDOFF_RESUME_BANNER))) {
      return 'fullstack';
    }
  }
  return null;
}

/**
 * Classify one raw JSONL transcript line. Returns null when the line is not
 * parseable or carries no handoff intent.
 */
export function classifyHandoffLine(line) {
  try {
    return classifyHandoffEntry(JSON.parse(line));
  } catch {
    return null;
  }
}

/**
 * Read a session transcript and return its MOST RECENT handoff intent.
 * @returns {Promise<{ intent: 'fullstack'|'create'|null, known: boolean }>}
 *   `known=false` means the scan could not be completed (no path, unreadable,
 *   budget overrun); callers keep their existing blocking behaviour there.
 */
export async function transcriptHandoffIntent(transcriptPath, {
  budgetMs = INTENT_SCAN_BUDGET_MS,
  maxBytes = INTENT_SCAN_MAX_BYTES,
} = {}) {
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) {
    return { intent: null, known: false };
  }
  let handle;
  try {
    handle = await fs.open(transcriptPath, 'r');
    const stat = await handle.stat();
    const size = Number(stat.size) || 0;
    const start = Math.max(0, size - maxBytes);
    const deadline = Date.now() + budgetMs;
    const chunk = Buffer.allocUnsafe(Math.min(Math.max(1, size - start), 4 * 1024 * 1024));
    let text = '';
    let pos = start;
    while (pos < size) {
      if (Date.now() > deadline) return { intent: null, known: false };
      const toRead = Math.min(chunk.length, size - pos);
      const { bytesRead } = await handle.read(chunk, 0, toRead, pos);
      if (!bytesRead) break;
      text += chunk.toString('utf8', 0, bytesRead);
      pos += bytesRead;
    }
    let lines = text.split('\n');
    // A tail window starts mid-line: the first fragment is not a whole entry.
    if (start > 0) lines = lines.slice(1);
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const line = lines[i];
      if (!line) continue;
      // Cheap prefilter — skip JSON.parse for lines that cannot be evidence.
      if (!line.includes('handoff-create') && !line.includes('handoff-fullstack') && !line.includes('HANDOFF RESUME')) {
        continue;
      }
      const intent = classifyHandoffLine(line);
      if (intent) return { intent, known: true };
    }
    // Nothing found. Only a scan of the WHOLE transcript proves "no handoff
    // intent"; a tail window that missed it (the fullstack command tag appears
    // once, at session start) cannot, so it stays unknown and callers keep blocking.
    return { intent: null, known: start === 0 };
  } catch {
    return { intent: null, known: false };
  } finally {
    try { await handle?.close(); } catch {}
  }
}

/**
 * Back-compat boolean view of the same scan: did this transcript ever show the
 * session driving (or being handed) a handoff-fullstack run? Returns true, false,
 * or null (unknown) exactly as the original stop-coordinator helper did.
 */
export async function transcriptShowsHandoffRun(transcriptPath, opts = {}) {
  const { intent, known } = await transcriptHandoffIntent(transcriptPath, opts);
  if (!known) return null;
  return intent === 'fullstack';
}
