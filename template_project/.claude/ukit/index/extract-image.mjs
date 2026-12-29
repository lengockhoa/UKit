#!/usr/bin/env node
/**
 * extract-image.mjs — materialise transcript images so a subagent can Read them.
 *
 * A spawned subagent receives TEXT ONLY and does not inherit the parent's image
 * blocks, so pasted images are invisible unless this script first decodes them
 * to disk. This is the single home of the sha256 key: `pending-<sha>` markers
 * (written by --mark-pending) and `<sha>.<ext>` image files (written by a normal
 * extract) MUST agree exactly, or analysis receipts can never be matched back to
 * their markers. Both paths call the same hashPayload() function on the exact
 * base64 string as it appears in the transcript — no trimming, no normalising,
 * no decoding first.
 *
 * Usage:
 *   node extract-image.mjs [options]
 *     --session <path>   explicit transcript .jsonl (default: auto-discover)
 *     --detect           count only; decode nothing, write nothing
 *     --mark-pending     write pending-<sha>.json markers; NO decode, NO image write
 *     --json             machine-readable stdout
 *     --limit <n>        max images, default 3 (most recent first)
 *     --out <dir>        default <projectRoot>/.ukit/storage/cache/vision
 *     --session-id <id>  marker subdirectory (default: from transcript filename, else "default")
 *     --ref <path|url>   repeatable; arm a marker for an image named in the prompt text
 *                        rather than pasted. Pasted images hash their base64 payload;
 *                        a local file hashes its bytes and a URL hashes the URL string.
 *                        Different domains, but the sha only has to be stable and unique.
 *
 * Builtins only (fs, path, crypto, os). No dependencies, no network calls.
 * Never throws: always exits 0, including "no images found" and missing session file.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const MEDIA_EXT = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
};

const DEFAULT_LIMIT = 3;
const MAX_DECODED_BYTES = 10 * 1024 * 1024; // 10 MB
const RETENTION_MAX_IMAGE_FILES = 20;
const MARKER_MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24h
// analyzed-<sha>.json receipts outlive their marker dir: deleting the dir at
// 24h also deletes the receipt isAlreadyAnalyzed() reads, which re-arms
// pending-<sha>.json for an already-analyzed image and re-fires the vision
// gate every sweep (BUG-C22-14). Receipts get their own longer TTL, shared
// with the legacy top-level analyzed-*.json pruner (BUG-C22-18).
const ANALYZED_RECEIPT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // 30d

/**
 * Single shared hash function for both the image filename sha and the
 * pending-<sha> marker sha. Hashes the base64 payload string EXACTLY as it
 * appears in the transcript (no trim/normalise/decode) so the two paths can
 * never diverge.
 */
export function hashPayload(base64Data) {
  return crypto.createHash('sha256').update(base64Data, 'utf8').digest('hex');
}

