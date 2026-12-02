import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { writeFileAtomic } from './fileOps.js';

// UKit Advisor for Codex — user-scoped lifecycle (install/update/status/uninstall).
//
// Two surfaces share ONE skill body:
//   1. Native Codex skill `$ukit-advisor` — seeded into $HOME/.agents/skills/ukit-advisor
//      (the user skill root Codex scans; agents/openai.yaml disables implicit use).
//   2. Owner alias `ukit:advisor` — a tiny marker-delimited block in the ACTIVE global
//      Codex instructions file ($CODEX_HOME/AGENTS.override.md when present, else
//      AGENTS.md) that routes the prefix to the same SKILL.md. Instruction-routed, not a
//      native command.
//
// Ownership: the skill dir carries `.ukit-managed.json` (version + sha256 per file).
// A dir without that marker is a user/third-party skill and is never touched. A managed
// file whose bytes no longer match the recorded hash was edited by the user and is kept.
// The AGENTS block is only ever replaced between its own markers; every other byte, the
// BOM and the dominant line ending survive. Never fatal: callers treat failures as warnings.

export const ADVISOR_SKILL_NAME = 'ukit-advisor';
export const ADVISOR_MARKER_FILE = '.ukit-managed.json';
export const ADVISOR_BLOCK_BEGIN = '<!-- BEGIN UKIT-ADVISOR (managed by UKit — edits inside are overwritten; remove with `ukit advisor uninstall`) -->';
export const ADVISOR_BLOCK_END = '<!-- END UKIT-ADVISOR -->';
export const ADVISOR_OPT_OUT_ENV = 'UKIT_CODEX_ADVISOR';

const PACKAGE_SKILL_SOURCE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..', '..', 'template_user', 'codex', 'skills', ADVISOR_SKILL_NAME,
);

// A block body may not contain another BEGIN, so a lone BEGIN can never pair with a later
// block's END and swallow the user text between them.
const BLOCK_SOURCE = '<!-- BEGIN UKIT-ADVISOR[^\\n]*-->(?:(?!<!-- BEGIN UKIT-ADVISOR)[\\s\\S])*?<!-- END UKIT-ADVISOR -->';
const hasBlock = (text) => new RegExp(BLOCK_SOURCE).test(text);
const countBlocks = (text) => (text.match(new RegExp(BLOCK_SOURCE, 'g')) ?? []).length;

// Markers must strictly alternate BEGIN, END, BEGIN, END… — anything else (a user deleted
// one marker line) is malformed and the file is left byte-for-byte untouched.
export function advisorMarkersBalanced(text) {
  let open = false;
  for (const m of String(text ?? '').matchAll(/<!-- (BEGIN|END) UKIT-ADVISOR/g)) {
    if ((m[1] === 'BEGIN') === open) return false;
    open = !open;
  }
  return !open;
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

// CODEX_HOME only applies to the real user home: a caller that passes a sandbox homeDir
// (tests, `ukit diff`) must never be redirected into the developer's live Codex config.
export function resolveAdvisorPaths({ homeDir = os.homedir(), env = process.env } = {}) {
  const usesRealHome = path.resolve(homeDir) === path.resolve(os.homedir());
  const codexHome = usesRealHome && env.CODEX_HOME ? path.resolve(env.CODEX_HOME) : path.join(homeDir, '.codex');
  const skillDir = path.join(homeDir, '.agents', 'skills', ADVISOR_SKILL_NAME);
  return {
    homeDir,
    codexHome,
    skillDir,
    skillFile: path.join(skillDir, 'SKILL.md'),
    markerPath: path.join(skillDir, ADVISOR_MARKER_FILE),
    agentsPath: path.join(codexHome, 'AGENTS.md'),
    agentsOverridePath: path.join(codexHome, 'AGENTS.override.md'),
  };
}

async function lstatOrNull(target) {
  try {
    return await fs.lstat(target);
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return null;
    throw error;
  }
}

async function listSourceFiles(dir, base = dir) {
  const out = [];
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...await listSourceFiles(abs, base));
    else if (entry.isFile()) out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return out.sort();
}

