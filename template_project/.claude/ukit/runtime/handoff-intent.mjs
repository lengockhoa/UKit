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
// slash-command tags (Claude Code), native command-expansion headings (omp, Codex),
// Skill tool calls, and SessionStart / host-injected hook context. Raw text matching
// is deliberately NOT used: the marker strings also appear in tool output, bash
// commands and source files that any session may read (TASK-007 established this;
// this module keeps it). Each host is recognised by its OWN real envelope shape; an
// unknown format returns `null` rather than a guess, so fail-closed callers keep
// behaving fail-closed.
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
//
// Intent values: 'create' | 'fullstack' | 'review' | 'neutral' (status/clear); every
// consumer compares by equality with 'create' / 'fullstack', so the added values are
// non-matching by construction. An exact
// `handoff-implement` invocation CLAIMS the run (the fullstack command says so
// itself), so it maps onto the existing 'fullstack' intent instead of adding a
// new enum every consumer would have to learn (TASK-C97-004).

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// The `(?![\w-])` closer is the exact token boundary: a command name followed by
// MORE name characters or a hyphen (`handoff-fullstack-custom`) is a different,
// unsupported command — `\b` would still match there and let the suffix spoof
// the intent.
export const HANDOFF_FULLSTACK_TAG = /<command-name>\/?(?:ukit:)?handoff-fullstack(?![\w-])/;
export const HANDOFF_CREATE_TAG = /<command-name>\/?(?:ukit:)?handoff-create(?![\w-])/;
export const HANDOFF_RESUME_BANNER = 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run';

// Sweeper for "which command tag came LAST in this entry": finds every exact
// command-name tag occurrence with its position so the newest one wins.
const COMMAND_TAG_SWEEP = /<command-name>\/?(?:ukit:)?handoff-(create|fullstack|implement|review|status|clear)(?![\w-])/g;

// omp and Codex do NOT wrap a slash command in `<command-name>` tags the way
// Claude Code's user turn does. Their native evidence is the command *expansion*:
// omp replaces `/ukit:handoff-fullstack` with the command body, whose FIRST
// non-empty line is the H1 `# /ukit:handoff-fullstack — …`; Codex records the same
// expanded body as a `response_item`/`message` with `input_text` blocks. Matching
// the FIRST line only (not any heading in the body) keeps prose references to the
// command inside the document from being mistaken for an invocation. The same
// exact token boundary applies: `-custom` suffixed headings are not commands.
const NATIVE_COMMAND_HEADING = /^\s{0,3}#{1,3}\s+\/?(?:ukit:)?(handoff-create|handoff-fullstack|handoff-implement|handoff-review|handoff-status|handoff-clear)(?![\w-])/;

// The unique customType the omp bridge stamps on host-injected UKit hook context
// (`sendContext` → `hookContextMessage`). A resume banner only counts as intent
// when it arrives inside one of these — an `irc:incoming` / `advisor` message that
// happens to quote the banner is another agent's text, not this session's intent.
const UKIT_HOOK_CONTEXT_TYPE = 'ukit-hook-context';

// Block types that carry TOOL OUTPUT rather than the user's own words. A user
// turn that contains one of these is a tool_result round-trip (the harness wraps
// it in `role: user`), never a command the user typed — so it is never intent.
const TOOL_OUTPUT_BLOCK_TYPES = new Set(['tool_result', 'toolResult', 'tool-result']);

/** First non-empty line of a string, trimmed' or ''. */
function firstNonEmptyLine(text) {
  for (const line of String(text).split('\n')) {
    if (line.trim()) return line;
  }
  return '';
}

/**
 * Map an exact command token (full `handoff-implement` or the captured suffix
 * `implement`) onto the two intent values. `handoff-implement` CLAIMS the run,
 * so it maps onto the existing 'fullstack' intent.
 * @returns {'create' | 'fullstack' | null}
 */
function commandTokenIntent(token) {
  const t = String(token).toLowerCase().replace(/^handoff-/, '');
  if (t === 'create') return 'create';
  if (t === 'fullstack' || t === 'implement') return 'fullstack';
  // review is its own phase (scoped fix + re-review); status/clear are neutral. They
  // must SUPERSEDE an older create, otherwise the create-scope guard leaks forward.
  if (t === 'review') return 'review';
  if (t === 'status' || t === 'clear') return 'neutral';
  return null;
}

/**
 * Does this text open with a native (omp/Codex) command-expansion heading?
 * Only the FIRST non-empty line is inspected, so an H1 that appears later in the
 * document body — e.g. a marketing heading inside the command's own markdown —
 * is never treated as the session's intent.
 * @returns {'create' | 'fullstack' | null}
 */