const REF_EXT_RE = /\.(png|jpe?g|gif|webp|bmp)(?:[?#].*)?$/i;
const EXT_MEDIA = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
};

// A loop, not `[...]+$`: that pattern retries from every character of a long punctuation run that does not end the text.
function trimEndOf(text, set) {
  let end = text.length;
  while (end > 0 && set.includes(text[end - 1])) end -= 1;
  return text.slice(0, end);
}

/**
 * Strips wrapping quotes / matching parens / trailing punctuation that an LLM
 * sometimes leaves on a path named in a prompt (e.g. `/tmp/x.png'.`,
 * `(/tmp/x.png).`, `"/tmp/x.png"`). The interior of the path is left alone.
 *
 * Strategy: try the original and several cleaned shapes; return the first one
 * that `fs.existsSync`s. Order is chosen to cover the common artefacts
 * without consuming a wrapping pair's close-bracket as "trailing punctuation":
 *   1. the raw value (a clean absolute path needs no stripping)
 *   2. strip a single trailing run of `.` `,` `;` `:` (cheap; covers `path.`)
 *   3. strip a matching wrapping pair (covers `"path"` and `'path'`)
 *   4. strip the wrapping pair AND any leftover trailing punct
 *      (covers `"/tmp/x.png".` and `'/tmp/x.png',`)
 *   5. strip a single trailing `)` `]` `}` (the open was a wrap; the close
 *      got left over after a stray final char) then strip the matching pair
 *      (covers `(/tmp/x.png).` where the `.` already ate the `)`)
 */
function stripPathNoise(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return value;
  const pairs = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
  const candidates = [];

  candidates.push(value);
  // (2) drop a soft trailing punct run only — won't consume a wrap-close.
  const noSoft = trimEndOf(value, '.,;:'); // won't eat a wrapping pair's close
  if (noSoft !== value) candidates.push(noSoft);
  // (3) drop a matching wrapping pair if both ends match.
  if (value.length >= 2) {
    const o = value[0];
    const c = value[value.length - 1];
    if (pairs[o] === c) candidates.push(value.slice(1, -1));
  }
  // (4) drop a wrapping pair, THEN any leftover trailing punct.
  if (value.length >= 2) {
    const o = value[0];
    const c = value[value.length - 1];
    if (pairs[o] === c) {
      const inner = value.slice(1, -1);
      const innerTrim = trimEndOf(inner, '.,;:)]}"\'');
      if (innerTrim !== inner) candidates.push(innerTrim);
      if (innerTrim !== value.slice(1, -1)) candidates.push(innerTrim);
    }
  }
  // (5) drop a soft trailing punct, THEN a matching wrapping pair (covers
  // `(/tmp/x.png).` — soft strip eats `.` then pair strip takes `()`).
  if (noSoft.length >= 2) {
    const o = noSoft[0];
    const c = noSoft[noSoft.length - 1];
    if (pairs[o] === c) candidates.push(noSoft.slice(1, -1));
  }

  const seen = new Set();
  for (const c of candidates) {
    if (!c || seen.has(c)) continue;
    seen.add(c);
    try {
      if (fs.existsSync(path.resolve(c))) return c;
    } catch {
      // ignore
    }
  }
  // No candidate resolved to a real file. Return the soft-stripped shape so
  // the caller at least gets a deterministic string and the existing "file
  // not found" branch reports the failure on the cleaned shape.
  return noSoft !== value ? noSoft : value;
}

/**
 * Turns --ref values (local paths and URLs named in the prompt) into markers.
 *
 * Pasted images hash their base64 payload; these have no payload to hash, so a local
 * file hashes its bytes and a URL hashes the URL string. The domains differ, but the
 * sha only has to be stable and unique — the gate matches pending-<sha> to
 * analyzed-<sha> by filename and never recomputes it. Still routed through
 * crypto.createHash here so this file remains the single owner of the hash.
 *
 * Tolerates absolute paths OUTSIDE the project root (a vision repro sometimes
 * points at a file outside `process.cwd()`), and strips wrapping quotes / trailing
 * punctuation that an LLM may leave on a path named in a prompt — see
 * stripPathNoise() above.
 *
 * Silently drops anything that is not an image ref or cannot be read: this feeds a
 * hook that must never wedge a prompt.
 */
export function resolveRefs(values) {
  const out = [];
  const seen = new Set();
  for (const raw of values ?? []) {
    const cleaned = stripPathNoise(raw);
    const match = REF_EXT_RE.exec(cleaned);
    if (!match) continue;
    const mediaType = EXT_MEDIA[match[1].toLowerCase()] ?? 'application/octet-stream';
    const isUrl = /^https?:\/\//i.test(cleaned);
    let sha;
    if (isUrl) {
      sha = crypto.createHash('sha256').update(cleaned, 'utf8').digest('hex');
    } else {
      let bytes;
      try {
        bytes = fs.readFileSync(path.resolve(cleaned));
      } catch {
        continue; // path named in the prompt but not present on disk: nothing to analyse
      }
      if (bytes.length > MAX_DECODED_BYTES) continue;
      sha = crypto.createHash('sha256').update(bytes).digest('hex');
    }
    if (seen.has(sha)) continue;
    seen.add(sha);
    out.push({ sha, mediaType, source: isUrl ? 'url' : 'path', value: cleaned });
  }
  return out;
}

function parseArgs(argv) {
  const opts = {
    session: null,
    detect: false,
    markPending: false,
    json: false,
    limit: DEFAULT_LIMIT,
    out: null,
    sessionId: null,
    refs: [],
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--session') {
      opts.session = argv[i + 1];
      i += 1;
    } else if (arg === '--detect') {
      opts.detect = true;
    } else if (arg === '--mark-pending') {
      opts.markPending = true;
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--limit') {
      const n = Number(argv[i + 1]);
      if (Number.isFinite(n) && n > 0) opts.limit = Math.floor(n);
      i += 1;
    } else if (arg === '--out') {
      opts.out = argv[i + 1];
      i += 1;
    } else if (arg === '--session-id') {
      opts.sessionId = argv[i + 1];
      i += 1;
    } else if (arg === '--ref') {
      const value = argv[i + 1];
      if (typeof value === 'string' && value.trim()) opts.refs.push(value.trim());
      i += 1;
    }
  }
  return opts;
}

