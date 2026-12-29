import fs from 'node:fs/promises';
import path from 'node:path';
import { linkedFileInProject, writeFileAtomic } from './fileOps.js';
import { loadShippedCompactBudget } from './compact/contextBudget.js';

// Codex reads the window from its own config.toml. UKit writes there only when the owner's
// compact.contextWindowTokens (or a number that follows from it) differs from the shipped one, as one
// marked block of top-level keys at the start of the project's file, and takes it out again when the
// numbers are the shipped ones or on uninstall. Codex reads a project config only in a trusted project.
const START = '# UKit context window: from compact.contextWindowTokens in .ukit/storage/config.json (do not edit)';
const END = '# /UKit context window';
const RELATIVE = ['.codex', 'config.toml'];

function withoutBlock(text) {
  const from = text.indexOf(START);
  const to = from === -1 ? -1 : text.indexOf(END, from);
  if (to === -1) return text;
  return text.slice(0, from) + text.slice(to + END.length).replace(/^\r?\n/, '');
}

// A key named anywhere outside the block is left to the owner: the same key twice makes the file invalid.
const names = (text, key) => new RegExp(`^[ \\t]*["']?${key}["']?[ \\t]*=`, 'm').test(text);

/** The file's text with UKit's block for `budget` (null = none). `kept` lists keys the owner already sets. */
export function mergeCodexWindow(current, budget) {
  const bom = current?.startsWith('\uFEFF') ? '\uFEFF' : '';
  const own = withoutBlock((current ?? '').slice(bom.length));
  const eol = own.includes('\r\n') ? '\r\n' : '\n';
  const wanted = budget === null ? [] : [
    ['model_context_window', budget.contextWindowTokens],
    // Like omp, Codex compacts at this number itself; Claude Code's number has a buffer below it.
    ['model_auto_compact_token_limit', budget.ompCompactionThresholdTokens],
  ];
  const kept = wanted.map(([key]) => key).filter((key) => names(own, key));
  const lines = wanted.filter(([key]) => !kept.includes(key)).map(([key, value]) => `${key} = ${value}`);
  const block = lines.length ? [START, ...lines, END, ''].join(eol) : '';
  return { text: bom + block + own, kept };
}

async function update(projectRoot, budget) {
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
  const { text, kept } = mergeCodexWindow(current, budget);
  if (text === (current ?? '')) return { status: 'unchanged', kept };
  // Only UKit's block was in it.
  if (text === '' && !linked) await fs.unlink(file);
  else await writeFileAtomic(linked ?? file, text);
  return { status: text.includes(START) ? 'written' : 'removed', kept };
}

export async function applyCodexWindow({ projectRoot, budget }) {
  const shipped = loadShippedCompactBudget();
  const same = budget.contextWindowTokens === shipped.contextWindowTokens && budget.ompCompactionThresholdTokens === shipped.ompCompactionThresholdTokens;
  return update(projectRoot, same ? null : budget);
}

export const removeCodexWindow = (projectRoot) => update(projectRoot, null);

/** Names the setting and its place only, never the value. */
export function describeWindowOverride({ key, where }, windowTokens) {
  if (key === 'CLAUDE_CODE_DISABLE_1M_CONTEXT') {
    return `${key} is set in ${where}: Claude Code then holds the models it knows by name to 200,000 tokens; names of your own gateway still get ${windowTokens.toLocaleString('en-US')}`;
  }
  return `${key} is set in ${where}, so Claude Code may not use the context window of ${windowTokens.toLocaleString('en-US')} tokens set for this project`;
}

export function formatContextWindowReport(report) {
  if (!report) return [];
  const { budget, codex, overrides } = report;
  const n = (value) => value.toLocaleString('en-US');
  const lines = overrides.map((override) => describeWindowOverride(override, budget.contextWindowTokens));
  if (codex.status === 'written') {
    lines.unshift(`Context window ${n(budget.contextWindowTokens)} tokens, automatic compaction at about ${n(budget.ompCompactionThresholdTokens)} in Codex. It reads them from .codex/config.toml once you trust the project there.`);
  }
  if (codex.kept.length) lines.push(`.codex/config.toml already sets ${codex.kept.join(' and ')}; UKit left it as it is.`);
  if (codex.status === 'failed') lines.push(`Could not write the context window for Codex: ${codex.reason}`);
  return lines;
}
