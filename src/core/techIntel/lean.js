// lean.js — Lean Intelligence: bounded, read-only static recon in pure Node, plus optional trusted
// system tools. Zero install. Inspired by github.com/aicodeking/leanrea@09ba4aa0 (MIT, (c) 2026
// AICodeKing); this is an independent Node implementation (no code copied, no shell, no downloads).
// Target bytes are untrusted DATA: they are parsed, never executed, and every target-derived line
// leaves through cleanText (redact + strip control chars + cap).
import fs from 'node:fs/promises';
import { statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runHookProcess } from '../../../template_project/.claude/ukit/runtime/hook-process.mjs';
import { cleanText } from './evidence.js';
import { parseHostJson } from '../fileOps.js';
import { checkTargetArg } from './policy.js';

export const LEAN_VERSION = '1.0.2';
export const TRUSTED_DIRS = Object.freeze(['/usr/bin', '/bin', '/usr/sbin', '/opt/homebrew/bin', '/usr/local/bin', '/home/linuxbrew/.linuxbrew/bin']);

const LIM = Object.freeze({
  maxFiles: 4000, maxDepth: 14, jsFileBytes: 4 * 1024 * 1024, totalBytes: 48 * 1024 * 1024, goScanBytes: 64 * 1024 * 1024,
  stringsBytes: 16 * 1024 * 1024, toolOutput: 256 * 1024, toolLines: 40, sectionLines: 60, maxFinds: 20, surfaceSlices: 40, channels: 60,
  zipEntries: 2000, asarHeader: 64 * 1024 * 1024, strings: 200, wasmNames: 100,
});