function slugifyCwd(cwd) {
  // realpathSync collapses `/var` ↔ `/private/var` symlinks (and any other
  // platform-specific canonicalisation) so the slug we compute here is the
  // same string the Claude Code daemon uses to name the same sessions dir.
  // Without this, on macOS process.cwd() can be `/private/var/folders/...`
  // while the on-disk dir the daemon queries is `/var/folders/...`, and the
  // slugs drift apart — silent miss.
  let canonical = cwd;
  try {
    canonical = fs.realpathSync(cwd);
  } catch {
    // cwd may not exist (rare, e.g. a deleted-then-recreated cwd); fall back
    // to the raw path so the script still produces a deterministic slug.
  }
  return canonical.replace(/[^a-zA-Z0-9]/g, '-');
}

/**
 * How many newest candidates to scan before giving up on default discovery.
 *
 * The vision failure we're fixing here had the parent Claude Code spawning a
 * subagent whose own transcript is the newest file in the sessions dir — but
 * the subagent's transcript has zero images, while the parent's (older) one
 * has the pasted image. Picking the *very* newest mtime alone returns the
 * subagent's empty transcript and silently drops the image.
 *
 * The fix is a bounded newest-first walk: scan at most the N newest .jsonl
 * candidates and pick the first one that actually contains an image block. N
 * is kept small on purpose: this hook fires on every UserPromptSubmit, so we
 * refuse to do an unbounded directory walk or a full-content parse of every
 * candidate. Pinned via DISCOVERY_SCAN_BOUND so the test suite can verify
 * the bound is enforced (TASK-006 case 7).
 */
const DISCOVERY_SCAN_BOUND = 5;

/** Cheap "does this transcript look like it has any image blocks?" check.
 *
 * Reads at most 64 KiB from the head of the file (peeks via fs.read with a
 * bounded length — no full-content parse, no JSON.parse) and looks for the
 * `"type":"image"` JSON property the extractor uses to recognise pasted
 * image blocks. False negatives are tolerated: the caller treats a miss as
 * "not image-bearing" and moves on to the next candidate. False positives
 * are NOT tolerated silently: the caller MUST confirm with a full parse
 * (extractImageBlocks), because a transcript's text or sibling keys can
 * legitimately contain the literal substring `"type":"image"` without any
 * real image block — see the fall-through in discoverSessionFile().
 */
function transcriptHasImageHead(filePath) {
  let fd = null;
  try {
    fd = fs.openSync(filePath, 'r');
    const stats = fs.fstatSync(fd);
    const bytesToRead = Math.min(stats.size, 64 * 1024);
    if (bytesToRead <= 0) return false;
    const buf = Buffer.alloc(bytesToRead);
    fs.readSync(fd, buf, 0, bytesToRead, 0);
    // The extractor emits JSONL with each line as one JSON object; the
    // pasted-image property is `"type":"image"` (no spaces — same shape
    // Claude Code writes today). Match both `"type":"image"` and the
    // canonical-with-spaces shape for resilience.
    return buf.includes(Buffer.from('"type":"image"'))
      || buf.includes(Buffer.from('"type": "image"'));
  } catch {
    return false;
  } finally {
    if (fd !== null) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
  }
}

