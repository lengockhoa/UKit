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
// Intent values stay the historical pair 'create' | 'fullstack': an exact
// `handoff-implement` invocation CLAIMS the run (the fullstack command says so
// itself), so it maps onto the existing 'fullstack' intent instead of adding a
// new enum every consumer would have to learn (TASK-C97-004).

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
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
const COMMAND_TAG_SWEEP = /<command-name>\/?(?:ukit:)?handoff-(create|fullstack|implement)(?![\w-])/g;

// omp and Codex do NOT wrap a slash command in `<command-name>` tags the way
// Claude Code's user turn does. Their native evidence is the command *expansion*:
// omp replaces `/ukit:handoff-fullstack` with the command body, whose FIRST
// non-empty line is the H1 `# /ukit:handoff-fullstack — …`; Codex records the same
// expanded body as a `response_item`/`message` with `input_text` blocks. Matching
// the FIRST line only (not any heading in the body) keeps prose references to the
// command inside the document from being mistaken for an invocation. The same
// exact token boundary applies: `-custom` suffixed headings are not commands.
const NATIVE_COMMAND_HEADING = /^\s{0,3}#{1,3}\s+\/?(?:ukit:)?(handoff-create|handoff-fullstack|handoff-implement)(?![\w-])/;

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
      const m = /^(?:ukit:)?handoff-(create|fullstack|implement)$/.exec(skill);
      if (m) latest = commandTokenIntent(m[1]);
      continue;
    }
    if (b.type === 'toolCall') {
      const name = String(b.name ?? '');
      const skill = String(b.arguments?.skill ?? '');
      const m = /^(?:ukit:)?handoff-(create|fullstack|implement)$/i.exec(name) || /^(?:ukit:)?handoff-(create|fullstack|implement)$/.exec(skill);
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
      // `handoff-implement` is included: an implement invocation after a create
      // must be seen as the NEWEST intent, not lost to the older create line.
      if (!line.includes('handoff-create') && !line.includes('handoff-fullstack') && !line.includes('handoff-implement') && !line.includes('HANDOFF RESUME')) {
        continue;
      }
      // This is the NEWEST line carrying intent evidence. A host append can be
      // cut mid-record (killed turn, torn write), leaving this line as unparseable
      // JSON. Skipping it like any other non-qualifying line would fall through to
      // an OLDER — possibly OPPOSITE — intent and misreport the session's current
      // ownership (a torn `handoff-implement` after a create released a real
      // fullstack run). An incomplete newest evidence-bearing record is therefore
      // UNDETERMINED, not "no intent": return unknown so fail-closed callers keep
      // their blocking/conservative posture (MODULE02-SPEC FR-M2-002).
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        return { intent: null, known: false };
      }
      const intent = classifyHandoffEntry(entry);
      if (intent) return { intent, known: true };
      // Complete record that carries no recognised intent (tool output, a foreign
      // envelope, a malformed-but-whole unrelated line): not evidence — keep
      // walking older lines.
    }
    // Nothing found. Only a scan of the WHOLE transcript proves "no handoff
    // intent"; a tail window that missed it (the invoking turn usually appears
    // once, near the start of an omp session) cannot, so it stays unknown and
    // callers keep blocking.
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

// Paused: `Paused: yes`, `Phase: paused`, or token PAUSED in Cursor/Next. Never resume/spawn; RUN.md untouched.
export function runCursorPaused(text) {
  const field = (name) => (String(text || '').match(new RegExp(`^${name}:\\s*(.+)$`, 'm'))?.[1] || '').trim();
  if (/^(?:yes|true|1)\b/i.test(field('Paused'))) return true;
  if (/^paused\b/i.test(field('Phase'))) return true;
  return /\bPAUSED\b/.test(field('Cursor')) || /\bPAUSED\b/.test(field('Next'));
}