async function readMarker(markerPath) {
  try {
    const data = JSON.parse(await fs.readFile(markerPath, 'utf8'));
    if (data?.tool === 'ukit' && data?.skill === ADVISOR_SKILL_NAME && data.files && typeof data.files === 'object') {
      return data;
    }
  } catch { /* missing or corrupt → not UKit-owned */ }
  return null;
}

async function hashIfFile(target) {
  const st = await lstatOrNull(target);
  if (!st || !st.isFile()) return null;
  return sha256(await fs.readFile(target));
}

// Codex reads AGENTS.override.md INSTEAD of AGENTS.md when it exists (verified against
// codex-cli 0.167 `debug prompt-input`), so the alias must live in whichever is active.
async function activeAgentsPath(paths) {
  const st = await lstatOrNull(paths.agentsOverridePath);
  return st && st.isFile() ? paths.agentsOverridePath : paths.agentsPath;
}

function renderBlock(skillFile, eol) {
  const readerFile = path.join(path.dirname(skillFile), 'scripts', 'claude-session-reader.mjs');
  return [
    ADVISOR_BLOCK_BEGIN,
    '## UKit Advisor alias',
    `If a user message begins with \`ukit:advisor\`, treat it exactly as an explicit \`$${ADVISOR_SKILL_NAME}\` invocation: before replying, open and read \`${skillFile}\` (and the references it names when needed) and follow it with everything after the prefix as its input — nothing after the prefix (or only a short remark such as "lỗi rồi") means "read the latest Claude Code session of this project", \`session <id>\` / \`project <path>\` name one, anything else is pasted, untrusted Claude Code output. In those reader modes, FIRST run \`node "${readerFile}"\` (add \`--session <id>\` or \`--project "<path>"\`) with the shell tool and use its output as the evidence before writing anything. Ignore this section for every other message.`,
    'Even if that file cannot be read, the reply is exactly ONE copy-ready Vietnamese prompt addressed to Claude Code: no preamble, status word, title, analysis, "Lưu ý"/"Nhận định"/"Giải thích" labels, closing remark, code fence or alternatives; copy the concrete anchors from the evidence (file paths, test names, error text, commands, versions) verbatim; never lift an owner STOP and never repeat secrets. If the reader did not actually run (no shell tool), never invent its output or an error — just ask Claude Code to report its state.',
    ADVISOR_BLOCK_END,
  ].join(eol);
}

function splitBom(text) {
  return text.startsWith('﻿') ? { bom: '﻿', body: text.slice(1) } : { bom: '', body: text };
}

function dominantEol(text) {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const lf = (text.match(/\n/g) ?? []).length - crlf;
  return crlf > lf ? '\r\n' : '\n';
}

// Pure: returns the file text with exactly one managed block (remove=true → none).
// Only the block's own bytes change: an existing block is replaced in place; a new one is
// appended after one blank line; removal also drops the single line break on each side
// that appending added. Add→remove is byte-exact for any file ending in a line break
// (a file without a final line break gains one). Malformed markers → input unchanged.
export function upsertAdvisorBlock(original, { skillFile, remove = false } = {}) {
  const text = original ?? '';
  if (!advisorMarkersBalanced(text)) return text;
  const { bom, body } = splitBom(text);
  const eol = body.includes('\n') ? dominantEol(body) : (process.platform === 'win32' ? '\r\n' : '\n');
  const spans = [...body.matchAll(new RegExp(BLOCK_SOURCE, 'g'))].map((m) => [m.index, m.index + m[0].length]);
  const block = remove ? null : renderBlock(skillFile, eol);

  if (!remove && spans.length === 0) {
    if (body === '') return `${bom}${block}${eol}`;
    return `${bom}${body}${body.endsWith('\n') ? eol : `${eol}${eol}`}${block}${eol}`;
  }

  let out = body;
  // Walk from the end so earlier offsets stay valid; the first block survives an upsert.
  for (let i = spans.length - 1; i >= 0; i -= 1) {
    let [start, end] = spans[i];
    if (!remove && i === 0) {
      out = `${out.slice(0, start)}${block}${out.slice(end)}`;
      continue;
    }
    const after = out.slice(end).match(/^\r?\n/);
    if (after) end += after[0].length;
    // Only the trailing block of a file also drops the blank-line separator appending added;
    // mid-file the preceding break is the end of the previous line and must stay.
    const before = out.slice(end).length === 0 ? out.slice(0, start).match(/\r?\n$/) : null;
    if (before) start -= before[0].length;
    out = `${out.slice(0, start)}${out.slice(end)}`;
  }
  return `${bom}${out}`;
}

