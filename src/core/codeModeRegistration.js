import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { hostJsonText, linkedFileInProject, parseHostJson, writeFileAtomic } from './fileOps.js';

// Code Mode is an MCP stdio server (.claude/ukit/codemode/server.mjs). Registering it means one `ukit-codemode` entry in the
// project's .mcp.json (Claude Code, omp) and one marked [mcp_servers.ukit-codemode] block in .codex/config.toml (Codex, only
// read in a trusted project). Only that entry is ever added or removed; the owner's other entries and comments stay as they
// are. Install never registers it: `ukit codemode enable` does, and `ukit update` re-registers only while it is enabled.
export const CODEMODE_SERVER = 'ukit-codemode';
export const CODEMODE_ENTRY = Object.freeze({ command: 'node', args: ['.claude/ukit/codemode/server.mjs'] });
const MCP_FILE = '.mcp.json';
const CODEX_FILE = path.join('.codex', 'config.toml');
const STATE_FILE = path.join('.ukit', 'storage', 'codemode', 'registration.json');
const START = '# UKit Code Mode MCP server (do not edit; `ukit codemode disable` removes it)';
const END = '# /UKit Code Mode MCP server';

const same = (a) => a && a.command === CODEMODE_ENTRY.command && JSON.stringify(a.args) === JSON.stringify(CODEMODE_ENTRY.args);
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** .mcp.json text with our entry set (enable) or taken out (disable). `unreadable` when the file is not a JSON object. */
export function mergeMcpJson(current, enable) {
  let doc = {};
  if (current !== null && current !== undefined) {
    try { doc = parseHostJson(current); } catch { return { status: 'unreadable', text: current }; }
    if (!isPlain(doc)) return { status: 'unreadable', text: current };
  }
  const servers = doc.mcpServers;
  if (servers !== undefined && !isPlain(servers)) return { status: 'unreadable', text: current };
  if (enable) {
    if (servers?.[CODEMODE_SERVER] !== undefined) return { status: same(servers[CODEMODE_SERVER]) ? 'unchanged' : 'kept', text: current }; // an entry of that name: ours, or the owner's own
    doc.mcpServers = { ...(servers ?? {}), [CODEMODE_SERVER]: { ...CODEMODE_ENTRY, args: [...CODEMODE_ENTRY.args] } };
  } else {
    if (!servers || !same(servers[CODEMODE_SERVER])) return { status: 'absent', text: current };
    const { [CODEMODE_SERVER]: _removed, ...rest } = servers;
    if (Object.keys(rest).length) doc.mcpServers = rest; else delete doc.mcpServers;
  }
  const text = hostJsonText(current, doc);
  return { status: text === current ? 'unchanged' : enable ? 'written' : 'removed', text, empty: Object.keys(doc).length === 0 };
}

const withoutBlock = (text) => {
  const from = text.indexOf(START);
  const to = from === -1 ? -1 : text.indexOf(END, from);
  if (to === -1) return { own: text, found: false };
  let head = text.slice(0, from);
  const tail = text.slice(to + END.length).replace(/^\r?\n/, '');
  head = head.replace(/(\r?\n)\r?\n$/, '$1'); // the blank line we put before the block
  return { own: head + tail, found: true };
};
const namesTable = (text) => new RegExp(`^[ \\t]*\\[[ \\t]*mcp_servers[ \\t]*\\.[ \\t]*["']?${CODEMODE_SERVER}["']?[ \\t]*\\]`, 'm').test(text);
// The owner's own entry can also be an inline value (`ukit-codemode = { ... }` under `[mcp_servers]`) or a dotted key
// (`mcp_servers.ukit-codemode = ...`); appending a table then would define the key twice and break the file.
const namesInline = (text) => {
  const key = `["']?${CODEMODE_SERVER}["']?[ \\t]*=`;
  const dotted = new RegExp(`^[ \\t]*mcp_servers[ \\t]*\\.[ \\t]*${key}`);
  const bare = new RegExp(`^[ \\t]*${key}`);
  let inServers = false;
  for (const line of text.split(/\r?\n/)) {
    const header = /^[ \t]*\[([^\]]*)\]/.exec(line);
    if (header) { inServers = /^[ \t]*mcp_servers[ \t]*$/.test(header[1]); continue; }
    if (dotted.test(line) || (inServers && bare.test(line))) return true;
  }
  return false;
};