/**
 * Pick a transcript .jsonl to scan for images.
 *
 * Returns `{ path, scanned }` where `scanned` is the ordered list of
 * candidates the bounded walk actually inspected (newest-first, capped at
 * DISCOVERY_SCAN_BOUND). On success `path` is the first candidate whose
 * full JSONL parse yielded at least one image block. On failure `path` is
 * `null` and `scanned` still carries the candidates that were checked so
 * the caller can emit an explicit `STATUS: NO_IMAGE` message that names
 * them.
 *
 * The head-peek is a cheap prefilter, not a promise. A transcript can pass
 * the head-peek (its raw bytes contain the literal substring `"type":"image"`)
 * and still parse to ZERO real image blocks — e.g., a log line that quotes
 * the JSON shape, or a sibling top-level key/value pair where `"type":"image"`
 * appears as structural bytes. In that case we fall through to the next
 * bounded candidate instead of early-stopping. Without this, main() prints
 * a silent imageCount: 0 and never reaches the explicit NO_IMAGE branch the
 * vision router relies on to tell "tried, no images" from a real failure.
 *
 * The sessions root honours `CLAUDE_CONFIG_DIR` when set (the standard
 * Claude Code env var) so contributors / tests can redirect the lookup
 * without touching `~/.claude`. Default stays `os.homedir()/.claude` so
 * production behaviour is unchanged.
 */
function discoverSessionFile(cwd) {
  const slug = slugifyCwd(cwd);
  const configRoot = process.env.CLAUDE_CONFIG_DIR
    ? path.resolve(process.env.CLAUDE_CONFIG_DIR)
    : path.join(os.homedir(), '.claude');
  const dir = path.join(configRoot, 'projects', slug);

  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return { path: null, scanned: [] };
  }

  const candidates = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
    const full = path.join(dir, entry.name);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    candidates.push({ full, mtimeMs: stat.mtimeMs });
  }
  // Newest first, bounded.
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const bounded = candidates.slice(0, DISCOVERY_SCAN_BOUND);
  const scanned = bounded.map((c) => path.basename(c.full));

  for (const candidate of bounded) {
    if (!transcriptHasImageHead(candidate.full)) continue;
    // The head-peek is a cheap prefilter, not a promise: a transcript can
    // contain the literal substring `"type":"image"` in prose (e.g., a log
    // line that quotes the JSON shape, or a sibling top-level key/value pair
    // where `"type":"image"` appears as structural bytes) yet parse to ZERO
    // real image blocks. The full JSONL parse is the gate — a zero-block
    // result must fall through to the next bounded candidate instead of
    // early-stopping. Otherwise main() prints a silent imageCount: 0 and
    // never reaches the explicit NO_IMAGE branch the vision router relies
    // on to tell "tried, no images" from a real failure.
    const lines = readLines(candidate.full);
    const blocks = extractImageBlocks(lines);
    if (blocks.length > 0) {
      return { path: candidate.full, scanned };
    }
  }
  return { path: null, scanned };
}

function readLines(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    return [];
  }
  return raw.split('\n').filter((line) => line.trim().length > 0);
}

/**
 * Deepest content-blocks nesting the collector walks. 1 covers the flat
 * message.content[] / attachment.prompt[] arrays; 2 covers the real-world
 * tool_result nesting (message.content[i].content[]); 3 is a cheap safety
 * bound — deeper structures are not a Claude Code shape and are ignored.
 */
const MAX_BLOCK_WALK_DEPTH = 3;

/**
 * Collects base64 image blocks from one content-blocks array. Real Claude
 * Code transcripts nest images in more than one place (verified against real
 * session transcripts 2026-09-11 — the pre-fix parser only saw the flat
 * shape and extracted NOTHING from real paste/tool-image traffic):
 *   A. message.content[i] = { type: 'image', source: { type: 'base64', … } }
 *   C. message.content[i] = { type: 'tool_result', content: [ { type: 'image', … } ] }
 * Blocks that carry their own `content` array (tool_result etc.) are walked
 * one level deeper, bounded by MAX_BLOCK_WALK_DEPTH.
 */