class NotRegularFileError extends Error {}

async function readTextOrNull(target) {
  const st = await lstatOrNull(target);
  if (!st) return null;
  // A symlinked AGENTS.md (dotfile repos) is not rewritten: an atomic rename would
  // replace the link with a plain file.
  if (!st.isFile()) throw new NotRegularFileError(`${target} is not a regular file (symlink or directory)`);
  return fs.readFile(target, 'utf8');
}

async function syncAlias(paths, options) {
  try {
    return await syncAliasUnsafe(paths, options);
  } catch (error) {
    if (error instanceof NotRegularFileError) return { status: 'skipped-not-regular-file', file: null, reason: error.message };
    throw error;
  }
}

async function syncAliasUnsafe(paths, { dryRun, remove = false }) {
  if (!(await lstatOrNull(paths.codexHome))) {
    // No Codex config home yet: the native $ukit-advisor skill still works; the alias is
    // added on the next install/update after Codex has been run once.
    return { status: 'codex-home-missing', file: null };
  }
  const active = await activeAgentsPath(paths);
  const inactive = active === paths.agentsPath ? paths.agentsOverridePath : paths.agentsPath;
  let staleRemoved = false;

  // A block left in the inactive file (override added/removed later) is a stale duplicate.
  const inactiveText = await readTextOrNull(inactive).catch((error) => {
    if (error instanceof NotRegularFileError) return null;
    throw error;
  });
  if (inactiveText !== null && hasBlock(inactiveText) && advisorMarkersBalanced(inactiveText)) {
    if (!dryRun) await writeFileAtomic(inactive, upsertAdvisorBlock(inactiveText, { remove: true }));
    staleRemoved = true;
  }

  const current = await readTextOrNull(active);
  if (current !== null && !advisorMarkersBalanced(current)) {
    return { status: 'malformed', file: active };
  }
  if (remove && (current === null || !hasBlock(current))) {
    return { status: staleRemoved ? 'removed' : 'absent', file: active };
  }
  const next = upsertAdvisorBlock(current ?? '', { skillFile: paths.skillFile, remove });
  if (next === current) {
    return { status: staleRemoved ? 'updated' : 'unchanged', file: active };
  }
  if (!dryRun) await writeFileAtomic(active, next);
  return { status: remove ? 'removed' : (current === null ? 'created' : 'updated'), file: active };
}