const SKIP_DIRS = new Set(['node_modules', '.git']);
const JS_EXT = /\.(?:js|mjs|cjs|jsx)$/i;
export const SURFACE_RE = /(ipcMain\.(?:handle|handleOnce|on|once)|ipcRenderer\.(?:invoke|send|sendSync|on)|contextBridge\.exposeIn(?:Main|Isolated)World|webPreferences|preload:|nodeIntegration|contextIsolation|sandbox|\.node\b)/g;
const CHANNEL_RE = /["']([a-z]+:[a-z0-9:-]+)["']/g;
const NOT_CHANNEL = new Set(['http', 'https', 'file', 'data', 'blob', 'ws', 'wss', 'node', 'mailto', 'javascript', 'chrome', 'devtools', 'about', 'ftp']);
const SOURCEMAP_RE = /\/\/[#@]\s*sourceMappingURL=([^\s'"]{1,200})/;

class StopError extends Error {}
class DeadlineError extends Error {}

/** Only absolute files in fixed system dirs. Never PATH, cwd, project or node_modules. */
export function resolveTrustedTool(name, { dirs = TRUSTED_DIRS, platform = process.platform } = {}) {
  if (platform === 'win32' || typeof name !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,31}$/i.test(name)) return null;
  for (const dir of dirs) {
    if (!path.isAbsolute(dir)) continue;
    const candidate = path.join(dir, name);
    try {
      const st = statSync(candidate);
      if (st.isFile() && (st.mode & 0o111)) return candidate;
    } catch { /* next dir */ }
  }
  return null;
}

/** Minimal child env: fixed system dirs only, scoped HOME/TMPDIR, no tokens or keys. */
export function buildChildEnv({ tmpDir, dirs = TRUSTED_DIRS } = {}) {
  const env = { PATH: dirs.join(path.delimiter), LANG: 'C', LC_ALL: 'C' };
  if (tmpDir) { env.HOME = tmpDir; env.TMPDIR = tmpDir; env.TEMP = tmpDir; env.TMP = tmpDir; }
  return env;
}

const defaultToolRunner = (spec) => runHookProcess({ ...spec, maxBuffer: LIM.toolOutput });

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const uleb = (buf, pos) => {
  let result = 0; let shift = 0; let p = pos;
  for (;;) {
    if (p >= buf.length || shift > 35) throw new RangeError('leb');
    const b = buf[p]; p += 1;
    result += (b & 0x7f) * 2 ** shift; shift += 7;
    if (!(b & 0x80)) return [result, p];
  }
};

function newCollector({ maxBytes }) {
  const sections = new Map();
  const observations = [];
  const unknowns = [];
  const tools = [];
  const inventory = { files: [], exports: [], channels: [], deps: [] };
  const budget = { bytesRead: 0 };
  const c = {
    budget, inventory, tools,
    line(section, text, max = 240) {
      const lines = sections.get(section) ?? [];
      if (lines.length >= LIM.sectionLines) return;
      lines.push(cleanText(text, max));
      sections.set(section, lines);
    },
    obs(type, kind, text, cite = '') {
      if (observations.length >= 60) return;
      observations.push({ type, kind, text: cleanText(text, 300), cite: cleanText(cite, 160) });
    },
    unknown(text) { const t = cleanText(text, 200); if (!unknowns.includes(t) && unknowns.length < 20) unknowns.push(t); },
    result(targetType, extra = {}) {
      let remaining = Math.max(maxBytes * 2, 4096);
      const out = [];
      for (const [name, lines] of sections) {
        const kept = [];
        for (const l of lines) { remaining -= l.length + 1; if (remaining < 0) break; kept.push(l); }
        if (kept.length) out.push({ name, lines: kept });
      }
      return { targetType, sections: out, observations, unknowns, tools, bytesRead: budget.bytesRead, inventory, ...extra };
    },
  };
  return c;
}

/** Per-recon context carrying the probe gate and shared state for sweeps. */
function makeCtx({ finds, stopCheck, deadlineMs, toolRunner, platform, trustedDirs, collector }) {
  const deadline = Date.now() + deadlineMs;
  const needles = (finds ?? []).filter((f) => typeof f === 'string' && f.length > 0 && f.length <= 200).slice(0, 10);
  const needleRes = needles.map((n) => ({ n, re: new RegExp(escapeRe(n), 'g') }));
  const state = { hits: 0, surface: new Map(), surfaceTotal: 0, channels: new Set(), sourcemaps: [], tmpDir: null };
  return {
    c: collector, state, platform, needleRes, trustedDirs,
    async probe() {
      if (await stopCheck().catch(() => false)) throw new StopError('stop-active');
      if (Date.now() > deadline) throw new DeadlineError('deadline');
    },
    remainingMs: () => Math.max(500, deadline - Date.now()),
    async tool(name, args, targets = []) {
      await this.probe();
      const command = resolveTrustedTool(name, { dirs: trustedDirs, platform });
      if (!command) { collector.unknown(`tool-missing: ${name} (pure-Node fallback used)`); return null; }
      for (const t of targets) { if (!checkTargetArg(t).ok || !path.isAbsolute(t)) { collector.unknown(`tool-skipped: ${name} (target argument rejected)`); return null; } }
      if (!state.tmpDir) state.tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-lean-'));
      const started = Date.now();
      let res;
      try {
        res = await toolRunner({ command, args, deadlineMs: Math.min(10_000, this.remainingMs()), env: buildChildEnv({ tmpDir: state.tmpDir, dirs: trustedDirs }), cwd: state.tmpDir });
      } catch { res = { code: 1, stdout: '', failureKind: 'error' }; }
      const ok = res?.code === 0 && (res.failureKind ?? 'none') === 'none';
      collector.tools.push({ name, ms: Date.now() - started, ok });
      if (!ok && !res?.stdout) { collector.unknown(`tool-failed: ${name}`); return null; }
      return String(res.stdout ?? '').slice(0, LIM.toolOutput);
    },
  };
}

/** Literal needle slices (+-200 chars), and the Electron surface / channel / sourcemap sweeps. */
function sweepText(ctx, text, cite) {
  const { c, state } = ctx;
  for (const { n, re } of ctx.needleRes) {
    re.lastIndex = 0;
    let m;
    while (state.hits < LIM.maxFinds && (m = re.exec(text))) {
      state.hits += 1;
      c.obs('observation', 'find', `${n} :: ${text.slice(Math.max(0, m.index - 200), m.index + n.length + 200)}`, `${cite}@${m.index}`);
      if (m[0].length === 0) re.lastIndex += 1;
    }
  }
  const sm = SOURCEMAP_RE.exec(text.length > 65536 ? text.slice(-65536) : text);
  if (sm && state.sourcemaps.length < 10) state.sourcemaps.push(`${cite} -> ${sm[1]}`);
  let m;
  SURFACE_RE.lastIndex = 0;
  let perFile = 0;
  while (perFile < 8 && state.surfaceTotal < LIM.surfaceSlices && (m = SURFACE_RE.exec(text))) {
    const key = m[1];
    const seen = state.surface.get(key) ?? 0;
    state.surface.set(key, seen + 1);
    if (seen >= 4) continue;
    perFile += 1; state.surfaceTotal += 1;
    c.line('electron-surface', `${cite}@${m.index}: ${text.slice(Math.max(0, m.index - 120), m.index + 160)}`, 320);
  }
  CHANNEL_RE.lastIndex = 0;
  while (state.channels.size < LIM.channels * 4 && (m = CHANNEL_RE.exec(text))) {
    if (!NOT_CHANNEL.has(m[1].split(':')[0])) state.channels.add(m[1]);
  }
}

// Strings, regex literals and closed block comments are matched whole, so an opener written inside one is passed over.
const LINE_TOKENS = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\/\*.*?\*\/|(?<=(?:^|[=(,:[!&|?{;])\s*)\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])+\/|(\/\*|(?<=^|[\s;{}])\/\/)/g;

// The code at `index` sits behind a comment opener on its own line (a minified line is only looked at nearby).
function commentedOut(text, index) {
  const before = text.slice(Math.max(0, index - 200), index);
  const line = before.slice(before.lastIndexOf('\n') + 1);
  return /^\s*\*(?!\/)/.test(line) || [...line.matchAll(LINE_TOKENS)].some((m) => m[1] !== undefined);
}

function exportsSummary(text, c) {
  const names = new Set();
  for (const m of text.matchAll(/\bexports\.([A-Za-z_$][\w$]*)\s*=/g)) names.add(m[1]);
  let close = -1;
  for (const m of text.matchAll(/module\.exports\s*=\s*\{/g)) {
    const from = m.index + m[0].length;
    if (from <= close) continue; // inside the object already read
    close = text.indexOf('}', from);
    if (close === -1) { incomplete(c, 'a module.exports object has no end; its export names were not read', 'export'); break; }
    for (const k of text.slice(from, close).split(',')) { const n = /^\s*([A-Za-z_$][\w$]*)/.exec(k)?.[1]; if (n) names.add(n); }
  }
  for (const m of text.matchAll(/\bexport\s*\{([^{}]*)\}/g)) {
    for (const part of m[1].replace(/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g, ' ').split(',')) {
      const words = part.trim().split(/\s+/);
      const n = words[1] === 'as' ? words[2] : words[0];
      if (n !== 'default' && /^[A-Za-z_$][\w$]*$/.test(n ?? '')) names.add(n);
    }
  }
  const reExports = [...text.matchAll(/\bmodule\.exports\s*=\s*require\s*\(|\bexport\s*\*\s*from\b/g)];
  if (reExports.some((m) => !commentedOut(text, m.index))) incomplete(c, 'the main file re-exports another file; those names were not read', 'export');
  for (const m of text.matchAll(/\bexport\s+(?:default\s+)?(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/g)) names.add(m[1]);
  return [...names];
}

// Every file string under the "." entry of `exports`: import and require builds both count, types do not.
function exportTargets(value, out = [], depth = 0) {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object' && depth < 8) {
    for (const [k, v] of Object.entries(value)) if (k !== 'types') exportTargets(v, out, depth + 1);
  }
  return out;
}

// The files a consumer gets for the package name, found the way Node finds them.
function mainFiles(pkg, has, c) {
  const clean = (p) => path.posix.normalize(p).replace(/^\.\//, '').replace(/\/$/, '');
  const found = (p) => [p, `${p}.js`, `${p}.json`, `${p}.node`, path.posix.join(p, 'index.js')].find(has);
  const missing = (p) => incomplete(c, `main file not found or not JavaScript: ${p}`, 'export');
  if (pkg.exports !== undefined && pkg.exports !== null) {
    const x = pkg.exports;
    const subpaths = typeof x === 'object' && !Array.isArray(x) && Object.keys(x).some((k) => k.startsWith('.'));
    const targets = exportTargets(subpaths ? x['.'] : x);
    if (targets.length) {
      // A source, style or unshipped build beside a readable one is not a gap; reading none of them is.
      const files = targets.map(clean).filter((file) => JS_EXT.test(file) && has(file));
      if (!files.length) missing(targets[0]);
      return files;
    }
  }
  const declared = typeof pkg.main === 'string' && pkg.main ? pkg.main : null;
  const file = (declared && found(clean(declared))) || (has('index.js') ? 'index.js' : null);
  if (declared && (!found(clean(declared)) || !JS_EXT.test(file))) missing(declared);
  if (file && JS_EXT.test(file)) return [file];
  // `exports` without "." and no main file to fall back to: say the names are unread.
  if (!declared && pkg.exports !== undefined && pkg.exports !== null) incomplete(c, 'exports has no "." entry and there is no main file', 'export');
  return [];
}

function finishJsSweeps(ctx, mainExports) {
  const { c, state } = ctx;
  const counts = [...state.surface.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} x${v}`);
  if (counts.length) c.obs('observation', 'electron-surface', counts.slice(0, 14).join(', '), 'regex sweep');
  const chans = [...state.channels].sort();
  c.inventory.channels = chans;
  if (chans.length >= LIM.channels * 4) incomplete(c, `channel list capped at ${LIM.channels * 4}`, 'channel');
  for (const ch of chans.slice(0, LIM.channels)) c.line('channels', ch);
  if (chans.length) c.obs('observation', 'channels', `${chans.length} channel-like literals: ${chans.slice(0, 12).join(', ')}`, 'regex sweep');
  if (state.sourcemaps.length) { c.obs('observation', 'sourcemap', `sourceMappingURL in ${state.sourcemaps.length} file(s): ${state.sourcemaps.slice(0, 3).join('; ')}`, 'sourceMappingURL'); for (const s of state.sourcemaps) c.line('sourcemaps', s); }
  if (mainExports?.length) { c.inventory.exports = mainExports; c.obs('observation', 'exports', `main exports: ${mainExports.slice(0, 40).join(', ')}`, 'package main'); }
}

// ---------- entry sources (directory / asar share one sweep) ----------
// What was not read in full cannot prove that something is absent: diffInventory reads these marks.
function incomplete(c, why, ...kinds) {
  if (why) c.unknown(why);
  c.inventory.capped = [...new Set([...(c.inventory.capped ?? []), ...kinds])];
}

function listingCapped(c, max = LIM.maxFiles) {
  incomplete(c, `listing capped at ${max} files; the rest was not read`, 'file');
}

// One part of the tree that was not listed: only paths under it prove nothing.
function unreadPath(c, rel, why) {
  if (!rel) return incomplete(c, why, 'file');
  c.unknown(why);
  (c.inventory.unread ??= []).push(rel);
}

async function walkDir(root, ctx) {
  const entries = [];
  const walk = async (dir, rel, depth) => {
    if (entries.length >= LIM.maxFiles) { listingCapped(ctx.c); return; }
    if (depth > LIM.maxDepth) { unreadPath(ctx.c, rel, `folder deeper than ${LIM.maxDepth} levels not read: ${rel}`); return; }
    let items;
    try { items = await fs.readdir(dir, { withFileTypes: true }); } catch { unreadPath(ctx.c, rel, `folder not readable: ${rel || '.'}`); return; }
    items.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const d of items) {
      if (entries.length >= LIM.maxFiles) { listingCapped(ctx.c); return; }
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isSymbolicLink()) continue;
      if (d.isDirectory()) {
        if (path.join(dir, d.name) === ctx.exclude) { ctx.c.line('excluded', `${r}: the records of this tool itself, not listed`); (ctx.c.inventory.unread ??= []).push(r); }
        else if (!SKIP_DIRS.has(d.name)) await walk(path.join(dir, d.name), r, depth + 1);
        continue;
      }
      if (!d.isFile()) continue;
      const full = path.join(dir, d.name);
      const st = await fs.lstat(full).catch(() => null);
      if (st) entries.push({ path: r, size: st.size, read: (max) => readSlice(full, 0, Math.min(st.size, max)) });
      else unreadPath(ctx.c, r, `file not readable: ${r}`);
    }
  };
  await walk(root, '', 0);
  return entries;
}

async function readSlice(file, pos, len) {
  const fh = await fs.open(file, 'r');
  try {
    const buf = Buffer.alloc(len);
    const { bytesRead } = await fh.read(buf, 0, len, pos);
    return buf.subarray(0, bytesRead);
  } finally { await fh.close(); }
}

const safeAsarName = (n) => typeof n === 'string' && n !== '' && n !== '.' && n !== '..' && !/[\\/\0]/.test(n) && !path.isAbsolute(n);

/** Parse an asar header (pickle) without extraction. Returns {ok, entries, rejected} | {ok:false}. */
async function parseAsar(real, fileSize) {
  const head = await readSlice(real, 0, 16);
  if (head.length < 16 || head.readUInt32LE(0) !== 4) return { ok: false };
  const headerPickleSize = head.readUInt32LE(4);
  const jsonLen = head.readUInt32LE(12);
  if (headerPickleSize < 8 || jsonLen === 0 || jsonLen > LIM.asarHeader || 16 + jsonLen > fileSize || jsonLen > headerPickleSize) return { ok: false };
  let doc;
  try { doc = JSON.parse((await readSlice(real, 16, jsonLen)).toString('utf8')); } catch { return { ok: false }; }
  if (!doc || typeof doc !== 'object' || typeof doc.files !== 'object') return { ok: false };
  const dataOffset = 8 + headerPickleSize;
  const unpackedRoot = `${real}.unpacked`;
  const entries = [];
  let rejected = 0;
  let cut = false;
  const deep = [];
  const skipped = [];
  const walk = (node, rel, depth) => {
    if (entries.length >= LIM.maxFiles) { cut = true; return; }
    if (depth > LIM.maxDepth + 6) { deep.push(rel); return; }
    for (const [name, child] of Object.entries(node.files ?? {})) {
      if (!safeAsarName(name) || !child || typeof child !== 'object') { rejected += 1; skipped.push(rel ? `${rel}/${name}` : name); continue; }
      const r = rel ? `${rel}/${name}` : name;
      if (child.files) { walk(child, r, depth + 1); continue; }
      if (typeof child.link === 'string') continue; // a symlink entry has no data of its own, like one on disk
      const size = Number(child.size);
      if (!Number.isInteger(size) || size < 0) { rejected += 1; skipped.push(r); continue; }
      if (child.unpacked === true) {
        const full = path.join(unpackedRoot, ...r.split('/'));
        entries.push({ path: r, size, unpacked: true, read: async (max) => {
          const rp = await fs.realpath(full).catch(() => null);
          if (!rp || !(rp === unpackedRoot || rp.startsWith(unpackedRoot + path.sep))) return Buffer.alloc(0);
          return readSlice(rp, 0, Math.min(size, max));
        } });
        continue;
      }
      const offset = Number(child.offset);
      if (!Number.isInteger(offset) || offset < 0 || dataOffset + offset + size > fileSize) { rejected += 1; skipped.push(r); continue; }
      entries.push({ path: r, size, read: (max) => readSlice(real, dataOffset + offset, Math.min(size, max)) });
    }
  };
  walk(doc, '', 0);
  return { ok: true, entries, rejected, cut, deep, skipped };
}

async function reconEntries(ctx, entries, label) {
  const { c } = ctx;
  const js = entries.filter((e) => JS_EXT.test(e.path));
  // whole listing: a cut one makes compare report present files as added/removed
  c.inventory.files = entries.map((e) => e.path);
  c.obs('observation', 'inventory', `${label}: ${entries.length} files, ${js.length} JS`, 'listing');
  c.line('files', `${entries.length} files, ${js.length} JS${entries.length > 40 ? ' (first 40 listed)' : ''}`);
  for (const e of entries.slice(0, 40)) c.line('files', `${e.path} (${e.size})`);

  const pkgEntry = entries.find((e) => e.path === 'package.json');
  let mains = [];
  if (pkgEntry) {
    try {
      const pkg = parseHostJson((await pkgEntry.read(256 * 1024)).toString('utf8'));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      const electron = deps.electron ?? null;
      const listed = new Set(entries.map((e) => e.path));
      mains = mainFiles(pkg, (p) => listed.has(p), c);
      c.obs('observation', 'package', `${pkg.name ?? '?'}@${pkg.version ?? '?'} main=${pkg.main ?? '-'}${electron ? ` electron=${electron}` : ''}`, 'package.json');
      c.inventory.deps = Object.entries(pkg.dependencies ?? {}).map(([k, v]) => `${k}@${v}`);
      c.line('package', `name=${pkg.name} version=${pkg.version} main=${pkg.main}`);
      for (const d of c.inventory.deps.slice(0, 30)) c.line('package', `dep ${d}`);
    } catch { incomplete(c, 'package.json unreadable or invalid JSON', 'dep', 'export'); }
  }
  // main (if any) first so exports are summarised even when budgets run out
  const ordered = [...js].sort((a, b) => mains.includes(b.path) - mains.includes(a.path));
  let mainExports = null;
  try {
    for (const e of ordered) {
      await ctx.probe();
      if (c.budget.bytesRead >= LIM.totalBytes) { incomplete(c, 'byte budget reached; remaining JS files not scanned', 'channel', 'export'); break; }
      const buf = await e.read(LIM.jsFileBytes);
      c.budget.bytesRead += buf.length;
      if (e.size > LIM.jsFileBytes) incomplete(c, `${e.path} truncated to ${LIM.jsFileBytes} bytes`, 'channel', 'export');
      const text = buf.toString('latin1');
      sweepText(ctx, text, e.path);
      if (mains.includes(e.path)) mainExports = [...new Set([...(mainExports ?? []), ...exportsSummary(text, c)])];
    }
  } finally { finishJsSweeps(ctx, mainExports); }
  if (js.length === 0) c.unknown('no JS files found in target');
}

// ---------- binary formats ----------
const MACH_CPU = new Map([[7, 'i386'], [12, 'arm'], [0x01000007, 'x86_64'], [0x0100000c, 'arm64'], [0x0200000c, 'arm64_32']]);
const PE_MACHINE = new Map([[0x14c, 'x86'], [0x8664, 'x86_64'], [0xaa64, 'arm64'], [0x1c0, 'arm']]);
const ELF_MACHINE = new Map([[3, 'x86'], [8, 'mips'], [20, 'ppc'], [21, 'ppc64'], [40, 'arm'], [62, 'x86_64'], [183, 'aarch64'], [243, 'riscv']]);

export function detectType(head, st) {
  if (st.isDirectory()) return 'directory';
  if (head.length >= 4) {
    const m = head.readUInt32BE(0);
    if (m === 0x7f454c46) return 'elf';
    if ([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe].includes(m)) return 'macho';
    if (m === 0xcafebabe) return head.length >= 8 && head.readUInt32BE(4) < 40 ? 'macho-fat' : 'java-class';
    if (m === 0x0061736d) return 'wasm';
    if (head[0] === 0x4d && head[1] === 0x5a) return 'pe';
    if (head[0] === 0xc6 && head[1] === 0x1f && head[2] === 0xbc && head[3] === 0x03) return 'hermes';
    if (head.subarray(0, 4).toString('latin1') === 'PK\x03\x04' || head.subarray(0, 4).toString('latin1') === 'PK\x05\x06') return 'zip';
    if (head.subarray(0, 15).toString('latin1') === 'SQLite format 3') return 'sqlite';
    if (head.readUInt32LE(0) === 4 && head.length >= 16 && st.size > 16) return 'asar?';
  }
  return head.includes(0) ? 'binary' : 'text';
}

function archOf(type, head) {
  try {
    if (type === 'elf') {
      const le = head[5] === 1;
      const machine = le ? head.readUInt16LE(18) : head.readUInt16BE(18);
      return `${head[4] === 2 ? '64' : '32'}-bit ${ELF_MACHINE.get(machine) ?? `machine ${machine}`}`;
    }
    if (type === 'macho') {
      const le = head.readUInt32BE(0) === 0xcefaedfe || head.readUInt32BE(0) === 0xcffaedfe;
      const cpu = le ? head.readUInt32LE(4) : head.readUInt32BE(4);
      return MACH_CPU.get(cpu) ?? `cputype ${cpu}`;
    }
    if (type === 'macho-fat') {
      const n = Math.min(head.readUInt32BE(4), 6);
      const archs = [];
      for (let i = 0; i < n && 8 + i * 20 + 4 <= head.length; i += 1) { const cpu = head.readUInt32BE(8 + i * 20); archs.push(MACH_CPU.get(cpu) ?? `cputype ${cpu}`); }
      return `universal: ${archs.join(', ')}`;
    }
    if (type === 'pe') {
      const off = head.readUInt32LE(0x3c);
      if (off + 6 <= head.length && head.readUInt32LE(off) === 0x00004550) return PE_MACHINE.get(head.readUInt16LE(off + 4)) ?? 'unknown machine';
    }
  } catch { /* fall through */ }
  return null;
}

/** Go buildinfo (Go >= 1.18 inline strings). Pure-Node bounded scan. */
async function goBuildInfo(real, size, c) {
  const MAGIC = Buffer.from('\xff Go buildinf:', 'latin1');
  const chunk = 4 * 1024 * 1024;
  const limit = Math.min(size, LIM.goScanBytes);
  const fh = await fs.open(real, 'r');
  try {
    for (let pos = 0; pos < limit; pos += chunk) {
      const buf = Buffer.alloc(chunk + 16);
      const { bytesRead } = await fh.read(buf, 0, chunk + 16, pos);
      c.budget.bytesRead += bytesRead;
      let from = 0;
      for (;;) {
        const i = buf.subarray(0, bytesRead).indexOf(MAGIC, from);
        if (i < 0) break;
        from = i + 1;
        if ((pos + i) % 16 !== 0) continue;
        const hdr = Buffer.alloc(32 + 66000);
        const got = (await fh.read(hdr, 0, hdr.length, pos + i)).bytesRead;
        return parseGoHeader(hdr.subarray(0, got));
      }
      if (bytesRead < chunk) break;
    }
  } finally { await fh.close(); }
  return null;
}

function parseGoHeader(h) {
  const flags = h[15];
  if (!(flags & 2)) return { legacy: true };
  try {
    let [len, p] = uleb(h, 32);
    const version = h.subarray(p, p + len).toString('utf8'); p += len;
    [len, p] = uleb(h, p);
    let mod = h.subarray(p, p + len).toString('utf8');
    if (mod.length >= 33) mod = mod.slice(16, -16);
    const info = { version, path: null, mod: null, deps: [], settings: [] };
    for (const line of mod.split('\n')) {
      const [k, ...rest] = line.split('\t');
      if (k === 'path') info.path = rest[0];
      else if (k === 'mod') info.mod = `${rest[0]}@${rest[1] ?? ''}`;
      else if (k === 'dep') info.deps.push(`${rest[0]}@${rest[1] ?? ''}`);
      else if (k === 'build') info.settings.push(rest.join('\t'));
    }
    return info;
  } catch { return { legacy: false, bad: true }; }
}

function printableStrings(buf, { min = 6, cap = LIM.strings } = {}) {
  const out = new Set();
  let start = -1;
  for (let i = 0; i <= buf.length && out.size < cap * 3; i += 1) {
    const b = i < buf.length ? buf[i] : 0;
    if (b >= 0x20 && b < 0x7f) { if (start < 0) start = i; continue; }
    if (start >= 0 && i - start >= min) {
      const s = buf.toString('latin1', start, Math.min(i, start + 200));
      if (/[A-Za-z]{4}/.test(s) && !/^(.)\1+$/.test(s) && /[./:_-]|[a-z][A-Z]/.test(s)) out.add(s);
    }
    start = -1;
  }
  return [...out].slice(0, cap);
}

async function reconNativeBinary(ctx, real, st, type, head) {
  const { c } = ctx;
  const arch = archOf(type, head);
  c.obs('observation', 'format', `${type}${arch ? ` ${arch}` : ''}, ${st.size} bytes`, 'header');
  c.line('format', `${type} ${arch ?? ''} size=${st.size}`);

  await ctx.probe();
  const go = await goBuildInfo(real, st.size, c);
  if (go?.version) {
    c.obs('observation', 'go-buildinfo', `Go toolchain ${go.version}${go.path ? ` path=${go.path}` : ''}${go.mod ? ` mod=${go.mod}` : ''}, ${go.deps.length} deps`, 'buildinfo');
    c.line('go', `toolchain ${go.version}`);
    if (go.path) c.line('go', `path ${go.path}`);
    if (go.mod) c.line('go', `mod ${go.mod}`);
    for (const d of go.deps.slice(0, 40)) c.line('go', `dep ${d}`);
    c.inventory.deps = go.deps;
    for (const s of go.settings.slice(0, 20)) c.line('go-build', s);
  } else if (go) c.unknown('Go buildinfo found but not in the inline (Go >= 1.18) format; version unknown');

  const libs = [];
  const isDarwin = ctx.platform === 'darwin';
  const probes = [];
  if ((type === 'macho' || type === 'macho-fat') && isDarwin) probes.push(['otool', ['-L', real], 'libs'], ['nm', ['-gU', real], 'exports'], ['nm', ['-u', real], 'imports']);
  else if (type === 'elf' && ctx.platform !== 'win32') probes.push(['readelf', ['-dW', real], 'libs'], ['nm', ['-D', '--defined-only', real], 'exports']);
  else if (type === 'pe' && ctx.platform !== 'win32') probes.push(['objdump', ['-x', real], 'libs']);
  for (const [name, args, section] of probes) {
    const out = await ctx.tool(name, args, [real]);
    if (out == null) continue;
    const lines = out.split('\n').map((l) => l.trim()).filter(Boolean);
    const take = section === 'libs' && name === 'objdump' ? lines.filter((l) => /DLL Name|Machine|Subsystem/i.test(l)) : lines;
    libs.push(...take);
    for (const l of take.slice(0, LIM.toolLines)) c.line(section, l);
    c.obs('observation', section, `${name}: ${take.length} line(s)`, name);
  }

  await ctx.probe();
  const sample = await readSlice(real, 0, Math.min(st.size, LIM.stringsBytes));
  c.budget.bytesRead += sample.length;
  if (st.size > LIM.stringsBytes) c.unknown(`binary scanned only for the first ${LIM.stringsBytes} bytes`);
  const strs = printableStrings(sample);
  if (!libs.length) {
    c.unknown('no trusted system tool output; linked libraries/exports from printable strings only');
    for (const s of strs.slice(0, 60)) c.line('strings', s, 200);
  }
  const rustc = /\/rustc\/([0-9a-f]{40})/.exec(sample.toString('latin1'));
  if (rustc) c.obs('inference', 'rust', `Rust toolchain commit ${rustc[1]} (path hint)`, 'string /rustc/');
  const crates = new Set();
  for (const m of sample.toString('latin1').matchAll(/([a-z][a-z0-9_-]{1,40})-(\d+\.\d+\.\d+)\/src/g)) { crates.add(`${m[1]}@${m[2]}`); if (crates.size >= 30) break; }
  if (crates.size) { c.obs('inference', 'rust', `crate path hints: ${[...crates].slice(0, 10).join(', ')}`, 'string crate-x.y.z/src'); for (const x of crates) c.line('rust-crates', x); }
  if (ctx.needleRes.length) sweepText(ctx, sample.toString('latin1'), path.basename(real));
}

async function reconWasm(ctx, real, st) {
  const { c } = ctx;
  const buf = await readSlice(real, 0, Math.min(st.size, 32 * 1024 * 1024));
  c.budget.bytesRead += buf.length;
  c.obs('observation', 'format', `wasm version ${buf.readUInt32LE(4)}, ${st.size} bytes`, 'header');
  const sections = [];
  const imports = []; const exportsList = [];
  const str = (p) => { const [l, q] = uleb(buf, p); return [buf.toString('utf8', q, q + l), q + l]; };
  try {
    let p = 8;
    while (p < buf.length) {
      const id = buf[p]; const [size, q] = uleb(buf, p + 1);
      sections.push(`${id}:${size}`);
      if (id === 7 && size >= 4 * 1024 * 1024) incomplete(c, 'wasm export section too large; names partial', 'export');
      if ((id === 2 || id === 7) && size < 4 * 1024 * 1024) {
        let [count, r] = uleb(buf, q);
        for (let i = 0; i < count && imports.length + exportsList.length < LIM.wasmNames * 2; i += 1) {
          if (id === 2) {
            let mod; let field;
            [mod, r] = str(r); [field, r] = str(r);
            const kind = buf[r]; r += 1;
            if (kind === 0) r = uleb(buf, r)[1];
            else if (kind === 1) { r += 1; const f = uleb(buf, r); r = f[1]; r = uleb(buf, r)[1]; if (f[0] & 1) r = uleb(buf, r)[1]; }
            else if (kind === 2) { const f = uleb(buf, r); r = f[1]; r = uleb(buf, r)[1]; if (f[0] & 1) r = uleb(buf, r)[1]; }
            else r += 2;
            imports.push(`${mod}.${field}`);
          } else {
            let name;
            [name, r] = str(r); r += 1; r = uleb(buf, r)[1];
            exportsList.push(name);
          }
        }
      }
      p = q + size;
    }
  } catch { incomplete(c, 'wasm sections truncated or malformed; names partial', 'export'); }
  if (imports.length + exportsList.length >= LIM.wasmNames * 2 || st.size > buf.length) incomplete(c, 'wasm names partial: size or name limit reached', 'export');
  c.line('sections', `id:size ${sections.slice(0, 30).join(' ')}`);
  for (const n of imports.slice(0, LIM.wasmNames)) c.line('imports', n);
  for (const n of exportsList.slice(0, LIM.wasmNames)) c.line('exports', n);
  c.inventory.exports = exportsList;
  c.obs('observation', 'wasm', `${imports.length} imports, ${exportsList.length} exports, ${sections.length} sections`, 'section parse');
  if (ctx.needleRes.length) sweepText(ctx, buf.toString('latin1'), path.basename(real));
}

async function reconSqlite(ctx, real, st, head) {
  const { c } = ctx;
  const ps = head.readUInt16BE(16);
  c.obs('observation', 'format', `SQLite database page_size=${ps === 1 ? 65536 : ps} pages=${head.readUInt32BE(28)} user_version=${head.readUInt32BE(60)} encoding=${head.readUInt32BE(56)}, ${st.size} bytes`, 'header');
  const uri = `file:${real.replace(/[%?#]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)}?mode=ro&immutable=1`;
  const out = await ctx.tool('sqlite3', ['-readonly', uri, '.schema'], [real]);
  if (out == null) { c.unknown('sqlite3 not available; schema unknown (header fields only)'); return; }
  const lines = out.split('\n').filter(Boolean);
  for (const l of lines.slice(0, LIM.sectionLines)) c.line('schema', l, 300);
  c.obs('observation', 'schema', `${lines.filter((l) => /^CREATE/i.test(l)).length} CREATE statements`, 'sqlite3 .schema');
}

async function reconZip(ctx, real, st) {
  const { c } = ctx;
  const tail = await readSlice(real, Math.max(0, st.size - 65557), Math.min(st.size, 65557));
  const e = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (e < 0 || e + 22 > tail.length) { c.unknown('zip central directory not found'); return; }
  const count = tail.readUInt16LE(e + 10); const cdSize = tail.readUInt32LE(e + 12); const cdOff = tail.readUInt32LE(e + 16);
  if (cdOff === 0xffffffff || cdSize > 32 * 1024 * 1024 || cdOff + cdSize > st.size) { c.unknown('zip64 or oversized central directory not parsed'); return; }
  const cd = await readSlice(real, cdOff, cdSize);
  c.budget.bytesRead += cd.length;
  const names = [];
  for (let p = 0; p + 46 <= cd.length && names.length < LIM.zipEntries && cd.readUInt32LE(p) === 0x02014b50;) {
    const n = cd.readUInt16LE(p + 28); const x = cd.readUInt16LE(p + 30); const k = cd.readUInt16LE(p + 32);
    names.push(cd.toString('utf8', p + 46, p + 46 + n));
    p += 46 + n + x + k;
  }
  c.inventory.files = names;
  if (names.length >= LIM.zipEntries && count > names.length) listingCapped(c, LIM.zipEntries);
  c.obs('observation', 'format', `zip archive, ${count} entries (${names.length} listed)`, 'central directory');
  for (const n of names.slice(0, 50)) c.line('entries', n);
  if (names.includes('classes.dex') || names.some((n) => /^classes\d*\.dex$/.test(n))) c.obs('inference', 'platform', 'classes.dex present: Android app (apk)', 'zip entries');
  if (names.some((n) => /^lib\/[^/]+\/libflutter\.so$/.test(n))) c.obs('inference', 'platform', 'libflutter.so present: Flutter app', 'zip entries');
  if (names.some((n) => /^lib\/[^/]+\/libhermes\.so$/.test(n))) c.obs('inference', 'platform', 'libhermes.so present: React Native (Hermes)', 'zip entries');
  if (names.some((n) => /\.class$/.test(n))) c.obs('inference', 'platform', 'JVM .class files present: jar/Java', 'zip entries');
}

async function reconText(ctx, real, st) {
  const { c } = ctx;
  const buf = await readSlice(real, 0, Math.min(st.size, LIM.jsFileBytes));
  c.budget.bytesRead += buf.length;
  c.obs('observation', 'format', `text/JS file, ${st.size} bytes${st.size > LIM.jsFileBytes ? ` (first ${LIM.jsFileBytes} scanned)` : ''}`, 'stat');
  const text = buf.toString('latin1');
  sweepText(ctx, text, path.basename(real));
  if (st.size > LIM.jsFileBytes) incomplete(c, `only the first ${LIM.jsFileBytes} bytes scanned`, 'channel', 'export');
  finishJsSweeps(ctx, exportsSummary(text, c));
}

// ---------- entrypoint ----------
/**
 * leanRecon({real, kind, finds, maxBytes, deadlineMs, stopCheck, toolRunner, platform, trustedDirs})
 * -> {targetType, sections, observations, unknowns, tools, bytesRead, inventory, aborted?}
 * Never throws; a stop yields `aborted: 'stop-active'`, a deadline yields partial results + unknown.
 */
export async function leanRecon({ real, kind, finds = [], maxBytes = 6144, deadlineMs = 20000, stopCheck = async () => false, toolRunner = defaultToolRunner, platform = process.platform, trustedDirs = TRUSTED_DIRS, exclude = null }) {
  const c = newCollector({ maxBytes });
  const ctx = makeCtx({ finds, stopCheck, deadlineMs, toolRunner, platform, trustedDirs, collector: c });
  ctx.exclude = exclude;
  let targetType = 'unknown';
  let aborted = null;
  let partial = false;
  try {
    const st = await fs.lstat(real);
    const head = st.isFile() ? await readSlice(real, 0, Math.min(64, st.size)) : Buffer.alloc(0);
    targetType = detectType(head, st);
    if (kind === 'directory' && !st.isDirectory()) targetType = detectType(head, st);
    await ctx.probe();
    if (targetType === 'asar?') {
      const asar = await parseAsar(real, st.size);
      if (asar.ok) {
        targetType = 'asar';
        c.obs('observation', 'format', `asar archive, ${asar.entries.length} files${asar.rejected ? `, ${asar.rejected} unsafe entries rejected` : ''}`, 'pickle header');
        if (asar.rejected) c.unknown(`${asar.rejected} asar entries rejected (path traversal or invalid offsets)`);
        if (asar.cut) listingCapped(c);
        for (const rel of asar.deep) unreadPath(c, rel, `asar folder too deep, not read: ${rel}`);
        if (asar.skipped.length) c.inventory.unread = [...(c.inventory.unread ?? []), ...asar.skipped];
        await reconEntries(ctx, asar.entries, 'asar');
      } else targetType = 'binary';
    }
    if (targetType === 'directory') await reconEntries(ctx, await walkDir(real, ctx), 'directory');
    else if (['elf', 'macho', 'macho-fat', 'pe'].includes(targetType)) await reconNativeBinary(ctx, real, st, targetType, await readSlice(real, 0, Math.min(4096, st.size)));
    else if (targetType === 'wasm') await reconWasm(ctx, real, st);
    else if (targetType === 'sqlite') await reconSqlite(ctx, real, st, await readSlice(real, 0, 100));
    else if (targetType === 'zip') await reconZip(ctx, real, st);
    else if (targetType === 'hermes') { c.obs('observation', 'format', `Hermes bytecode version ${head.readUInt32LE(4)}`, 'header'); c.unknown('needs hbc-decompiler (not bundled); bytecode not decompiled'); }
    else if (targetType === 'text') await reconText(ctx, real, st);
    else if (targetType === 'java-class') c.obs('observation', 'format', 'Java class file', 'header');
    else if (targetType === 'binary') { c.obs('observation', 'format', `unrecognised binary, ${st.size} bytes`, 'magic bytes'); c.unknown('unknown binary format'); }
  } catch (e) {
    if (e instanceof StopError) aborted = 'stop-active';
    else if (e instanceof DeadlineError) { c.unknown('deadline reached; results are partial'); partial = true; }
    else { c.unknown(`read-error: ${e?.code ?? e?.message ?? 'unexpected'}`); partial = true; }
  } finally {
    if (ctx.state.tmpDir) await fs.rm(ctx.state.tmpDir, { recursive: true, force: true }).catch(() => {});
  }
  if (partial) incomplete(c, null, 'file', 'export', 'channel', 'dep');
  const result = c.result(targetType);
  if (aborted) result.aborted = aborted;
  if (partial) result.partial = true;
  return result;
}
