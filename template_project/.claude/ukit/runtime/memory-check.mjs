// memoryCheck.js — memory rules + deterministic checker for memory source files
// (3.5.4). ONE file, node: builtins only, shipped byte-identical as
// template_project/.claude/ukit/runtime/memory-check.mjs (the PostToolUse advisory
// and Codex-less hosts use the mirror; `ukit memory check` and the record write
// gate use this copy). The recall engine and the secret scanner are injected, so
// there is exactly one tokenizer and one scanner. Async fs only; never throws.
//
//   violation (exit 1)                       warning (exit 0)
//   core-over-lines / core-over-bytes        no-evidence (bullet names no existing
//   line-too-long (core) / bullet-too-long     file path or commit)
//   secret-detected / near-duplicate
//   unknown-supersedes / duplicate-id
//
// no-evidence is only a warning for markdown: pre-3.5.4 notes without a path are
// not rejected retroactively. Record writes (writeGate.js) enforce it.
import fsp from 'node:fs/promises';
import path from 'node:path';

// Caps. Measured on the live corpus before the split: longest hand-written
// bullet 1315 chars, longest record text 114, episodes sliced to 900.
export const RECORD_TEXT_MAX = 1200;
export const CORE_MAX_LINES = 150;
export const CORE_MAX_BYTES = 12000; // "12 KB" core cap, decimal so 12,000 is a hard number
export const CORE_LINE_MAX = 400; // one line per item in the core
export const DETAIL_BULLET_MAX = 1500; // verbatim detail bullets in docs/memory/*
export const CORE_FILE = 'docs/MEMORY.md';

// Lexical near-duplicate: Jaccard over the BM25 tokens. Measured (3.5.4) on
// docs/MEMORY.md (68 notes) + live records: the highest similarity between two
// distinct hand-written notes is 0.250 (markdown/markdown), 0.080 (markdown/
// record); 0.80 flags only near-restatements. Generated "Verification pattern
// ... failed N x" records reach 0.917 with each other, so generated writers are
// exempt in writeGate.js (GENERATED_CREATORS) and never rejected.
export const NEAR_DUP_JACCARD = 0.8;
export const NEAR_DUP_MIN_TOKENS = 6;

// Machine-generated writers: templated text, expected to resemble each other.
export const GENERATED_CREATORS = Object.freeze(new Set([
  'episode-hook', 'propose', 'learning-observe', 'learning-candidate',
  'delta-overlay', 'migration', 'system', 'observe',
]));

export function jaccard(aSet, bSet) {
  if (aSet.size === 0 || bSet.size === 0) return 0;
  let inter = 0;
  for (const t of aSet) if (bSet.has(t)) inter += 1;
  return inter / (aSet.size + bSet.size - inter);
}

// The tokenizer drops one-character words, so "room A" / "room B" or "floor 1" /
// "floor 2" give the same token set although they state different facts. A lone
// digit or capital letter names a thing: notes that differ in one are distinct.
const LONE_ID_RE = /(?<![\p{L}\p{M}\p{N}._-])[A-Za-z0-9](?![\p{L}\p{M}\p{N}_-]|\.[\p{L}\p{N}])/gu;
// Not names: a leading list marker, an "A" or "I" that opens a sentence, the zeros of "08".
const plainNote = (text) => String(text ?? '').normalize('NFC')
  .replace(/^\s*(?:[-*+•]\s+)?(?:\d+[.)]\s+)?/, '');
function loneIds(text) {
  const plain = plainNote(text)
    .replace(/(^|[.!?]\s+)[AI](?=\s+\p{Ll})/gu, '$1')
    .replace(/(?<![\p{L}\p{N}.,])0+(?=\d(?!\p{N}))/gu, '');
  const found = plain.match(LONE_ID_RE) ?? [];
  return { named: found.filter((c) => !/[a-z]/.test(c)), any: new Set(found.map((c) => c.toUpperCase())) };
}
// A capital in one note matches either case in the other ("room A" / "room a"); a lowercase
// letter alone ("open a file") names nothing.
const sameIds = (a, b) => a.named.every((c) => b.any.has(c)) && b.named.every((c) => a.any.has(c));