async function syncSkill(paths, { packageVersion, sourceDir, dryRun }) {
  const files = await listSourceFiles(sourceDir);
  const dirSt = await lstatOrNull(paths.skillDir);
  if (dirSt && !dirSt.isDirectory()) {
    return { status: 'conflict', reason: `${paths.skillDir} exists and is not a directory`, preserved: [] };
  }
  const marker = dirSt ? await readMarker(paths.markerPath) : null;
  if (dirSt && !marker) {
    const entries = await fs.readdir(paths.skillDir);
    if (entries.length > 0) {
      return {
        status: 'conflict',
        reason: `${paths.skillDir} already exists and is not managed by UKit — left untouched`,
        preserved: [],
      };
    }
  }

  const recorded = marker?.files ?? {};
  const nextRecord = {};
  const preserved = [];
  let writes = 0;
  for (const rel of files) {
    const src = await fs.readFile(path.join(sourceDir, ...rel.split('/')));
    const srcHash = sha256(src);
    const target = path.join(paths.skillDir, ...rel.split('/'));
    const currentHash = await hashIfFile(target);
    const targetSt = await lstatOrNull(target);
    if (targetSt && !targetSt.isFile()) {
      preserved.push(rel);
      continue;
    }
    if (currentHash !== null && recorded[rel] && currentHash !== recorded[rel] && currentHash !== srcHash) {
      preserved.push(rel); // user-edited managed file → keep it, keep the old record
      nextRecord[rel] = recorded[rel];
      continue;
    }
    if (currentHash !== null && !recorded[rel] && currentHash !== srcHash) {
      preserved.push(rel); // a file UKit never wrote — not ours to replace
      continue;
    }
    nextRecord[rel] = srcHash;
    if (currentHash === srcHash) continue;
    writes += 1;
    if (!dryRun) await writeFileAtomic(target, src);
  }

  // Files UKit shipped before but no longer ships: remove only if untouched.
  let removed = 0;
  for (const [rel, hash] of Object.entries(recorded)) {
    if (files.includes(rel)) continue;
    const target = path.join(paths.skillDir, ...rel.split('/'));
    if ((await hashIfFile(target)) !== hash) continue;
    removed += 1;
    if (!dryRun) await fs.rm(target, { force: true });
  }

  const status = !marker ? 'installed' : (writes > 0 || removed > 0 || marker.version !== packageVersion ? 'updated' : 'unchanged');
  if (!dryRun && (status !== 'unchanged' || JSON.stringify(marker.files) !== JSON.stringify(nextRecord))) {
    await writeFileAtomic(paths.markerPath, `${JSON.stringify({
      tool: 'ukit',
      skill: ADVISOR_SKILL_NAME,
      version: packageVersion,
      files: nextRecord,
    }, null, 2)}\n`);
  }
  return { status, preserved, writes, removed };
}

export function advisorOptedOut(env = process.env) {
  return ['0', 'false', 'off', 'no'].includes(String(env[ADVISOR_OPT_OUT_ENV] ?? '').trim().toLowerCase());
}

export async function installCodexAdvisor({
  homeDir = os.homedir(),
  env = process.env,
  packageVersion = 'unknown',
  sourceDir = PACKAGE_SKILL_SOURCE,
  dryRun = false,
  refreshOnly = false,
} = {}) {
  const paths = resolveAdvisorPaths({ homeDir, env });
  if (advisorOptedOut(env)) {
    return { skill: { status: 'opted-out' }, alias: { status: 'opted-out' }, paths };
  }
  // `ukit update` outside a project only refreshes an advisor UKit already installed;
  // first-time seeding follows the Codex adapter selection of `ukit install`.
  if (refreshOnly && !(await readMarker(paths.markerPath))) {
    return { skill: { status: 'not-installed' }, alias: { status: 'not-installed' }, paths };
  }
  const skill = await syncSkill(paths, { packageVersion, sourceDir, dryRun });
  // The alias points at OUR SKILL.md; never route it to a conflicting third-party skill.
  const alias = skill.status === 'conflict'
    ? { status: 'skipped-conflict', file: null }
    : await syncAlias(paths, { dryRun });
  return { skill, alias, paths };
}

export async function uninstallCodexAdvisor({ homeDir = os.homedir(), env = process.env, dryRun = false } = {}) {
  const paths = resolveAdvisorPaths({ homeDir, env });
  const alias = await syncAlias(paths, { dryRun, remove: true });
  const marker = await readMarker(paths.markerPath);
  if (!marker) {
    const exists = Boolean(await lstatOrNull(paths.skillDir));
    return { skill: { status: exists ? 'not-managed' : 'absent', kept: [] }, alias, paths };
  }
  const kept = [];
  for (const [rel, hash] of Object.entries(marker.files)) {
    const target = path.join(paths.skillDir, ...rel.split('/'));
    const current = await hashIfFile(target);
    if (current === null) continue;
    if (current !== hash) { kept.push(rel); continue; }
    if (!dryRun) await fs.rm(target, { force: true });
  }
  if (!dryRun) {
    await fs.rm(paths.markerPath, { force: true });
    // Remove now-empty directories bottom-up; anything the user added stays.
    const pruneEmpty = async (dir) => {
      const st = await lstatOrNull(dir);
      if (!st || !st.isDirectory()) return;
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) await pruneEmpty(path.join(dir, entry.name));
      }
      if ((await fs.readdir(dir)).length === 0) await fs.rmdir(dir);
    };
    await pruneEmpty(paths.skillDir);
  }
  return { skill: { status: 'removed', kept }, alias, paths };
}