function nativeCommandIntent(text) {
  const m = firstNonEmptyLine(text).match(NATIVE_COMMAND_HEADING);
  if (!m) return null;
  return commandTokenIntent(m[1]);
}

// Bounds for the tail scan. Recency is what matters, so the reader walks the
// NEWEST lines first and stops at the first qualifying intent. A transcript
// larger than `maxBytes` is scanned from its tail only: a recent intent is still
// found, but "no intent in the window" is reported as `known=false` (fail-closed),
// since the session's single command tag may predate the window. A deadline
// overrun also returns `known=false` rather than a guess.
export const INTENT_SCAN_BUDGET_MS = 1200;
export const INTENT_SCAN_MAX_BYTES = 32 * 1024 * 1024;

/**
 * Split a user turn's content into (a) the user's own words, (b) the individual
 * text blocks a native command expansion may arrive in, and (c) whether any block
 * is TOOL OUTPUT. A `tool_result` round-trip is the harness wrapping tool output in
 * a `role: user` turn — it is never something the user typed, so it never carries
 * intent (TASK-007). Both Claude Code (`text`) and Codex (`input_text`) text blocks
 * are user words.
 */
function splitUserContent(content) {
  if (typeof content === 'string') return { text: content, blocks: content ? [content] : [], hasToolOutput: false };
  if (!Array.isArray(content)) return { text: '', blocks: [], hasToolOutput: false };
  let text = '';
  let hasToolOutput = false;
  const blocks = [];
  for (const b of content) {
    if (!b || typeof b !== 'object') continue;
    if (TOOL_OUTPUT_BLOCK_TYPES.has(b.type)) { hasToolOutput = true; continue; }
    if ((b.type === 'text' || b.type === 'input_text') && typeof b.text === 'string') {
      text += (text ? '\n' : '') + b.text;
      blocks.push(b.text);
    }
  }
  return { text, blocks, hasToolOutput };
}

/**
 * Classify one user text block. Structured evidence only: exact Claude Code
 * `<command-name>` tags (the LAST one in the block wins) or a native
 * command-expansion heading on the block's first line.
 * @returns {'fullstack' | 'create' | null}
 */
function classifyUserText(text) {
  const tags = [...String(text ?? '').matchAll(COMMAND_TAG_SWEEP)];
  if (tags.length > 0) return commandTokenIntent(tags[tags.length - 1][1]);
  return nativeCommandIntent(text);
}

/**
 * Classify a user turn (Claude Code `type:'user'`, omp `type:'message'` role user,
 * Codex `type:'response_item'` payload message role user). The LATEST qualifying
 * evidence inside the entry wins — a later tag/block supersedes an earlier one,
 * while trailing non-qualifying content never erases it. Tool-output blocks
 * (`tool_result` round-trips) are not user words and never carry intent, so a
 * turn that is purely tool output has no user text to match.
 * @returns {'fullstack' | 'create' | null}
 */
function classifyUserTurn(content) {
  const { blocks } = splitUserContent(content);
  let latest = null;
  for (const block of blocks) {
    const intent = classifyUserText(block);
    if (intent) latest = intent;
  }
  return latest;
}

/**
 * Classify assistant tool-call blocks. Handles both Claude Code (`tool_use`, name
 * `Skill`, input.skill) and omp (`toolCall`, name/arguments.skill). The LAST
 * qualifying block wins; unrelated tool blocks never erase it.
 */
function classifyAssistantBlocks(blocks) {
  if (!Array.isArray(blocks)) return null;
  let latest = null;
  for (const b of blocks) {
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'tool_use' && b.name === 'Skill') {
      const skill = String(b.input?.skill ?? '');
      const m = /^(?:ukit:)?handoff-(create|fullstack|implement|review|status|clear)$/.exec(skill);
      if (m) latest = commandTokenIntent(m[1]);
      continue;
    }
    if (b.type === 'toolCall') {
      const name = String(b.name ?? '');
      const skill = String(b.arguments?.skill ?? '');
      const m = /^(?:ukit:)?handoff-(create|fullstack|implement|review|status|clear)$/i.exec(name) || /^(?:ukit:)?handoff-(create|fullstack|implement|review|status|clear)$/.exec(skill);
      if (m) latest = commandTokenIntent(m[1]);
    }
  }
  return latest;
}