// Nor does the token set carry what a note claims: "not", "before" and "after" are
// stopwords, "1.05" and "C#" are cut apart, and one changed number barely moves the
// score. Notes that differ in a number, a negation, an order word or "C#"/"C++" are distinct.
const NEGATION_RE = /^(?:not|no|never|none|cannot|cant|dont|doesnt|didnt|isnt|arent|wont|shouldnt|mustnt|không|khong|chưa|chẳng|đừng|chớ|\p{L}+n['’]t)$/u;
const ORDER_WORDS = new Set(['before', 'after', 'trước', 'sau']);
function claims(text) {
  const plain = plainNote(text).toLowerCase();
  const numbers = (plain.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/^0+(?=\d)/, ''));
  const words = plain.match(/[\p{L}\p{M}'’]+/gu) ?? [];
  return JSON.stringify([
    [...new Set(numbers)].sort(),
    words.filter((w) => NEGATION_RE.test(w)).length,
    words.filter((w) => ORDER_WORDS.has(w)).sort(),
    [...new Set(plain.match(/(?<![\p{L}\p{N}])[a-z]{1,3}(?:\+\+|#)(?![\p{L}\p{N}])/gu) ?? [])].sort(),
  ]);
}

/**
 * findNearDuplicate(text, candidates, tokenize, threshold) -> { id, similarity } | null
 * candidates: [{ id, text }]. Notes under NEAR_DUP_MIN_TOKENS tokens are skipped
 * (a short note shares most of its tokens by chance).
 */
export function findNearDuplicate(text, candidates, tokenize, threshold = NEAR_DUP_JACCARD) {
  const a = new Set(tokenize(String(text ?? '')));
  if (a.size < NEAR_DUP_MIN_TOKENS) return null;
  const ids = loneIds(text);
  const said = claims(text);
  let best = null;
  for (const c of candidates) {
    const b = new Set(tokenize(String(c?.text ?? '')));
    if (b.size < NEAR_DUP_MIN_TOKENS) continue;
    const similarity = jaccard(a, b);
    if (similarity >= threshold && (!best || similarity > best.similarity) && sameIds(ids, loneIds(c.text)) && said === claims(c.text)) best = { id: c.id, similarity };
  }
  return best;
}

// Markdown supersession convention (honoured by recallEngine.parseMarkdownBullets):
//   [id: slug]          names a bullet (slug = [a-z0-9][a-z0-9._-]*)
//   [supersedes: slug]  the bullet replaces the bullet(s) so named; a record id (mem_…) retires that stored record
const RECORD_REF_RE = /^(?:mem_[0-9a-f]{12}|v1-[0-9a-f]{40})$/;
const MD_ID_RE = /\[id:\s*([a-z0-9][a-z0-9._-]*)\s*\]/gi;
// dir/file paths, or a bare file name with a known extension
const PATH_WORD_RE = /(?<![\w./@-])(?:[\w@.-]+\/)+[\w@.-]+(?::\d+)?|(?<![\w./@-])[\w-]+\.(?:m?js|cjs|json|md|sh|ya?ml|ts|py)\b/g;
const SHA_RE = /\b[0-9a-f]{7,40}\b/;

async function exists(root, rel) {
  const clean = rel.replace(/[:#].*$/, '').replace(/^\.\//, '');
  if (!clean || clean.startsWith('/') || clean.split('/').includes('..')) return false;
  try {
    await fsp.stat(path.join(root, clean));
    return true;
  } catch {
    return false;
  }
}

// A note is "about code" when it names a code token (camelCase, snake_case, call(),
// --flag, dotted config key). Owner preferences, process rules and release history
// name none, cannot point at a file, and never warn. The heading skip covers prose
// sections whose notes happen to mention a flag.
const CODE_TOKEN_RE = /\b[a-z]+[A-Z]\w*\b|\b[a-z0-9]+_[a-z0-9_]+\b|\b\w+\(\)|(?<![\w-])--[a-z][\w-]+|\b[a-z]+\.[a-z]+\.[a-z]\w*\b|\b[\w-]+\.(?:m?js|cjs|json|sh|ya?ml|ts)\b/;
const PROSE_HEADING_RE = /protocol|release history|preference|process|owner/i;
export function isCodeNote(doc) {
  return !PROSE_HEADING_RE.test(doc?.heading ?? '') && CODE_TOKEN_RE.test(doc?.text ?? '');
}

/** A bullet is evidenced when it names an existing project path (backticked) or a commit. */
export async function bulletNamesExistingFile(root, text) {
  // Parsed bullet text has its backticks stripped, so match path-shaped words.
  let tried = 0;
  for (const m of text.matchAll(PATH_WORD_RE)) {
    if (tried >= 12) break;
    tried += 1;
    if (await exists(root, m[0])) return true;
  }
  return SHA_RE.test(text) && /\b(commit|sha)\b/i.test(text);
}

const DETAIL_RE = /Detail:\s+(\S+\.md)/g;

/**
 * missingDetailPointers(root, text) -> [{ line, rel, why }]: core lines whose
 * `Detail: <file>.md` pointer escapes the project root or names a missing file.
 */
export async function missingDetailPointers(root, text) {
  const out = [];
  const base = path.resolve(root);
  const lines = String(text).split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    for (const m of lines[i].replace(/`/g, '').matchAll(DETAIL_RE)) {
      const abs = path.resolve(base, m[1]);
      if (abs !== base && !abs.startsWith(base + path.sep)) { out.push({ line: i + 1, rel: m[1], why: 'escapes the project root' }); continue; }
      try { await fsp.stat(abs); } catch { out.push({ line: i + 1, rel: m[1], why: 'does not exist' }); }
    }
  }
  return out;
}

/**
 * checkMemorySources(projectRoot, { sources, engine, scan, files }) ->
 *   { ok, violations: [{file,line,code,message}], warnings, stats }
 * sources: relative .md paths (normalizeMemorySources). engine: { tokenize,
 * parseMarkdownBullets }. scan: (text) -> { labels: string[] } (optional).
 * files: limit the report to these paths (every source is still read, so
 * cross-file duplicates and supersession slugs resolve).
 */
export async function checkMemorySources(projectRoot, { sources, engine, scan = null, files = null } = {}) {
  const root = path.resolve(projectRoot);
  const violations = [];
  const warnings = [];
  const stats = { files: 0, bullets: 0, coreLines: 0, coreBytes: 0 };
  const all = [];
  const raw = new Map();
  for (const rel of sources ?? []) {
    let text;
    try { text = await fsp.readFile(path.join(root, rel), 'utf8'); } catch { continue; }
    stats.files += 1;
    raw.set(rel, text);
    for (const doc of engine.parseMarkdownBullets(text, rel)) all.push({ ...doc, rel });
  }
  const focus = (rel) => !files || files.includes(rel);
  const add = (list, rel, line, code, message) => { if (focus(rel)) list.push({ file: rel, line, code, message }); };

  const core = raw.get(CORE_FILE);
  if (core !== undefined) {
    const lines = core.split(/\r?\n/);
    const lineCount = core.endsWith('\n') ? lines.length - 1 : lines.length;
    const bytes = Buffer.byteLength(core, 'utf8');
    stats.coreLines = lineCount;
    stats.coreBytes = bytes;
    if (lineCount > CORE_MAX_LINES) {
      add(violations, CORE_FILE, lineCount, 'core-over-lines',
        `core has ${lineCount} lines (max ${CORE_MAX_LINES}); merge items or move detail to docs/memory/`);
    }
    if (bytes > CORE_MAX_BYTES) {
      add(violations, CORE_FILE, 1, 'core-over-bytes',
        `core is ${bytes} bytes (max ${CORE_MAX_BYTES}); merge items or move detail to docs/memory/`);
    }
    for (const p of await missingDetailPointers(root, core)) {
      add(violations, CORE_FILE, p.line, 'missing-detail', `Detail pointer ${p.rel} ${p.why}; point at an existing file under docs/memory/`);
    }
    lines.forEach((line, i) => {
      if (/^[-*]\s/.test(line) && line.length > CORE_LINE_MAX) {
        add(violations, CORE_FILE, i + 1, 'line-too-long',
          `core item is ${line.length} chars (max ${CORE_LINE_MAX}); keep one line, move detail to docs/memory/`);
      }
    });
  }
  for (const [rel, text] of raw) {
    if (rel === CORE_FILE) continue;
    text.split(/\r?\n/).forEach((line, i) => {
      if (/^[-*]\s/.test(line) && line.length > DETAIL_BULLET_MAX) {
        add(violations, rel, i + 1, 'bullet-too-long', `bullet is ${line.length} chars (max ${DETAIL_BULLET_MAX}); split it`);
      }
    });
  }

  stats.bullets = all.length;
  const slugs = new Map();
  for (const [rel, text] of raw) {
    text.split('\n').forEach((line, i) => {
      for (const m of line.matchAll(MD_ID_RE)) {
        const slug = m[1].toLowerCase();
        if (slugs.has(slug)) add(violations, rel, i + 1, 'duplicate-id', `id "${slug}" already used at ${slugs.get(slug)}`);
        else slugs.set(slug, `${rel}:${i + 1}`);
      }
    });
  }
  for (const doc of all) {
    for (const slug of doc.supersedesSlugs ?? []) {
      if (!slugs.has(slug) && !RECORD_REF_RE.test(slug)) add(violations, doc.rel, doc.line, 'unknown-supersedes', `supersedes "${slug}" but no bullet has [id: ${slug}]`);
    }
    if (scan && focus(doc.rel)) {
      let labels = [];
      try { labels = scan(doc.text)?.labels ?? []; } catch { labels = []; }
      if (labels.length > 0) add(violations, doc.rel, doc.line, 'secret-detected', `secret-like value (${labels.join(', ')}); remove it`);
    }
    if (focus(doc.rel) && isCodeNote(doc) && !(await bulletNamesExistingFile(root, doc.text))) {
      add(warnings, doc.rel, doc.line, 'no-evidence', 'names no existing file path or commit; add the path this note is about');
    }
  }
  // A superseded bullet may legitimately resemble its replacement.
  const replaced = new Set();
  for (const doc of all) for (const s of doc.supersedesSlugs ?? []) { const t = slugs.get(s); if (t) replaced.add(t); }
  const live = all.filter((d) => !replaced.has(`${d.rel}:${d.line}`));
  const seen = new Set();
  const tokenCache = new Map();
  const memoTokenize = (t) => {
    let v = tokenCache.get(t);
    if (!v) { v = engine.tokenize(t); tokenCache.set(t, v); }
    return v;
  };
  for (let i = 0; i < live.length; i += 1) {
    if (!focus(live[i].rel)) continue;
    const dup = findNearDuplicate(live[i].text, live.slice(0, i).map((d) => ({ id: `${d.rel}:${d.line}`, text: d.text })), memoTokenize);
    if (dup && !seen.has(dup.id)) {
      seen.add(dup.id);
      add(violations, live[i].rel, live[i].line, 'near-duplicate',
        `${Math.round(dup.similarity * 100)}% lexical overlap with ${dup.id}; merge them or tag one [supersedes: <slug>]`);
    }
  }
  return { ok: violations.length === 0, violations, warnings, stats };
}

/** One advisory line for the first violation, '' when clean. */
export function formatCheckLine(res) {
  const v = res?.violations?.[0];
  if (!v) return '';
  const more = res.violations.length > 1 ? ` (+${res.violations.length - 1} more)` : '';
  return `[UKit memory] ${v.file}:${v.line} ${v.code}: ${v.message}${more}. Run \`ukit memory check\`.`;
}