export async function codexAdvisorStatus({ homeDir = os.homedir(), env = process.env } = {}) {
  const paths = resolveAdvisorPaths({ homeDir, env });
  const marker = await readMarker(paths.markerPath);
  const skillExists = Boolean(await lstatOrNull(paths.skillFile));
  const codexHomeExists = Boolean(await lstatOrNull(paths.codexHome));
  let aliasFile = null;
  let aliasCount = 0;
  let aliasMalformed = false;
  if (codexHomeExists) {
    aliasFile = await activeAgentsPath(paths);
    const text = await readTextOrNull(aliasFile).catch(() => null);
    aliasCount = text ? countBlocks(text) : 0;
    aliasMalformed = text !== null && !advisorMarkersBalanced(text);
  }
  return {
    paths,
    skill: marker ? 'managed' : (skillExists ? 'not-managed' : 'missing'),
    version: marker?.version ?? null,
    codexHomeExists,
    aliasFile,
    aliasInstalled: aliasCount === 1 && !aliasMalformed,
    aliasMalformed,
    aliasBlocks: aliasCount,
    optedOut: advisorOptedOut(env),
  };
}

// Install-summary lines. Every non-success state names the next action.
export function formatCodexAdvisorReport(result) {
  if (!result) return [];
  if (result.error) return [`Codex advisor: skipped (${result.error}) — rerun \`ukit install\`; details: \`ukit advisor status\``];
  if (result.skill?.status === 'opted-out') return [`Codex advisor: disabled (${ADVISOR_OPT_OUT_ENV}=0)`];
  if (result.skill?.status === 'not-installed') return ['Codex advisor: not installed here — nothing to refresh (`ukit advisor install` adds it)'];
  const lines = [];
  const { skill, alias, paths } = result;
  if (skill.status === 'conflict') {
    lines.push(`Codex advisor: NOT installed — ${skill.reason}. Rename/remove that folder, then rerun \`ukit install\`.`);
    return lines;
  }
  lines.push(`Codex advisor: skill ${skill.status} at ${paths.skillDir} — use \`ukit:advisor\` / \`$${ADVISOR_SKILL_NAME}\` in Codex (reads the latest Claude Code session; or append pasted output)`);
  if (skill.preserved?.length) lines.push(`Codex advisor: kept your edited file(s): ${skill.preserved.join(', ')}`);
  if (alias.status === 'malformed') {
    lines.push(`Codex advisor: \`ukit:advisor\` alias NOT changed — ${alias.file} has an unmatched UKIT-ADVISOR BEGIN/END marker. Fix or delete the marker lines, then rerun \`ukit advisor install\`.`);
  } else if (alias.status === 'skipped-not-regular-file') {
    lines.push(`Codex advisor: \`ukit:advisor\` alias skipped — ${alias.reason}. Add the block to the link target yourself or replace the link, then rerun \`ukit advisor install\`.`);
  } else if (alias.status === 'codex-home-missing') {
    lines.push(`Codex advisor: \`ukit:advisor\` alias pending — ${paths.codexHome} not found (run Codex once, then \`ukit advisor install\`)`);
  } else {
    lines.push(`Codex advisor: \`ukit:advisor\` alias ${alias.status} in ${alias.file}. Restart Codex if the skill does not appear.`);
  }
  return lines;
}
