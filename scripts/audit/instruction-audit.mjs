#!/usr/bin/env node
// instruction-audit.mjs — inventory of the agent-facing instruction surface and
// the A/B/C pruning-rule scorecard. Usage:
//   yarn audit:instructions inventory [--root <dir>] [--json <out>] [--md <out>]
//   yarn audit:instructions scorecard <results.json> [--rule <json>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TOKEN_ESTIMATE_LABEL = 'estimate:bytes/3.6';
const PLAYBOOK_CAP_CHARS = 2400;

function walk(dir, filter, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') walk(full, filter, out); }
    else if (e.isFile() && filter(full)) out.push(full);
  }
  return out;
}

const isMd = (f) => f.endsWith('.md');

export function collectSurface(root) {
  const set = new Set();
  const add = (f) => { if (fs.existsSync(f) && fs.statSync(f).isFile()) set.add(path.resolve(f)); };
  const addAll = (dir, filter = isMd) => walk(path.join(root, dir), filter).forEach((f) => set.add(path.resolve(f)));
  for (const f of ['CLAUDE.md', 'AGENTS.md', 'PROJECT_IMPORTANT.md', '.cursorrules',
    'template_project/CLAUDE.md', 'template_project/AGENTS.md', 'template_project/PROJECT_IMPORTANT.md',
    'docs/PROMPT_CACHING.md', 'docs/MEMORY.md', 'docs/PROJECT.md', 'docs/CODE_MAP.md', 'docs/STATUS.md',
    'docs/AI_HANDOFF/RULES.md']) add(path.join(root, f));
  for (const base of ['', 'template_project/']) {
    for (const sub of ['skills', 'agents', 'commands']) addAll(`${base}.claude/${sub}`);
    addAll(`${base}.omp`);
  }
  addAll('.cursor/rules', () => true);
  addAll('template_project/instructions', () => true);
  addAll('template_user/playbooks');
  addAll('template_user/codex');
  // Agent-facing text emitted at runtime by hooks (route/playbook block, owner envelope,
  // shell-watch notices): the byte count is the emitting source, not the delivered text.
  for (const base of ['', 'template_project/']) addAll(`${base}.claude/hooks`, (f) => /\.(sh|mjs|md)$/.test(f));
  return [...set].sort();
}

function frontmatterDescriptionBytes(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return 0;
  const lines = m[1].split(/\r?\n/);
  const i = lines.findIndex((l) => /^description\s*:/.test(l));
  if (i === -1) return 0;
  let value = lines[i].replace(/^description\s*:\s*/, '');
  for (let j = i + 1; j < lines.length && /^\s+\S/.test(lines[j]); j += 1) value += `\n${lines[j]}`;
  return Buffer.byteLength(value, 'utf8');
}