function collectImageBlocksFromContent(content, lineIndex, blocks, depth) {
  if (!Array.isArray(content) || depth > MAX_BLOCK_WALK_DEPTH) return;
  for (const block of content) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'image') {
      const source = block.source;
      if (!source || source.type !== 'base64') continue;
      const mediaType = source.media_type;
      const data = source.data;
      if (typeof mediaType !== 'string' || typeof data !== 'string' || !data) continue;
      blocks.push({ mediaType, data, lineIndex });
    } else if (Array.isArray(block.content)) {
      collectImageBlocksFromContent(block.content, lineIndex, blocks, depth + 1);
    }
  }
}

/**
 * Parses each JSONL line independently. A malformed line is skipped via its
 * own try/catch and never throws out to the caller.
 *
 * Envelope shapes collected per line (real-transcript evidence 2026-09-11):
 *   A/C. the API message envelope — flat image blocks, plus tool_result
 *        blocks that nest theirs one level down (see the collector above).
 *   B.   pasted images arrive in a TOP-LEVEL attachment envelope, NOT in
 *        message.content: attachment.prompt[] is the content-blocks array
 *        (attachment.content accepted defensively for the same reason).
 * The same payload appearing in two envelopes (attachment + the later user
 * message) dedupes by sha in selectImages().
 */
function extractImageBlocks(lines) {
  const blocks = [];
  for (let i = 0; i < lines.length; i += 1) {
    try {
      const obj = JSON.parse(lines[i]);
      collectImageBlocksFromContent(obj?.message?.content, i, blocks, 1);
      const attachment = obj?.attachment;
      if (attachment && typeof attachment === 'object') {
        collectImageBlocksFromContent(attachment.prompt, i, blocks, 1);
        collectImageBlocksFromContent(attachment.content, i, blocks, 1);
      }
    } catch {
      // malformed line: skip and continue
    }
  }
  return blocks;
}

/**
 * Filters to the allowlisted media types, dedupes by sha (content-addressed —
 * same payload always produces the same key), and orders most-recent-first.
 */
function selectImages(blocks, limit) {
  const allowed = blocks.filter((b) => MEDIA_EXT[b.mediaType]);
  const bySha = new Map();
  for (const block of allowed) {
    const sha = hashPayload(block.data);
    bySha.set(sha, { sha, mediaType: block.mediaType, data: block.data, lineIndex: block.lineIndex });
  }
  const deduped = Array.from(bySha.values());
  deduped.sort((a, b) => b.lineIndex - a.lineIndex);
  return deduped.slice(0, limit);
}

