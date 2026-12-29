import fs from 'node:fs/promises';
import path from 'node:path';
import { writeFileAtomic } from './fileOps.js';

// Root-anchored (leading `/`) so the block only ignores project-root entries.
// Unanchored dir entries (`.claude/`) match same-named dirs at ANY depth and
// hid template_project/.claude from git — the C12 trap `ukit install` kept re-adding.
// Entries with an inner slash (`.claude/ukit/...`) are already root-anchored
// by gitignore semantics.
const UKIT_ENTRIES = [
  '/.cache/',
  // legacy: Antigravity adapter removed in v2.2.0; leftovers must stay ignored
  '/.antigravity/',
  '/.claude/',
  '/.codex/',
  '/.omp/',
  '/.ukit/',
  '/opencode.json',
  '/AGENTS.md',
  '/CLAUDE.md',
  '.claude/ukit/.ukit/',
  '.claude/ukit/permission-usage.json',
  '.claude/ukit/permission-audit.log',
  '.codex/settings.local.json',
];

const MARKER_START = '# UKit generated (do not edit)';
const MARKER_END = '# /UKit';

// The file is read and written one character per byte: rules saved in an ANSI code page come back exactly as they were.
const BOM = '\u00EF\u00BB\u00BF';
const isUtf16 = (content) => /^(\u00FF\u00FE|\u00FE\u00FF)/.test(content);

/*
 * Single source of truth for "where is the UKit block in this file".
 *
 * Both `ensureGitignore` and `removeGitignoreBlock` go through `parseGitignore`
 * + `locateBlock`. There is deliberately NO regex/substring notion of a marker
 * anywhere else in this module — historically the fast path used a substring
 * regex, the repair path used `line === MARKER`, and the entry guard used
 * `content.includes(...)`; those three disagreed and silently deleted user
 * lines that merely *contained* marker-like text.
 *
 * Documented behaviour:
 *  - A marker is ONLY a line that, after stripping a trailing `\r`, is exactly
 *    equal to MARKER_START / MARKER_END. `# UKit generated (do not edit) v2`
 *    or a marker with a trailing space is ordinary user content, everywhere.
 *  - Line endings: the file's *dominant* ending wins (CRLF only if CRLF pairs
 *    outnumber bare LFs; ties go to LF). A file is only ever rewritten when its
 *    content actually changes, and a rewrite normalises the whole file to that
 *    dominant ending — so a mixed-ending file converges after one normalising
 *    write.
 *  - Only the FIRST block is managed. Any further marker lines are treated as
 *    user content so a second, legitimate block — and every user line between
 *    the two — is never touched.
 */

/**
 * Detect the dominant line ending and split into `\r`-free lines.
 * @param {string} content
 * @returns {{ eol: string, lines: string[] }}
 */
function parseGitignore(rawContent) {
  const content = rawContent.startsWith(BOM) ? rawContent.slice(BOM.length) : rawContent;
  const crlfCount = (content.match(/\r\n/g) ?? []).length;
  const lfCount = (content.match(/\n/g) ?? []).length;
  const bareLfCount = lfCount - crlfCount;
  const eol = crlfCount > bareLfCount ? '\r\n' : '\n';
  const lines = content
    .split('\n')
    .map((line) => (line.endsWith('\r') ? line.slice(0, -1) : line));
  return { eol, lines };
}

/**
 * Locate the first UKit block at or after `from`, using exact-line equality only.
 *
 * The block spans `[startIdx, endIdx]` inclusive. The search for the closing
 * marker is bounded by the NEXT start marker, so an excision can never run past
 * a second block. If no end marker exists inside that bound the block is
 * "unterminated" (C92-C-01) and its excision boundary stops at the contiguous
 * run of canonical entries following the start marker — a `.gitignore` has no
 * marker where a deleted `# /UKit` should end, so only exact canonical-entry
 * lines provably written by UKit are managed. Everything else — blank lines,
 * user comments, stale or custom rules — is user content and is never spliced
 * out.
 *
 * @param {string[]} lines `\r`-free lines from {@link parseGitignore}
 * @param {number} [from]
 * @returns {{ startIdx: number, endIdx: number, terminated: boolean } | null}
 */
