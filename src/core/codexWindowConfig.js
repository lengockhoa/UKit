import fs from 'node:fs/promises';
import path from 'node:path';
import { linkedFileInProject, writeFileAtomic } from './fileOps.js';
import { loadShippedCompactBudget } from './compact/contextBudget.js';

// Codex reads the window from its own config.toml. UKit writes there only when the owner's
// compact.contextWindowTokens differs from the shipped one, never for another compact number alone, as one
// marked block of top-level keys at the start of the project's file, and takes it out again when the
// numbers are the shipped ones or on uninstall. Codex reads a project config only in a trusted project.
const START = '# UKit context window: from compact.contextWindowTokens in .ukit/storage/config.json (do not edit)';
const END = '# /UKit context window';
const RELATIVE = ['.codex', 'config.toml'];

function withoutBlock(text, start = START, end = END) {
  const from = text.indexOf(start);
  const to = from === -1 ? -1 : text.indexOf(end, from);
  if (to === -1) return { own: text, at: 0 };
  return { own: text.slice(0, from) + text.slice(to + end.length).replace(/^\r?\n/, ''), at: from };
}

// A block goes back where it was (both of UKit's blocks sit at the start, and neither may push the other on each
// install), or at the start, before any [table], where top-level keys must be.
const placed = (bom, own, at, block) => bom + own.slice(0, at) + block + own.slice(at);

// A key named anywhere outside the block is left to the owner: the same key twice makes the file invalid.
const names = (text, key) => new RegExp(`^[ \\t]*["']?${key}["']?[ \\t]*=`, 'm').test(text);

/** The file's text with UKit's block for `budget` (null = none). `kept` lists keys the owner already sets. */
export function mergeCodexWindow(current, budget) {
  const bom = current?.startsWith('\uFEFF') ? '\uFEFF' : '';
  const { own, at } = withoutBlock((current ?? '').slice(bom.length));
  const eol = own.includes('\r\n') ? '\r\n' : '\n';
  const wanted = budget === null ? [] : [
    ['model_context_window', budget.contextWindowTokens],
    // Like omp, Codex compacts at this number itself; Claude Code's number has a buffer below it.
    ['model_auto_compact_token_limit', budget.ompCompactionThresholdTokens],
  ];
  const kept = wanted.map(([key]) => key).filter((key) => names(own, key));
  const lines = wanted.filter(([key]) => !kept.includes(key)).map(([key, value]) => `${key} = ${value}`);
  const block = lines.length ? [START, ...lines, END, ''].join(eol) : '';
  return { text: placed(bom, own, at, block), kept };
}

async function update(projectRoot, budget, merge = mergeCodexWindow, start = START) {
  const file = path.join(projectRoot, ...RELATIVE);
  const dir = await fs.lstat(path.dirname(file)).catch(() => null);
  if (!dir?.isDirectory()) return { status: 'no-codex', kept: [] };
  const linked = await linkedFileInProject(projectRoot, file);
  if (linked === null) return { status: 'skipped-link', kept: [] };
  let current = null;
  try {
    current = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') return { status: 'unreadable', kept: [] };
  }
  const { text, kept } = merge(current, budget);
  if (text === (current ?? '')) return { status: 'unchanged', kept };
  // Only UKit's block was in it.
  if (text === '' && !linked) await fs.unlink(file);
  else await writeFileAtomic(linked ?? file, text);
  return { status: text.includes(start) ? 'written' : 'removed', kept };
}

export async function applyCodexWindow({ projectRoot, budget }) {
  const same = budget.contextWindowTokens === loadShippedCompactBudget().contextWindowTokens;
  return update(projectRoot, same ? null : budget);
}

export const removeCodexWindow = (projectRoot) => update(projectRoot, null);

// Codex reads only the first project_doc_max_bytes (default 32 KiB) of the project's AGENTS.md files and drops the rest
// without a word. UKit's own AGENTS.md stays under it, but next to an owner's text it does not: then the UKit rules at
// the end never reach Codex. UKit raises the limit for this project in its own marked block, and takes it out again
// when the file fits or on uninstall. An owner's own project_doc_max_bytes is left as it is.
export const CODEX_DOC_DEFAULT_BYTES = 32 * 1024;
const DOC_START = '# UKit: AGENTS.md is longer than the 32 KiB Codex reads by default (do not edit)';
const DOC_END = '# /UKit AGENTS.md size';
const DOC_KEY = 'project_doc_max_bytes';