/** .codex/config.toml text with our block set or taken out; everything outside the block is untouched. */
export function mergeCodexToml(current, enable) {
  const bom = current?.startsWith('\uFEFF') ? '\uFEFF' : '';
  const { own, found } = withoutBlock((current ?? '').slice(bom.length));
  const eol = own.includes('\r\n') ? '\r\n' : '\n';
  if (!enable) return { status: found ? 'removed' : 'absent', text: bom + own };
  if (namesTable(own) || namesInline(own)) return { status: 'kept', text: current }; // the owner's own table of that name
  const block = [START, `[mcp_servers.${CODEMODE_SERVER}]`, `command = "${CODEMODE_ENTRY.command}"`, `args = [${CODEMODE_ENTRY.args.map((a) => JSON.stringify(a)).join(', ')}]`, END, ''].join(eol);
  const lead = own === '' ? '' : (own.endsWith('\n') ? eol : eol + eol);
  const text = bom + own + lead + block;
  return { status: text === current ? 'unchanged' : 'written', text };
}

async function readState(projectRoot) {
  try { return JSON.parse(await fs.readFile(path.join(projectRoot, STATE_FILE), 'utf8')); } catch { return {}; }
}
async function writeState(projectRoot, state) {
  const file = path.join(projectRoot, STATE_FILE);
  if (!Object.keys(state).length) { await fs.rm(file, { force: true }); return; }
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeFileAtomic(file, JSON.stringify(state));
}