function locateBlock(lines, from = 0) {
  const startIdx = lines.indexOf(MARKER_START, from);
  if (startIdx === -1) return null;

  const next = lines.indexOf(MARKER_START, startIdx + 1);
  const bound = next === -1 ? lines.length : next;

  // Last end marker *within the bound* — consumes stray/duplicate end markers
  // that belong to this damaged block without reaching into the next one.
  let endIdx = -1;
  for (let i = startIdx + 1; i < bound; i += 1) {
    if (lines[i] === MARKER_END) endIdx = i;
  }

  const terminated = endIdx !== -1;
  if (terminated) {
    return { startIdx, endIdx, terminated };
  }

  // Unterminated: own only the contiguous canonical-entry run right after the
  // start marker. The canonical block is regenerated in full anyway, so this
  // run is information-free; stopping at the first non-entry line is what keeps
  // arbitrary user rules below the header safe (C92-C-01).
  let lastManaged = startIdx;
  while (lastManaged + 1 < bound && UKIT_ENTRIES.includes(lines[lastManaged + 1])) {
    lastManaged += 1;
  }
  return { startIdx, endIdx: lastManaged, terminated };
}

export async function ensureGitignore(projectRoot) {
  const gitignorePath = path.join(projectRoot, '.gitignore');

  let content = '';
  try {
    content = await fs.readFile(gitignorePath, 'latin1');
  } catch (error) {
    // Only ENOENT means "no .gitignore yet". An unreadable file (EACCES, EISDIR…)
    // exists: treating it as empty would overwrite the owner's rules.
    if (error?.code !== 'ENOENT') return false;
  }
  if (isUtf16(content)) {
    // What `echo x > .gitignore` writes in Windows PowerShell. Git cannot read it, and adding our lines would destroy it.
    console.warn('[UKit] Warning: .gitignore is saved as UTF-16, which git cannot read — left untouched. Save it as UTF-8, then run `ukit install`.');
    return false;
  }

  const bom = content.startsWith(BOM) ? BOM : '';
  const { eol, lines } = parseGitignore(content);
  const blockLines = [MARKER_START, ...UKIT_ENTRIES, MARKER_END];
  const block = locateBlock(lines);

  let nextLines;
  if (block) {
    // Splice the canonical block over the located one, in place. Well-formed,
    // unterminated and stray-end-marker blocks all take this one path — a
    // well-formed, current block simply splices to identical content and is
    // caught by the `next === content` no-op check below, which is what makes
    // repeated calls converge.
    nextLines = [
      ...lines.slice(0, block.startIdx),
      ...blockLines,
      ...lines.slice(block.endIdx + 1),
    ];
  } else {
    // No marker block — check if entries are already present as active
    // (non-comment) lines. Must filter out comment lines to avoid
    // false-negatives like "# placeholder .claude/ukit/.ukit/" matching the
    // entry check and incorrectly skipping the block insertion.
    const activeLines = lines
      .map((l) => l.trim())
      .filter((trimmed) => trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('!'));
    const missing = UKIT_ENTRIES.filter((e) => !activeLines.some((l) => l === e));
    if (missing.length === 0) {
      return false;
    }

    // Append the marker block after the existing content.
    const head = [...lines];
    while (head.length > 0 && head[head.length - 1].trim() === '') head.pop();
    nextLines = head.length > 0
      ? [...head, '', ...blockLines, '']
      : [...blockLines, ''];
  }

  const next = bom + nextLines.join(eol);
  if (next === content) {
    return false; // already up to date
  }
  await writeFileAtomic(gitignorePath, Buffer.from(next, 'latin1'));
  return true;
}

/**
 * Remove the UKit-managed block(s) from .gitignore.
 * Called by uninstall to leave the project in a clean state.
 *
 * Uses the same detection helpers as `ensureGitignore`, so anything
 * `ensureGitignore` can write (including a CRLF-joined block) is removable, and
 * a line that merely contains marker-like text is never matched.
 *
 * @returns {boolean} true if a block was found and removed
 */
export async function removeGitignoreBlock(projectRoot) {
  const gitignorePath = path.join(projectRoot, '.gitignore');

  let content = '';
  try {
    content = await fs.readFile(gitignorePath, 'latin1');
  } catch {
    return false; // no .gitignore — nothing to remove
  }

  const bom = content.startsWith(BOM) ? BOM : '';
  const { eol, lines } = parseGitignore(content);

  let result = lines;
  let cursor = 0;
  let removed = false;
  for (;;) {
    const block = locateBlock(result, cursor);
    if (!block) break;
    removed = true;

    // Drop the blank separator line that ensureGitignore prepended.
    let from = block.startIdx;
    if (from > 0 && result[from - 1] === '') from -= 1;

    result = [...result.slice(0, from), ...result.slice(block.endIdx + 1)];
    cursor = from;
  }

  if (!removed) {
    return false; // no UKit block present
  }

  // Not trimEnd(): it would take the last byte of a line ending in "à" (C3 A0) for a space.
  const joined = result.join(eol).replace(/[ \t\r\n\v\f]+$/, '');
  await writeFileAtomic(gitignorePath, Buffer.from(joined ? bom + joined + eol : '', 'latin1'));
  return true;
}
