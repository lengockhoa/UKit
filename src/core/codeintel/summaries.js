import fs from 'node:fs/promises';
import path from 'node:path';

import { getSyntaxProvider, IndexFileSyntaxProvider } from './providers.js';
import { resolveProjectPathReal } from '../fileOps.js';

// Deterministic extractive summaries (SPEC §7/§8, CI-304) — the L3 detail tier.
// No model calls, no clock/random, no new deps. File reads are bounded to the
// first MAX_READ_LINES lines; extraction is pure text scanning over docblocks,
// declaration regexes, and the index-file symbol provider.

const MAX_READ_LINES = 200;
const DEFAULT_MAX_CHARS = 240;
const DEFAULT_SYMBOL_MAX_CHARS = 160;
const DEFAULT_MAX_SYMBOLS = 8;

const DECL_RE = /^\s*(?:export\s+default\s+|export\s+)?(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/;

async function readHead(rootDir, relPath) {
  try {
    // Post-realpath containment: a symlinked path that passes the lexical
    // check but resolves outside the root must never reach fs.readFile.
    const abs = await resolveProjectPathReal(rootDir, relPath);
    if (!abs) return null;
    const content = await fs.readFile(abs, 'utf8');
    return { content, lines: content.split('\n').slice(0, MAX_READ_LINES), bytes: Buffer.byteLength(content, 'utf8') };
  } catch {
    return null;
  }
}

// Extract the first sentence of a docblock: with `endIndex` omitted, reads the
// leading file-level docblock at the top of `lines`; with `endIndex`, finds the
// docblock ending right before a declaration line (lines above decl passed in).
function docblockFirstSentence(lines, endIndex = lines.length) {
  if (endIndex === lines.length) {
    // File-level lane: the docblock must start at (or near) the top of file.
    let start = 0;
    while (start < lines.length && (lines[start].trim() === '' || lines[start].startsWith('#!'))) start += 1;
    const first = (lines[start] ?? '').trim();
    const isBlock = first.startsWith('/*');
    const isLine = first.startsWith('//');
    if (!isBlock && !isLine) return null;
    const block = [];
    if (isLine) {
      for (let i = start; i < lines.length; i += 1) {
        const t = lines[i].trim();
        if (!t.startsWith('//')) break;
        block.push(t.replace(/^\/\/+\s?/, ''));
      }
    } else {
      for (let i = start; i < lines.length; i += 1) {
        const t = lines[i].trim();
        block.push(t.replace(/^\/\*\*?\s?/, '').replace(/\*\/\s?$/, '').replace(/^\*\s?/, ''));
        if (t.endsWith('*/')) break;
      }
    }
    const text = block.join(' ').replace(/\s+/g, ' ').trim();
    const m = text.match(/^.+?[.!?](?:\s|$)/);
    return (m ? m[0] : text).trim();
  }

  // Find the last docblock ending at or before endIndex, scanning backwards
  // for a '*/' terminator so decl-adjacent blocks are preferred.
  let end = -1;
  for (let i = Math.min(endIndex, lines.length) - 1; i >= 0; i -= 1) {
    const t = lines[i].trim();
    if (t === '' || t.startsWith('//') || t.startsWith('/*') || t.startsWith('*') || t.endsWith('*/')) {
      if (t.endsWith('*/')) { end = i; break; }
      if (t.startsWith('//')) { end = i; break; }
      continue;
    }
    break;
  }
  if (end < 0) return null;

  const block = [];
  const tail = lines[end].trim();
  if (tail.startsWith('//')) {
    for (let i = end; i >= 0; i -= 1) {
      const t = lines[i].trim();
      if (!t.startsWith('//')) break;
      block.unshift(t.replace(/^\/\/+\s?/, ''));
    }
  } else {
    for (let i = end; i >= 0; i -= 1) {
      const t = lines[i].trim();
      const isBoundary = t.startsWith('/**') || t.startsWith('/*');
      block.unshift(t.replace(/^\/\*\*?\s?/, '').replace(/\*\/\s?$/, '').replace(/^\*\s?/, ''));
      if (isBoundary) break;
    }
  }

  const text = block.join(' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const m = text.match(/^.+?[.!?](?:\s|$)/);
  return (m ? m[0] : text).trim();
}

// Truncate on a word boundary — never mid-word.
function truncateWords(text, maxChars) {
  if (text.length <= maxChars) return text;
  const slice = text.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  // The cut already sits on a word boundary when the next char is whitespace.
  const onBoundary = /\s/.test(text[maxChars]);
  const cut = onBoundary ? slice : lastSpace > 0 ? slice.slice(0, lastSpace) : slice;
  return cut.trimEnd();
}

// Regex fallback when the index symbols artifact is absent — bounded, dep-free.
function scanDeclarations(lines, maxSymbols) {
  const names = [];
  for (const line of lines) {
    const m = line.match(DECL_RE);
    if (m && !names.includes(m[1])) names.push(m[1]);
    if (names.length >= maxSymbols) break;
  }
  return names;
}

async function symbolNames(rootDir, relPath, lines, maxSymbols) {
  try {
    let provider = getSyntaxProvider(relPath);
    // The registry's built-in 'index-file' provider is bound to process.cwd()
    // at ensureBuiltins() time — rebind it to this call's rootDir so summaries
    // read the project index even when cwd differs (or supports() failed).
    if (!provider || provider.name === 'index-file') {
      provider = new IndexFileSyntaxProvider({ rootDir });
    }
    const syms = await provider.symbols(relPath);
    if (Array.isArray(syms) && syms.length > 0) {
      return syms.slice(0, maxSymbols).map((s) => s.name).filter(Boolean);
    }
  } catch {
    // provider failure falls through to the regex lane — never throws
  }
  return scanDeclarations(lines, maxSymbols);
}

/**
 * summarizeFile(rootDir, relPath, { maxSymbols=8, maxChars=240 })
 *   → { path, summary, symbolCount, bytes } | null
 *
 * Extractive summary: leading docblock first sentence + top symbol names.
 * Falls back to a path/size description for docblock-free files. Returns null
 * only when the file cannot be read. Deterministic across calls.
 */
export async function summarizeFile(rootDir, relPath, opts = {}) {
  if (!relPath || typeof relPath !== 'string') return null;
  const maxChars = typeof opts.maxChars === 'number' ? opts.maxChars : DEFAULT_MAX_CHARS;
  const maxSymbols = typeof opts.maxSymbols === 'number' ? opts.maxSymbols : DEFAULT_MAX_SYMBOLS;

  const head = await readHead(rootDir, relPath);
  if (!head) return null;

  const parts = [];
  const doc = docblockFirstSentence(head.lines);
  if (doc) parts.push(doc);

  const names = await symbolNames(rootDir, relPath, head.lines, maxSymbols);
  if (names.length > 0) parts.push(`exports: ${names.join(', ')}`);

  const summary = parts.length > 0
    ? parts.join(' — ')
    : `${relPath} (${head.bytes} bytes)`;

  return {
    path: relPath,
    summary: truncateWords(summary, maxChars),
    symbolCount: names.length,
    bytes: head.bytes,
  };
}

/**
 * summarizeSymbol(rootDir, relPath, symbolName, { maxChars=160 })
 *   → { path, symbol, summary } | null
 *
 * Docblock-above-decl + the declaration signature line. Null when the file is
 * unreadable or the symbol is absent. Deterministic.
 */
export async function summarizeSymbol(rootDir, relPath, symbolName, opts = {}) {
  if (!relPath || !symbolName) return null;
  const maxChars = typeof opts.maxChars === 'number' ? opts.maxChars : DEFAULT_SYMBOL_MAX_CHARS;

  const head = await readHead(rootDir, relPath);
  if (!head) return null;

  const declIndex = head.lines.findIndex((line) => {
    const m = line.match(DECL_RE);
    return m && m[1] === symbolName;
  });
  if (declIndex < 0) return null;

  const signature = head.lines[declIndex].trim();
  const doc = docblockFirstSentence(head.lines, declIndex);
  const summary = doc ? `${doc} ${signature}` : signature;

  return { path: relPath, symbol: symbolName, summary: truncateWords(summary, maxChars) };
}