async function readIfExists(file) {
  try { return await fs.readFile(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function editFile(projectRoot, rel, merge, { mustHaveDir = null } = {}) {
  const file = path.join(projectRoot, rel);
  if (mustHaveDir) {
    const dir = await fs.lstat(path.join(projectRoot, mustHaveDir)).catch(() => null);
    if (!dir?.isDirectory()) return { status: 'no-host', created: false };
  }
  const linked = await linkedFileInProject(projectRoot, file);
  if (linked === null) return { status: 'skipped-link', created: false };
  let current;
  try { current = await readIfExists(linked ?? file); } catch { return { status: 'unreadable', created: false }; }
  const out = merge(current);
  if (['unreadable', 'kept', 'absent', 'unchanged'].includes(out.status)) return { status: out.status, created: false };
  const created = current === null;
  const emptied = out.status === 'removed' && (out.empty || out.text.trim() === '');
  if (emptied && !linked) return { status: 'removed', emptied: true, created: false, file };
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeFileAtomic(linked ?? file, out.text);
  return { status: out.status, created, emptied: false, file };
}

// Claude Code's own Code Mode is experimental and switched on through an env flag in the user's settings (or the shell). The exact
// flag name is not documented, so any CLAUDE_CODE_*CODE_MODE* variable with a truthy value counts; a false positive only means
// UKit does not add its own .mcp.json entry (Codex/omp registration and `ukit codemode run` are unaffected).
const NATIVE_FLAG = /^CLAUDE_CODE_.*CODE_?MODE/i;
const truthy = (v) => v !== undefined && v !== null && !['', '0', 'false', 'off', 'no'].includes(String(v).trim().toLowerCase());
/** -> {detected, source: 'env'|'settings'|null, key}. Reads the process env and <home>/.claude/settings.json `env`; never throws. */
export async function detectNativeCodeMode({ env = process.env, home = env.HOME || env.USERPROFILE || os.homedir() } = {}) {
  for (const [k, v] of Object.entries(env)) if (NATIVE_FLAG.test(k) && truthy(v)) return { detected: true, source: 'env', key: k };
  try {
    const doc = JSON.parse((await fs.readFile(path.join(home, '.claude', 'settings.json'), 'utf8')).replace(/^\uFEFF/, ''));
    if (isPlain(doc?.env)) for (const [k, v] of Object.entries(doc.env)) if (NATIVE_FLAG.test(k) && truthy(v)) return { detected: true, source: 'settings', key: k };
  } catch { /* no settings file: not enabled */ }
  return { detected: false, source: null, key: null };
}

/**
 * Add our entry to .mcp.json and .codex/config.toml. Idempotent; never throws for one file's failure. When Claude Code's native
 * Code Mode is on, the .mcp.json entry (the Claude Code / omp surface) is not added, so the model is never offered two code modes.
 */
export async function registerCodeMode({ projectRoot, env = process.env, home } = {}) {
  const state = await readState(projectRoot);
  const native = await detectNativeCodeMode({ env, ...(home ? { home } : {}) });
  const mcp = native.detected ? { status: 'skipped-native-code-mode', created: false } : await editFile(projectRoot, MCP_FILE, (t) => mergeMcpJson(t, true)).catch((e) => ({ status: 'failed', reason: e.message }));
  if (mcp.created) state.mcpJsonCreated = true;
  const codex = await editFile(projectRoot, CODEX_FILE, (t) => mergeCodexToml(t, true), { mustHaveDir: '.codex' }).catch((e) => ({ status: 'failed', reason: e.message }));
  await writeState(projectRoot, state).catch(() => {});
  return { mcp: mcp.status, codex: codex.status, ...(native.detected ? { nativeCodeMode: native } : {}), ...(mcp.reason || codex.reason ? { reason: mcp.reason ?? codex.reason } : {}) };
}

/** Take our entry out again. .mcp.json is deleted only when nothing else is in it and UKit created it. */
export async function unregisterCodeMode({ projectRoot }) {
  const state = await readState(projectRoot);
  const mcp = await editFile(projectRoot, MCP_FILE, (t) => mergeMcpJson(t, false)).catch((e) => ({ status: 'failed', reason: e.message }));
  let mcpStatus = mcp.status;
  if (mcp.emptied) {
    if (state.mcpJsonCreated) await fs.unlink(mcp.file).catch(() => {});
    else await writeFileAtomic(mcp.file, '{}\n'); // the owner's file stays, minus our entry
  }
  const codex = await editFile(projectRoot, CODEX_FILE, (t) => mergeCodexToml(t, false), { mustHaveDir: '.codex' }).catch((e) => ({ status: 'failed', reason: e.message }));
  if (codex.emptied) await fs.unlink(codex.file).catch(() => {});
  if (mcpStatus === 'removed' || mcpStatus === 'absent') { delete state.mcpJsonCreated; await writeState(projectRoot, state).catch(() => {}); }
  return { mcp: mcpStatus, codex: codex.status };
}

/** 'registered' | 'absent' | 'kept' (an owner entry of the same name) per file; for `ukit codemode status`. */
export async function codeModeRegistrationState({ projectRoot }) {
  const probe = async (rel, merge, dir) => {
    if (dir && !(await fs.lstat(path.join(projectRoot, dir)).catch(() => null))?.isDirectory()) return 'no-host';
    const text = await readIfExists(path.join(projectRoot, rel)).catch(() => undefined);
    if (text === undefined) return 'unreadable';
    const r = merge(text);
    return r.status === 'unchanged' ? 'registered' : r.status === 'kept' ? 'kept' : r.status === 'unreadable' ? 'unreadable' : 'absent';
  };
  return {
    mcp: await probe(MCP_FILE, (t) => (t === null ? { status: 'absent' } : mergeMcpJson(t, true))),
    codex: await probe(CODEX_FILE, (t) => (t === null ? { status: 'absent' } : mergeCodexToml(t, true)), '.codex'),
  };
}