/** The file's text with UKit's project_doc_max_bytes block for `maxBytes` (null = none). */
export function mergeCodexDocLimit(current, maxBytes) {
  const bom = current?.startsWith('\uFEFF') ? '\uFEFF' : '';
  const { own, at } = withoutBlock((current ?? '').slice(bom.length), DOC_START, DOC_END);
  const eol = own.includes('\r\n') ? '\r\n' : '\n';
  const kept = maxBytes !== null && names(own, DOC_KEY) ? [DOC_KEY] : [];
  const block = maxBytes !== null && !kept.length ? [DOC_START, `${DOC_KEY} = ${maxBytes}`, DOC_END, ''].join(eol) : '';
  return { text: placed(bom, own, at, block), kept };
}

/** Raise Codex's read limit when the project's AGENTS.md is over it; report its size and the limit written. */
export async function applyCodexDocLimit({ projectRoot }) {
  let bytes = 0;
  try {
    bytes = (await fs.stat(path.join(projectRoot, 'AGENTS.md'))).size;
  } catch {
    bytes = 0;
  }
  // Room for the nested AGENTS.md files Codex adds from the folders below the root.
  const maxBytes = bytes > CODEX_DOC_DEFAULT_BYTES ? Math.ceil((bytes + 8192) / 4096) * 4096 : null;
  const result = await update(projectRoot, maxBytes, mergeCodexDocLimit, DOC_START);
  return { ...result, bytes, maxBytes };
}

export const removeCodexDocLimit = (projectRoot) => update(projectRoot, null, mergeCodexDocLimit, DOC_START);

export function formatCodexDocLimitReport(report) {
  if (!report?.maxBytes) return [];
  const n = (value) => value.toLocaleString('en-US');
  const head = `AGENTS.md is ${n(report.bytes)} bytes, more than the ${n(CODEX_DOC_DEFAULT_BYTES)} Codex reads by default`;
  if (report.kept?.length) return [`${head}; .codex/config.toml already sets ${DOC_KEY}, UKit left it as it is (Codex drops what is past it).`];
  if (report.status === 'written' || report.status === 'unchanged') {
    return [`${head}: .codex/config.toml sets ${DOC_KEY} = ${report.maxBytes} so Codex reads all of it once you trust the project there.`];
  }
  if (report.status === 'failed') return [`${head}, and the limit could not be raised in .codex/config.toml: ${report.reason}`];
  return [`${head}: Codex drops the rest unless ${DOC_KEY} is raised in its config.toml.`];
}

/** Names the setting and its place only, never the value. */
export function describeWindowOverride({ key, where }, windowTokens) {
  if (key === 'CLAUDE_CODE_DISABLE_1M_CONTEXT') {
    return `${key} is set in ${where}: Claude Code then holds the models it knows by name to 200,000 tokens; names of your own gateway still get ${windowTokens.toLocaleString('en-US')}`;
  }
  return `${key} is set in ${where}, so Claude Code may not use the context window of ${windowTokens.toLocaleString('en-US')} tokens set for this project`;
}

export function formatContextWindowReport(report) {
  if (!report) return [];
  const { budget, codex, overrides, ignored } = report;
  const n = (value) => value.toLocaleString('en-US');
  const lines = overrides.map((override) => describeWindowOverride(override, budget.contextWindowTokens));
  if (codex.status === 'written') {
    lines.unshift(`Context window ${n(budget.contextWindowTokens)} tokens, automatic compaction at about ${n(budget.ompCompactionThresholdTokens)} in Codex. It reads them from .codex/config.toml once you trust the project there.`);
  }
  if (ignored) lines.unshift(ignored);
  if (codex.kept.length) lines.push(`.codex/config.toml already sets ${codex.kept.join(' and ')}; UKit left it as it is.`);
  if (codex.status === 'failed') lines.push(`Could not write the context window for Codex: ${codex.reason}`);
  return lines;
}