/**
 * Classify one transcript entry as a handoff intent.
 *
 * Recognises the REAL shapes of the three supported hosts, and refuses to guess on
 * any other envelope:
 *   - Claude Code:  `{ type:'user', message:{ role:'user', content } }`,
 *                   `{ type:'assistant', message:{ content:[tool_use…] } }`,
 *                   `{ type:'attachment', attachment:{ hookEvent:'SessionStart', … } }`
 *   - omp:          `{ type:'message', message:{ role:'user'|'assistant', content:[…] } }`
 *                   (content blocks `text` / `toolCall`), and host-injected hook
 *                   context `{ type:'custom_message', customType:'ukit-hook-context', … }`
 *   - Codex:        `{ type:'response_item', payload:{ type:'message', role:'user', content:[input_text…] } }`
 *
 * Anything else — including a format we do not recognise — returns null (never a
 * guessed intent), so the caller's fail-closed posture is preserved. Within one
 * entry the LATEST qualifying evidence wins; `-custom` suffixed command names and
 * tool-result / unknown-namespace content are never intent.
 * @returns {'fullstack' | 'create' | null}
 */
export function classifyHandoffEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (entry.type === 'user' && entry.message && entry.message.role === 'user') {
    return classifyUserTurn(entry.message.content);
  }
  if (entry.type === 'message' && entry.message && entry.message.role === 'user') {
    return classifyUserTurn(entry.message.content);
  }
  if (entry.type === 'message' && entry.message && entry.message.role === 'assistant') {
    return classifyAssistantBlocks(entry.message.content);
  }
  if (entry.type === 'response_item' && entry.payload) {
    const payload = entry.payload;
    if (payload.type === 'message' && payload.role === 'user') {
      return classifyUserTurn(payload.content);
    }
    // Codex records tool calls as separate `function_call` items (string args), not
    // a Skill tool call — they cannot carry a typed slash-command intent.
    return null;
  }
  if (entry.type === 'assistant' && Array.isArray(entry.message?.content)) {
    return classifyAssistantBlocks(entry.message.content);
  }
  if (entry.type === 'attachment' && entry.attachment && entry.attachment.hookEvent === 'SessionStart') {
    const a = entry.attachment;
    if ([a.content, a.stdout, a.text].some((v) => typeof v === 'string' && v.includes(HANDOFF_RESUME_BANNER))) {
      return 'fullstack';
    }
  }
  // omp host-injected hook context (the bridge's `ukit-hook-context` customType).
  // Gated on the customType so another agent's `irc:incoming` / an `advisor` message
  // that merely quotes the banner cannot register as this session's intent.
  if (entry.type === 'custom_message' && entry.customType === UKIT_HOOK_CONTEXT_TYPE) {
    if (typeof entry.content === 'string' && entry.content.includes(HANDOFF_RESUME_BANNER)) {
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

const SCAN_CHUNK = 4 * 1024 * 1024;
const INTENT_CACHE_VERSION = 1;
const RUNTIME_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
// The shipped template tree must never grow runtime state: only an installed project gets a default cache.
const DEFAULT_INTENT_CACHE_DIR = path.basename(RUNTIME_ROOT) === 'template_project' ? null : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '.ukit', 'storage', 'cache', 'handoff-intent');
const EVIDENCE_MARKERS = ['handoff-create', 'handoff-fullstack', 'handoff-implement', 'handoff-review', 'handoff-status', 'handoff-clear', 'HANDOFF RESUME'];

/**
 * Walk the byte range [lo, hi) NEWEST line first, in bounded chunks, and stop at the
 * first line that carries a handoff intent. `hi` must be EOF or a line boundary. `lo`
 * is a line boundary only when `loIsBoundary`; otherwise the fragment cut by `lo` is
 * not a whole entry and is dropped. `reached` is the lowest absolute byte offset up to
 * which every line was fully examined; `lastNL` the highest newline seen (so callers
 * can persist a line-aligned offset and never cache a half-written trailing record).
 * @returns {{status:'found'|'done'|'torn'|'timeout', intent?:string, evidence?:{pos:number,len:number}, reached:number, lastNL:number}}
 */
async function scanBack(handle, hi, lo, loIsBoundary, deadline) {
  let pos = hi;
  let carry = Buffer.alloc(0);
  let lastNL = -1;
  let reached = hi;
  while (pos > lo) {
    if (Date.now() > deadline) return { status: 'timeout', reached, lastNL };
    const start = Math.max(lo, pos - SCAN_CHUNK);
    const chunk = Buffer.allocUnsafe(pos - start);
    const { bytesRead } = await handle.read(chunk, 0, chunk.length, start);
    if (bytesRead !== chunk.length) return { status: 'timeout', reached, lastNL };
    const buf = carry.length ? Buffer.concat([chunk, carry]) : chunk;
    if (lastNL < 0) {
      const i = buf.lastIndexOf(10);
      if (i >= 0) lastNL = start + i;
    }
    let base = start;
    let region = buf;
    if (start > 0 && !(loIsBoundary && start === lo)) {
      // This chunk begins mid-line: the head fragment belongs to the next lower chunk.
      const nl = buf.indexOf(10);
      if (nl < 0) { carry = buf; pos = start; continue; }
      carry = buf.subarray(0, nl);
      region = buf.subarray(nl + 1);
      base = start + nl + 1;
      reached = base;
    } else {
      carry = Buffer.alloc(0);
      reached = start;
    }
    let end = region.length;
    for (;;) {
      const i = end > 0 ? region.lastIndexOf(10, end - 1) : -1;
      const lineBuf = region.subarray(i + 1, end);
      if (lineBuf.length) {
        const line = lineBuf.toString('utf8');
        // A non-empty line that is not even shaped like a JSON object (garbage, or a
        // record cut off before its evidence marker) can hide an intent the marker
        // prefilter below would never see. It is UNDETERMINED, never "no intent".
        const shaped = line.trim();
        if (shaped && !(shaped.startsWith('{') && shaped.endsWith('}'))) return { status: 'torn', reached, lastNL };
        // Cheap prefilter — skip JSON.parse for lines that cannot be evidence.
        if (EVIDENCE_MARKERS.some((m) => line.includes(m))) {
          // This is the NEWEST line carrying intent evidence. A host append can be
          // cut mid-record (killed turn, torn write), leaving it unparseable. Skipping
          // it would fall through to an OLDER — possibly OPPOSITE — intent (a torn
          // `handoff-implement` after a create released a real fullstack run). An
          // incomplete newest evidence-bearing record is UNDETERMINED, not "no
          // intent": the caller stays fail-closed (MODULE02-SPEC FR-M2-002).
          let entry;
          try { entry = JSON.parse(line); } catch { return { status: 'torn', reached, lastNL }; }
          const intent = classifyHandoffEntry(entry);
          if (intent) return { status: 'found', intent, evidence: { pos: base + i + 1, len: lineBuf.length }, reached, lastNL };
          // Complete record with no recognised intent (tool output, foreign envelope):
          // not evidence — keep walking older lines.
        }
      }
      if (i < 0) break;
      end = i;
    }
    pos = start;
  }
  return { status: 'done', reached, lastNL };
}

const fp = (buf) => createHash('sha1').update(buf).digest('hex');

async function readBytes(handle, pos, len) {
  const buf = Buffer.allocUnsafe(len);
  const { bytesRead } = await handle.read(buf, 0, len, pos);
  return bytesRead === len ? buf : null;
}

/**
 * Load the per-transcript incremental state and prove it still describes THIS file:
 * same head bytes (rotation / session reuse), same bytes just below the cached offset
 * (in-place rewrite), size not below the offset (truncation), and any cached intent
 * line re-read and re-classified. Anything malformed, stale or unverifiable returns
 * null so the caller re-scans from scratch — a bad cache can only cost time, and can
 * never turn an inconclusive scan into a conclusive one.
 */
async function loadIntentCache(file, handle, size, maxBytes) {
  try {
    const c = JSON.parse(await fs.readFile(file, 'utf8'));
    if (!c || c.v !== INTENT_CACHE_VERSION) return null;
    const ints = [c.offset, c.coveredFrom, c.headLen, c.tailLen];
    if (!ints.every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
    if (c.offset > size || size - c.offset > maxBytes || c.coveredFrom > c.offset) return null;
    if (c.headLen > Math.min(size, 4096) || c.tailLen > c.offset) return null;
    const head = await readBytes(handle, 0, c.headLen);
    if (!head || fp(head) !== c.headFp) return null;
    const tail = await readBytes(handle, c.offset - c.tailLen, c.tailLen);
    if (!tail || fp(tail) !== c.tailFp) return null;
    let intent = null;
    let evidence = null;
    if (c.intent) {
      const ev = c.evidence;
      if (!ev || !Number.isSafeInteger(ev.pos) || !Number.isSafeInteger(ev.len) || ev.pos < c.coveredFrom || ev.pos + ev.len >= c.offset) return null;
      const raw = await readBytes(handle, ev.pos, ev.len);
      if (!raw || classifyHandoffLine(raw.toString('utf8')) !== c.intent) return null;
      intent = c.intent;
      evidence = { pos: ev.pos, len: ev.len };
    }
    return { offset: c.offset, coveredFrom: c.coveredFrom, intent, evidence };
  } catch {
    return null;
  }
}

async function saveIntentCache(file, handle, st) {
  try {
    if (!(st.coveredFrom <= st.offset)) return;
    const headLen = Math.min(4096, st.offset);
    const tailLen = Math.min(256, st.offset);
    const head = await readBytes(handle, 0, headLen);
    const tail = await readBytes(handle, st.offset - tailLen, tailLen);
    if (!head || !tail) return;
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify({
      v: INTENT_CACHE_VERSION, offset: st.offset, coveredFrom: st.coveredFrom,
      headLen, headFp: fp(head), tailLen, tailFp: fp(tail),
      intent: st.intent || null, evidence: st.intent ? st.evidence : null,
    }), 'utf8');
    await fs.rename(tmp, file);
  } catch { /* best effort: the next call just re-scans */ }
}

/**
 * Read a session transcript and return its MOST RECENT handoff intent.
 *
 * Bounded per call: at most `maxBytes` examined within `budgetMs`. When `cacheDir` is
 * given, progress is kept per transcript as a line-aligned offset + the newest intent
 * line found + the lowest byte covered, so later calls scan only the appended bytes and
 * (for a transcript larger than `maxBytes`) backfill one more window below the covered
 * region until the whole file is proven to hold no intent. Hooks never rescan the whole
 * transcript, yet an oversized session still becomes conclusive. Without `cacheDir` the
 * scan is stateless (tail window only).
 * @returns {Promise<{ intent: 'fullstack'|'create'|null, known: boolean }>}
 *   `known=false` means the scan could not be completed (no path, unreadable,
 *   budget overrun, torn newest evidence, region not yet covered); callers keep
 *   their existing blocking behaviour there.
 */
export async function transcriptHandoffIntent(transcriptPath, {
  budgetMs = INTENT_SCAN_BUDGET_MS,
  maxBytes = INTENT_SCAN_MAX_BYTES,
  cacheDir = undefined,
} = {}) {
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) {
    return { intent: null, known: false };
  }
  let handle;
  try {
    handle = await fs.open(transcriptPath, 'r');
    const size = Number((await handle.stat()).size) || 0;
    const deadline = Date.now() + budgetMs;
    // One shared mechanism for every caller (Claude hook, omp bridge, Stop coordinator):
    // an oversized transcript gets the incremental cache by default, rooted at this
    // runtime's own project (<root>/.claude/ukit/runtime -> <root>/.ukit/storage/cache).
    // `cacheDir:false|null` forces a stateless scan; small transcripts never need one.
    if (cacheDir === undefined) cacheDir = size > maxBytes ? (process.env.UKIT_INTENT_CACHE_DIR || DEFAULT_INTENT_CACHE_DIR) : null;
    const cacheFile = cacheDir ? path.join(cacheDir, `${fp(Buffer.from(path.resolve(transcriptPath))).slice(0, 24)}.json`) : null;
    const cache = cacheFile ? await loadIntentCache(cacheFile, handle, size, maxBytes) : null;

    let offset;
    let covered;
    let intent = null;
    let evidence = null;
    let persist = false;
    // Step A: bytes the cache has not seen (the whole tail window on a cold start).
    const a = await scanBack(handle, size, cache ? cache.offset : Math.max(0, size - maxBytes), Boolean(cache), deadline);
    if (a.status === 'torn') return { intent: null, known: false };
    if (cache) {
      offset = a.lastNL >= 0 ? a.lastNL + 1 : cache.offset;
      covered = cache.coveredFrom;
      if (a.status === 'found') {
        if (a.evidence.pos + a.evidence.len < offset) { intent = a.intent; evidence = a.evidence; persist = true; }
        else intent = a.intent; // still being appended: answer now, cache once the line is complete
      } else if (a.status === 'done') {
        intent = cache.intent; evidence = cache.evidence; persist = offset !== cache.offset;
      } else {
        return { intent: null, known: false };
      }
    } else {
      offset = a.lastNL >= 0 ? a.lastNL + 1 : size;
      covered = a.status === 'found' ? a.evidence.pos : a.reached;
      if (a.status === 'found') { intent = a.intent; evidence = a.evidence; persist = a.evidence.pos + a.evidence.len < offset; }
      else persist = a.lastNL >= 0 && covered <= offset;
      if (a.status === 'timeout') {
        if (persist && cacheFile) await saveIntentCache(cacheFile, handle, { offset, coveredFrom: covered, intent: null });
        return { intent: null, known: false };
      }
    }
    // Step B: nothing newer — extend coverage one bounded window further down.
    if (!intent && covered > 0) {
      const room = Math.max(0, maxBytes - (size - (cache ? cache.offset : Math.max(0, size - maxBytes))));
      if (room > 0) {
        const b = await scanBack(handle, covered, Math.max(0, covered - room), false, deadline);
        if (b.status === 'torn') return { intent: null, known: false };
        if (b.status === 'found') { intent = b.intent; evidence = b.evidence; covered = b.evidence.pos; persist = true; }
        else { covered = b.reached; persist = true; }
      }
    }
    if (persist && cacheFile) await saveIntentCache(cacheFile, handle, { offset, coveredFrom: covered, intent, evidence });
    // Only a scan of the WHOLE transcript proves "no handoff intent"; an uncovered
    // region (the invoking turn usually appears once, near the start of an omp
    // session) stays unknown and callers keep blocking.
    return { intent, known: Boolean(intent) || covered === 0 };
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

// ─── Worktree scoping ─────────────────────────────────────────────────────
function gitOut(cwd, args) {
  try {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8', timeout: 800, stdio: ['ignore', 'pipe', 'ignore'] });
    return r.error || r.status !== 0 ? null : String(r.stdout).trim();
  } catch {
    return null;
  }
}

function realOrNull(p) {
  try { return fsSync.realpathSync(p); } catch { return null; }
}

/**
 * Which checkout's RUN.md may this Stop be held to? The host pins CLAUDE_PROJECT_DIR
 * to the primary checkout even when the session works in a linked worktree, so the
 * primary's cursor used to be enforced on an unrelated worktree session. `payload.cwd`
 * is only a CANDIDATE: it is honoured solely when git itself proves it is inside a
 * linked worktree of `projectRoot`'s own repository (same common git dir AND listed by
 * `git worktree list`). Anything else — an unrelated repo, a plain directory, a
 * missing path, a non-string — keeps `projectRoot`, so cwd can never be used to dodge
 * the gate. Returns `projectRoot` unchanged for the primary checkout.
 */
export function resolveHandoffRunRoot(projectRoot, cwd) {
  try {
    if (typeof projectRoot !== 'string' || !projectRoot || typeof cwd !== 'string' || !cwd || !path.isAbsolute(cwd)) {
      return projectRoot;
    }
    // The session sits in the project's own checkout (nearly every Stop): no git process is needed to know it.
    const here = realOrNull(cwd);
    if (here && here === realOrNull(projectRoot) && !process.env.GIT_DIR && !process.env.GIT_WORK_TREE
      && fsSync.existsSync(path.join(here, '.git'))) return projectRoot;
    const top = gitOut(cwd, ['rev-parse', '--show-toplevel']);
    const topReal = top && realOrNull(top);
    const projectReal = realOrNull(projectRoot);
    if (!topReal || !projectReal || topReal === projectReal) return projectRoot;
    const commonOf = (dir) => {
      const c = gitOut(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
      return c && realOrNull(c);
    };
    const common = commonOf(projectReal);
    if (!common || common !== commonOf(topReal)) return projectRoot;
    const listing = gitOut(projectReal, ['worktree', 'list', '--porcelain']);
    if (!listing) return projectRoot;
    const listed = listing.split('\n')
      .filter((l) => l.startsWith('worktree '))
      .map((l) => realOrNull(l.slice('worktree '.length)));
    return listed.includes(topReal) ? topReal : projectRoot;
  } catch {
    return projectRoot;
  }
}

// The hand-written spellings of a pause line: indented, a list item, bold, or a space before the colon. Only the plain
// `Paused: yes` may carry text after the value; the other spellings must end there, or a note about an old pause
// ("- Paused: yes from 10:00 to 11:00, lifted") pauses the run and the lift cannot clear it.
export const PAUSED_YES_LINE = /^([ \t]*(?:[-*+][ \t]+)?[*_]{0,2}Paused[*_]{0,2}[ \t]*:[*_]{0,2}[ \t]*[*_]{0,2})(?:yes|true|1)\b(?:(?<=^Paused:[ \t]*\w+)|(?=[*_]{0,2}[ \t\r]*$))/im;

// Paused: `Paused: yes`, `Phase: paused`, or token PAUSED in Cursor/Next. Never resume/spawn; RUN.md untouched.
export function runCursorPaused(text) {
  const field = (name) => (String(text || '').match(new RegExp(`^${name}:[ \\t]*(.+)$`, 'im'))?.[1] || '').trim();
  if (PAUSED_YES_LINE.test(String(text || ''))) return true; // any such line, not only the first
  if (/^paused\b/i.test(field('Phase'))) return true;
  return /\bPAUSED\b/.test(field('Cursor')) || /\bPAUSED\b/.test(field('Next'));
}

// ─── Run-all intent (goal-level loop phrase) ──────────────────────────────
// A run-all instruction ("run all remaining tasks", "finish everything",
// "chạy hết các task còn lại") binds the GOAL, not one cycle: the executor
// keeps cycling until no in-scope task remains. This is TEXT evidence for the
// goal loop ONLY — it never feeds classifyHandoffEntry, whose structured-only
// rule (TASK-007) keeps raw phrases from minting command ownership, so
// "handoff-create + run-all" stays planning. Every alternative below demands a
// totality quantifier (all/every/everything/hết/toàn bộ/…) next to the task
// word, so a single-task prompt ("run task 3", "TASK-003") never matches.
export const RUN_ALL_RE = new RegExp(
  [
    // EN verb … all/every … tasks ("run all remaining tasks", "execute every open task").
    String.raw`\b(?:run|execute|do|process|implement|finish|complete|handle|work\s+through)\b[^.\n]{0,40}?\b(?:all|every)\b[^.\n]{0,40}?\btasks?\b`,
    // EN bare quantifier over tasks ("all remaining tasks", "every queued task", "all of the tasks").
    String.raw`\b(?:all|every)\s+(?:the\s+)?(?:(?:remaining|pending|open|unfinished|authorized|queued|outstanding|in-scope)\s+)?tasks?\b|\b(?:all|every)\b[^.\n]{0,20}?\bof\s+the\b[^.\n]{0,20}?\btasks?\b`,
    // EN totality idioms ("run all", "finish everything", "complete the whole goal",
    // "continue until no tasks remain", "until all tasks are done").
    String.raw`\brun\s+(?:all|everything)\b(?!\s+(?:of\s+)?(?:the\s+)?(?:(?:unit|e2e|integration|smoke)\s+)?(?:tests?|specs?|checks?|lint|builds?|suites?|migrations?)\b)|\b(?:finish|complete|do)\s+(?:everything|all\s+of\s+it|the\s+(?:whole|entire)\s+(?:goal|backlog|list|plan))\b|\b(?:continue|keep\s+going|work)\s+until\s+(?:all\s+tasks?\s+(?:are\s+)?done|no\s+tasks?\s+(?:remain|are\s+left))\b|\buntil\s+(?:all\s+)?tasks?\s+(?:are\s+)?(?:done|complete[d]?|finished)\b|\bcontinue\s+until\s+nothing\s+(?:is\s+)?left\b`,
    // VN (diacritic + ascii fallbacks): chạy hết / chạy tất cả task / làm hết các task còn lại /
    // hoàn thành toàn bộ / cho đến khi không còn task.
    String.raw`ch(?:ạy|ay)\s+h(?:ế|e)t|ch(?:ạy|ay)\s+t(?:ấ|a)t\s+c(?:ả|a)|l(?:à|a)m\s+h(?:ế|e)t|ho(?:à|a)n\s+th(?:à|a)nh\s+(?:to(?:à|a)n\s+b(?:ộ|o)|h(?:ế|e)t)|t(?:ấ|a)t\s+c(?:ả|a)\s+(?:c(?:á|a)c\s+)?tasks?|to(?:à|a)n\s+b(?:ộ|o)\s+(?:c(?:á|a)c\s+)?tasks?|cho\s+đ(?:ế|e)n\s+khi\s+kh(?:ô|o)ng\s+c(?:ò|o)n\s+tasks?`,
  ].join('|'),
  'iu',
);

/**
 * Goal-level loop phrase detector. Pure text matching — deliberately separate
 * from the structured intent classification above.
 * @returns {boolean}
 */
export function isRunAllRequest(text) {
  const t = String(text ?? '').normalize('NFC'); // Vietnamese may arrive decomposed
  if (!t.trim()) return false;
  // Read/list requests and plan-only / negated asks never authorize a backlog run.
  if (RUN_ALL_READ_RE.test(t) || RUN_ALL_VETO_RE.test(t)) return false;
  if (SINGLE_TASK_REF_RE.test(t)) return false;
  // "why did it stop? run all remaining tasks": a question word speaks only for its own clause, so every place the phrase
  // starts is judged by the clause it stands in.
  const re = new RegExp(RUN_ALL_RE.source, 'giu');
  const breaks = [...t.matchAll(CLAUSE_BREAK_RE)];
  let from = 0; let next = 0;
  for (let m = re.exec(t); m; re.lastIndex = m.index + 1, m = re.exec(t)) {
    for (; next < breaks.length && breaks[next].index < m.index; next += 1) from = breaks[next].index + breaks[next][0].length;
    if (!askedAbout(t, m, from, breaks[next]?.index ?? t.length)) return true;
  }
  return false;
}
const CLAUSE_BREAK_RE = /[.?!;:](?=\s)|\n|\s[-–—]\s/gu;
const ASKING_RE = /^\s*(?:(?:so|and|but|ok|okay|hey|please)[\s,]+)?(?!how\s+about\b|what\s+(?:i|we)\s+(?:want|need)\b)(?:why|what|how|which|tại\s+sao|vì\s+sao)(?![\p{L}\p{N}])/iu;
function askedAbout(t, m, from, to) {
  if (!ASKING_RE.test(t.slice(from, m.index))) return false;
  // "what are you waiting for, run all tasks": an order set off by a comma; not "why, after you said …, did it stop?"
  const order = /,\s*(?:(?:please|then|just|now|hãy)\s+)?$/iu.test(t.slice(Math.max(from, m.index - 40), m.index)) && !/^(?:all|every|t[ấa]t|to[àa]n|until)(?!\p{L})/iu.test(m[0]);
  return !order || t[to] === '?' || t.slice(from, to).trimEnd().endsWith('?');
}

const RUN_ALL_READ_RE = /^\s*(?:please\s+)?(?:show|list|view|display|print|count|xem|liệt\s+kê|hiển\s+thị)(?![\p{L}\p{N}])/iu;
const RUN_ALL_VETO_RE = new RegExp(
  [
    String.raw`\b(?:do\s+not|don'?t|dont|never|no\s+need\s+to|without|not)\b(?!\s+(?:stop|ask|pause|wait|hesitat|worry|bother))[^.,;\n]{0,30}?\b(?:run|execute|do|process|implement|finish|complete|handle)\b`,
    String.raw`\b(?:plan|planning)[\s-]+only\b|\bonly\s+(?:create|write|make|draft)\s+(?:a\s+|the\s+)?plan`,
    String.raw`(?:kh(?:ô|o)ng|đ(?:ừ|u)ng|dung|ch(?:ư|u)a)\s+(?:được\s+|duoc\s+|cần\s+|can\s+)?(?:ch(?:ạ|a)y|l(?:à|a)m|th(?:ự|u)c\s+hi(?:ệ|e)n|implement)`,
    String.raw`ch(?:ỉ|i)\s+(?:t(?:ạ|a)o|vi(?:ế|e)t|l(?:ậ|a)p)\s+(?:plan|k(?:ế|e)\s+ho(?:ạ|a)ch)`,
  ].join('|'),
  'iu',
);
const SINGLE_TASK_REF_RE = /\b(?:task|việc|viec)[\s_-]*#?\d+\b|\bTASK-\d+\b/i;

// Subagent inheritance. A delegated omp session is its own transcript (own session id, no command
// tag) whose first record is `{type:"session", parentSession:<parent transcript path>}`; the
// parent's command authority must follow the delegation. Walks at most `maxDepth` parents, each
// scan bounded by the normal budget; a missing/unreadable link is `known:false` (never relaxed).
export async function transcriptHandoffIntentInherited(transcriptPath, { maxDepth = 3, ...opts } = {}) {
  let current = transcriptPath;
  for (let depth = 0; depth <= maxDepth; depth += 1) {
    const scan = await transcriptHandoffIntent(current, opts);
    // A parent link that cannot be read is reported (never relaxed): the caller fails closed
    // against the parent's session marker instead of treating the child as unrestricted.
    if (!scan.known) return depth > 0 ? { ...scan, unresolvedParent: current } : scan;
    if (scan.intent) return scan;
    const parent = await readParentSession(current);
    if (!parent) return scan;
    current = parent;
  }
  return { intent: null, known: false, unresolvedParent: current };
}

async function readParentSession(transcriptPath) {
  let handle;
  try {
    handle = await fs.open(transcriptPath, 'r');
    const buf = Buffer.allocUnsafe(8192);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    for (const line of buf.toString('utf8', 0, bytesRead).split('\n').slice(0, 4)) {
      if (!line.includes('"parentSession"')) continue;
      try {
        const rec = JSON.parse(line);
        if (rec?.type === 'session' && typeof rec.parentSession === 'string' && rec.parentSession.trim()) {
          return rec.parentSession;
        }
      } catch { /* header larger than the probe window: treat as no link */ }
    }
    return null;
  } catch {
    return null;
  } finally {
    await handle?.close().catch(() => {});
  }
}