export function classifyFile(rel) {
  const p = rel.split(path.sep).join('/');
  const inTemplate = p.startsWith('template_project/');
  const stripped = inTemplate ? p.slice('template_project/'.length) : p;
  const isSkillMd = /(^|\/)\.claude\/skills\/[^/]+\/SKILL\.md$/.test(stripped);
  const isSkillRef = /(^|\/)\.claude\/skills\//.test(stripped) && !isSkillMd;
  const isInstr = stripped === 'CLAUDE.md' || stripped === 'AGENTS.md';

  const isHook = /(^|\/)\.claude\/hooks\//.test(stripped);
  let origin = { kind: 'canonical' };
  if (inTemplate && /^\.(claude|omp)\//.test(stripped)) {
    origin = { kind: 'canonical', installsTo: stripped };
  } else if (inTemplate && isInstr) {
    origin = { kind: 'generated-mirror', canonicalSource: 'template_project/instructions/*' };
  } else if (!inTemplate && isInstr) {
    origin = { kind: 'generated-mirror', canonicalSource: `template_project/${stripped} render + repo overlay` };
  } else if (!inTemplate && /^\.(claude|omp)\//.test(p) && !p.startsWith('.claude/settings')) {
    origin = { kind: 'generated-mirror', canonicalSource: `template_project/${p}` };
  }

  let ownership = 'ukit-managed';
  if (stripped === 'PROJECT_IMPORTANT.md' || p.endsWith('.claude/settings.local.json')) ownership = 'user-owned';
  else if (p.startsWith('docs/')) ownership = 'user-owned';
  else if (!inTemplate && (isInstr || /^\.cursor/.test(p))) ownership = 'repo-owner';

  const audience = p.startsWith('docs/') ? 'agent+human' : 'agent';

  let delivery;
  if (stripped === 'CLAUDE.md' && !inTemplate) delivery = 'startup-memory (Claude Code)';
  else if (inTemplate && stripped === 'CLAUDE.md') delivery = 'startup-memory (Claude Code, installed)';
  else if (stripped === 'AGENTS.md') delivery = 'startup (Codex/omp); tool-read (Claude Code)';
  else if (isSkillMd) delivery = 'metadata-at-startup + body on-demand';
  else if (isSkillRef) delivery = 'on-demand';
  else if (p.startsWith('template_user/playbooks/')) delivery = `route-injected (cap ${PLAYBOOK_CAP_CHARS} chars)`;
  else if (isHook) delivery = 'hook-emitted (source bytes; delivered text not measured)';
  else if (/(^|\/)\.claude\/agents\//.test(stripped)) delivery = 'subagent-spawn';
  else if (/(^|\/)\.claude\/commands\//.test(stripped)) delivery = 'slash-invoked';
  else if (p.startsWith('docs/')) delivery = 'tool-read/on-demand';
  else if (stripped === 'PROJECT_IMPORTANT.md') delivery = 'startup (hook-injected)';
  else delivery = 'on-demand';

  return { origin, ownership, audience, delivery, isSkillMd };
}

export function buildInventory(root) {
  const files = collectSurface(root).map((abs) => {
    const rel = path.relative(root, abs).split(path.sep).join('/');
    const buf = fs.readFileSync(abs);
    const c = classifyFile(rel);
    const row = {
      path: rel,
      bytes: buf.length,
      tokensEst: Math.ceil(buf.length / 3.6),
      tokensEstBasis: TOKEN_ESTIMATE_LABEL,
      origin: c.origin,
      ownership: c.ownership,
      audience: c.audience,
      delivery: c.delivery,
    };
    if (c.isSkillMd) row.metadataBytes = frontmatterDescriptionBytes(buf.toString('utf8'));
    return row;
  });
  const total = (key) => {
    const out = {};
    for (const f of files) {
      const t = (out[f[key]] ??= { files: 0, bytes: 0, tokensEst: 0, metadataBytes: 0 });
      t.files += 1; t.bytes += f.bytes; t.tokensEst += f.tokensEst; t.metadataBytes += f.metadataBytes ?? 0;
    }
    return out;
  };
  return {
    root, tokensEstBasis: TOKEN_ESTIMATE_LABEL, files,
    totals: {
      all: { files: files.length, bytes: files.reduce((a, f) => a + f.bytes, 0), tokensEst: files.reduce((a, f) => a + f.tokensEst, 0) },
      byDelivery: total('delivery'),
      byOwnership: total('ownership'),
    },
  };
}

export function inventoryMarkdown(inv) {
  const lines = [`# Instruction inventory (${inv.tokensEstBasis})`, '',
    `Total: ${inv.totals.all.files} files, ${inv.totals.all.bytes} bytes, ~${inv.totals.all.tokensEst} tokens`, '',
    '| path | bytes | tokensEst | metadataBytes | origin | ownership | delivery |', '|---|---:|---:|---:|---|---|---|'];
  for (const f of inv.files) {
    lines.push(`| ${f.path} | ${f.bytes} | ${f.tokensEst} | ${f.metadataBytes ?? ''} | ${f.origin.kind}${f.origin.canonicalSource ? ` <- ${f.origin.canonicalSource}` : ''} | ${f.ownership} | ${f.delivery} |`);
  }
  for (const [title, key] of [['By delivery', 'byDelivery'], ['By ownership', 'byOwnership']]) {
    lines.push('', `## ${title}`, '', '| group | files | bytes | tokensEst | metadataBytes |', '|---|---:|---:|---:|---:|');
    for (const [k, t] of Object.entries(inv.totals[key])) lines.push(`| ${k} | ${t.files} | ${t.bytes} | ${t.tokensEst} | ${t.metadataBytes} |`);
  }
  return `${lines.join('\n')}\n`;
}

export function scorecardMarkdown(card) {
  const arms = card.rule.armOrder;
  const lines = [`Verdict: ${card.verdict}; winner: ${card.winner ?? 'none'}`, '',
    `| task | ${arms.map((a) => `${a} valid/pass/median`).join(' | ')} | winner | reason |`,
    `|---|${arms.map(() => '---').join('|')}|---|---|`];
  for (const [task, t] of Object.entries(card.perTask)) {
    lines.push(`| ${task} | ${arms.map((a) => `${t.cells[a].valid}/${t.cells[a].passes}/${t.cells[a].medianScore ?? '-'}`).join(' | ')} | ${t.winner ?? '-'} | ${t.reason} |`);
  }
  return `${lines.join('\n')}\n`;
}

function parseFlags(argv) {
  const flags = {}; const pos = [];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i].startsWith('--')) flags[argv[i].slice(2)] = argv[++i];
    else pos.push(argv[i]);
  }
  return { flags, pos };
}

export async function main(argv = process.argv.slice(2)) {
  const [cmd, ...rest] = argv;
  const { flags, pos } = parseFlags(rest);
  if (cmd === 'inventory') {
    const root = path.resolve(flags.root ?? path.join(HERE, '..', '..'));
    const inv = buildInventory(root);
    if (flags.json) fs.writeFileSync(flags.json, `${JSON.stringify(inv, null, 2)}\n`);
    const md = inventoryMarkdown(inv);
    if (flags.md) fs.writeFileSync(flags.md, md);
    process.stdout.write(flags.json || flags.md ? `inventory: ${inv.totals.all.files} files, ${inv.totals.all.bytes} bytes, ~${inv.totals.all.tokensEst} tokens (${TOKEN_ESTIMATE_LABEL})\n` : md);
    return 0;
  }
  if (cmd === 'scorecard') {
    if (!pos[0]) { process.stderr.write('usage: yarn audit:instructions scorecard <results.json> [--rule <json>]\n'); return 1; }
    const { applyPruningRule } = await import(pathToFileURL(path.join(HERE, '..', '..', 'src', 'core', 'experiments', 'scorecard.js')).href);
    const parsed = JSON.parse(fs.readFileSync(pos[0], 'utf8'));
    const results = Array.isArray(parsed) ? parsed : parsed.results;
    const rule = flags.rule ? JSON.parse(flags.rule) : {};
    const card = applyPruningRule(results, rule);
    process.stdout.write(`${JSON.stringify(card, null, 2)}\n\n${scorecardMarkdown(card)}`);
    return 0;
  }
  process.stderr.write('usage: yarn audit:instructions inventory [--root <dir>] [--json <out>] [--md <out>]\n       yarn audit:instructions scorecard <results.json> [--rule <json>]\n');
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main();
}