function pruneImageFiles(outDir) {
  let entries;
  try {
    entries = fs.readdirSync(outDir, { withFileTypes: true });
  } catch {
    return;
  }
  const imageFiles = entries
    .filter((e) => e.isFile() && /^[0-9a-f]{64}\.(png|jpg|gif|webp)$/.test(e.name))
    .map((e) => {
      const full = path.join(outDir, e.name);
      let mtimeMs = 0;
      try {
        mtimeMs = fs.statSync(full).mtimeMs;
      } catch {
        // ignore
      }
      return { full, mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  for (const f of imageFiles.slice(RETENTION_MAX_IMAGE_FILES)) {
    try {
      fs.unlinkSync(f.full);
    } catch {
      // ignore
    }
  }

  // BUG-C22-18: legacy top-level analyzed-<sha>.json receipts match neither
  // pruner and never converge — remove them once past the shared receipt TTL.
  // Safe: isAlreadyAnalyzed() only reads receipts INSIDE marker dirs; nothing
  // consults the top-level orphans.
  const now = Date.now();
  for (const e of entries) {
    if (!e.isFile() || !e.name.startsWith('analyzed-') || !e.name.endsWith('.json')) continue;
    try {
      const full = path.join(outDir, e.name);
      if (now - fs.statSync(full).mtimeMs > ANALYZED_RECEIPT_MAX_AGE_MS) {
        fs.unlinkSync(full);
      }
    } catch {
      // ignore
    }
  }
}

function pruneMarkerDirs(outDir) {
  let entries;
  try {
    entries = fs.readdirSync(outDir, { withFileTypes: true });
  } catch {
    return;
  }
  const now = Date.now();
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const full = path.join(outDir, entry.name);
    let mtimeMs;
    try {
      mtimeMs = fs.statSync(full).mtimeMs;
    } catch {
      continue;
    }
    if (now - mtimeMs > MARKER_MAX_AGE_MS) {
      // BUG-C22-14: a dir holding an analyzed-<sha>.json receipt younger than
      // the receipt TTL is kept — deleting it would erase the only record
      // isAlreadyAnalyzed() reads and re-arm the vision gate every sweep.
      if (hasLiveAnalyzedReceipt(full, now)) continue;
      try {
        fs.rmSync(full, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }
}

// Returns true when the marker dir still carries an analyzed-<sha>.json receipt
// inside its TTL — the receipt outlives the 24h dir sweep so the analyzed-sha
// filter keeps suppressing re-arms until the receipt itself ages out.
function hasLiveAnalyzedReceipt(markerDir, now) {
  let names;
  try {
    names = fs.readdirSync(markerDir);
  } catch {
    return false;
  }
  for (const name of names) {
    if (!name.startsWith('analyzed-') || !name.endsWith('.json')) continue;
    try {
      const mtimeMs = fs.statSync(path.join(markerDir, name)).mtimeMs;
      if (now - mtimeMs <= ANALYZED_RECEIPT_MAX_AGE_MS) return true;
    } catch {
      // ignore
    }
  }
  return false;
}

function printResult(opts, result) {
  if (opts.json) {
    console.log(JSON.stringify(result));
    return;
  }
  console.log(`imageCount: ${result.imageCount}`);
  for (const img of result.images) {
    if (img.path) console.log(img.path);
  }
}

/**
 * Surface a non-silent refusal when default discovery couldn't find an
 * image-bearing transcript. The caller (vision-router.sh) relies on this to
 * distinguish "nothing to analyse" from a real failure, so we always print
 * the message — both in `--json` (via a STATUS: NO_IMAGE marker line that
 * the contract layer can read) and in human-readable mode.
 */
function emitNoImage(scanned, sessionId, opts) {
  const names = scanned.length > 0 ? scanned.join(', ') : '(empty)';
  if (opts.json) {
    // Two-line shape: the first is machine-parseable (imageCount: 0, images: []),
    // the second is the explicit refusal marker so callers/tests can assert on it
    // without parsing the array contents.
    console.log(JSON.stringify({ imageCount: 0, sessionId, images: [] }));
    console.log(`STATUS: NO_IMAGE scanned=${names}`);
    return;
  }
  console.log(`STATUS: NO_IMAGE scanned=${names}`);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cwd = process.cwd();

  const discovery = opts.session
    ? { path: path.resolve(opts.session), scanned: [] }
    : discoverSessionFile(cwd);
  const sessionPath = discovery.path;
  const scannedNames = discovery.scanned;
  const outDir = opts.out
    ? path.resolve(opts.out)
    : path.join(cwd, '.ukit', 'storage', 'cache', 'vision');

  const sessionId = opts.sessionId
    || (sessionPath ? path.basename(sessionPath, path.extname(sessionPath)) : 'default');

  // Default discovery could not find an image-bearing transcript within the
  // bounded scan — surface an explicit refusal instead of a silent zero so
  // the caller can tell "tried, no images" from a real failure. Explicit
  // --session still bypasses this: the caller knows what they asked for.
  if (!sessionPath) {
    if (scannedNames.length > 0) {
      emitNoImage(scannedNames, sessionId, opts);
    } else {
      // No candidates at all (sessions dir missing or empty). Preserve the
      // original zero-output behaviour so existing callers don't see a new
      // refusal shape for a pre-existing "no home / no projects" case.
      printResult(opts, { imageCount: 0, sessionId, images: [] });
    }
    return;
  }

  const lines = readLines(sessionPath);
  const blocks = extractImageBlocks(lines);
  const markerDir = path.join(outDir, sessionId);
  // selectImages() picks the most recent N images from the WHOLE transcript, so a resolved
  // image never falls out of that window on its own — without this filter, --mark-pending
  // (called on every prompt by vision-router.sh) would re-arm pending-<sha>.json for the same
  // already-analyzed image forever, re-triggering the vision hint/gate on unrelated prompts.
  // A sha with an existing analyzed-<sha>.json receipt is a closed, content-addressed case:
  // identical bytes already produced that analysis, so skipping it loses no information.
  const isAlreadyAnalyzed = (sha) => fs.existsSync(path.join(markerDir, `analyzed-${sha}.json`));
  const allSelected = selectImages(blocks, opts.limit);
  const allRefs = resolveRefs(opts.refs);
  const selected = allSelected.filter((img) => !isAlreadyAnalyzed(img.sha));
  const refs = allRefs.filter((ref) => !isAlreadyAnalyzed(ref.sha));
  // Closed cases reported back so callers (vision-router.sh) can stay silent on them:
  // a sha with an analyzed-<sha>.json receipt needs no new dispatch, and without this
  // list the caller cannot tell "already analyzed" from "never resolved".
  const alreadyAnalyzed = [
    ...allSelected.filter((img) => isAlreadyAnalyzed(img.sha)).map((img) => ({ sha: img.sha, source: 'pasted' })),
    ...allRefs.filter((ref) => isAlreadyAnalyzed(ref.sha)).map((ref) => ({ sha: ref.sha, source: ref.source, ref: ref.value })),
  ];

  // --detect is report-only, so it must not short-circuit --mark-pending when both are
  // passed together. vision-router.sh combines them; short-circuiting here would arm
  // nothing and leave every image unmarked.
  if (opts.detect && !opts.markPending) {
    printResult(opts, { imageCount: selected.length + refs.length, sessionId, images: [], alreadyAnalyzed });
    return;
  }

  if (opts.markPending) {
    if (selected.length > 0 || refs.length > 0) {
      try {
        fs.mkdirSync(markerDir, { recursive: true });
      } catch (err) {
        process.stderr.write(`extract-image: failed to create marker dir ${markerDir}: ${err.message}\n`);
        printResult(opts, { imageCount: 0, sessionId, images: [] });
        return;
      }
    }

    // Idempotent unread pending (SPEC FR-M5-001/002 §7):
    // an existing pending-<sha>.json is UNREAD AUTHORITY — it is never overwritten,
    // refreshed (no new ts), or reported as newly armed. Creation is EXCLUSIVE
    // (`wx`), so a concurrent sweep cannot double-arm the same sha: the loser gets
    // EEXIST and reports alreadyPending instead of NEW.
    const newlyArmed = [];
    const alreadyPending = [];
    const pendingDiagnostics = [];

    // Does the marker already exist? Never throws. An unreadable/corrupt body is
    // retained byte-identically and surfaced as a bounded diagnostic — it can never
    // be repaired into a fresh arm, and it never fabricates an analyzed receipt.
    const inspectExistingMarker = (markerPath, sha) => {
      try {
        fs.readFileSync(markerPath);
      } catch (err) {
        if (err && err.code === 'ENOENT') return false;
        // EACCES / EISDIR / anything else: the marker may well exist but we cannot
        // verify it. Preserve the bytes, diagnose, and do NOT re-arm.
        pendingDiagnostics.push({ sha, code: 'pending-marker-corrupt' });
        process.stderr.write(`ukit-vision: pending marker corrupt sha=${sha} retained\n`);
        return true;
      }
      // The bytes exist. A body that is not valid JSON is a half-write: retained and
      // diagnosed, still not NEW (the sha identity comes from the current input).
      let corrupt = false;
      try {
        JSON.parse(fs.readFileSync(markerPath, 'utf8'));
      } catch {
        corrupt = true;
      }
      if (corrupt) {
        pendingDiagnostics.push({ sha, code: 'pending-marker-corrupt' });
        process.stderr.write(`ukit-vision: pending marker corrupt sha=${sha} retained\n`);
      }
      return true;
    };

    const armMarker = (entry, marker) => {
      const markerPath = path.join(markerDir, `pending-${entry.sha}.json`);
      const receipt = { ...entry, path: markerPath, bytes: 0 };
      if (inspectExistingMarker(markerPath, entry.sha)) {
        alreadyPending.push(receipt);
        return;
      }
      try {
        fs.writeFileSync(markerPath, JSON.stringify(marker), { flag: 'wx' });
        newlyArmed.push(receipt);
      } catch (err) {
        if (err && err.code === 'EEXIST') {
          // Lost the exclusive-create race (or a marker appeared between the read
          // and the write): the winner owns the NEW report, we report alreadyPending.
          alreadyPending.push(receipt);
          return;
        }
        process.stderr.write(`extract-image: failed to write marker ${markerPath}: ${err.message}\n`);
      }
    };

    for (const img of selected) {
      armMarker(
        { sha: img.sha, mediaType: img.mediaType },
        { sha: img.sha, mediaType: img.mediaType, ts: Date.now(), sessionId },
      );
    }
    for (const ref of refs) {
      armMarker(
        { sha: ref.sha, mediaType: ref.mediaType, source: ref.source, ref: ref.value },
        {
          sha: ref.sha,
          mediaType: ref.mediaType,
          ts: Date.now(),
          sessionId,
          source: ref.source,
          ref: ref.value,
        },
      );
    }
    pruneMarkerDirs(outDir);
    // images[] invariant: marker receipts (bytes: 0, .json path) NEVER belong
    // here — they live in pendingMarkers[]. images[] is the materialized-only
    // shape; detect/mark-pending mode keeps it empty by definition.
    // imageCount/pendingMarkers[] count NEWLY ARMED markers only; an input whose
    // marker already existed is reported in the additive alreadyPending[] so the
    // router can stay silent without the local ref reading as unresolved.
    printResult(opts, {
      imageCount: newlyArmed.length,
      sessionId,
      images: [],
      pendingMarkers: newlyArmed,
      alreadyPending,
      pendingDiagnostics,
      alreadyAnalyzed,
    });
    return;
  }

  // default: decode + write image files
  if (selected.length > 0) {
    try {
      fs.mkdirSync(outDir, { recursive: true });
    } catch (err) {
      process.stderr.write(`extract-image: failed to create out dir ${outDir}: ${err.message}\n`);
      printResult(opts, { imageCount: 0, sessionId, images: [] });
      return;
    }
  }

  const images = [];
  for (const img of selected) {
    let decoded;
    try {
      decoded = Buffer.from(img.data, 'base64');
    } catch (err) {
      process.stderr.write(`extract-image: failed to decode image (sha=${img.sha}): ${err.message}\n`);
      continue;
    }
    if (decoded.length > MAX_DECODED_BYTES) {
      process.stderr.write(
        `extract-image: skipping oversized image (sha=${img.sha}, bytes=${decoded.length} > ${MAX_DECODED_BYTES})\n`
      );
      continue;
    }
    const ext = MEDIA_EXT[img.mediaType];
    const filePath = path.join(outDir, `${img.sha}.${ext}`);
    try {
      fs.writeFileSync(filePath, decoded);
    } catch (err) {
      process.stderr.write(`extract-image: failed to write ${filePath}: ${err.message}\n`);
      continue;
    }
    images.push({ sha: img.sha, path: filePath, mediaType: img.mediaType, bytes: decoded.length });
  }
  pruneImageFiles(outDir);
  // images[] invariant: every entry has bytes > 0 and a non-.json extension —
  // materialized image files only, never markers.
  printResult(opts, { imageCount: images.length, sessionId, images });
}

// Only run as a CLI. Importing this module (tests import resolveRefs/hashPayload) must
// not decode images, write markers, or prune the real cache as a side effect.
const invokedDirectly = (() => {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fs.realpathSync(entry) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  try {
    main();
    process.exitCode = 0;
  } catch (err) {
    process.stderr.write(`extract-image: unexpected error: ${err?.message ?? err}\n`);
    process.exitCode = 0;
  }
}
