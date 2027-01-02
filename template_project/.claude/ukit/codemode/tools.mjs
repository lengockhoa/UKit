// Code Mode tool set. Read-only tools by default; `writeFile` (idempotent-write) is registered only when config.writes === true.
// Tools never authorize anything themselves: the broker resolves + authorizes every path and hands a context in.
//   tool = { name, class, schema, maxResultBytes, hosts:[host tool names for permission rules], targets(args)->[{path, kind}], run(args, ctx) }
//   ctx  = { projectRoot, paths:[{abs, real, rel}], allowFile(abs)->bool (sync, authorizes walked files), limit (bytes budget), signal, now }
// There is deliberately no tool that runs code, a shell or another program (nested execution is impossible).
import crypto from 'node:crypto';

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { CodeModeError, OP_CLASSES } from './contracts.mjs';
import { loadNative } from './native-bridge.mjs';

export class ToolError extends CodeModeError {
  constructor(category, message, extra = {}) { super(category, message, extra); this.name = 'ToolError'; }
}

const KIB = 1024;
export const DEFAULT_SKIP_DIRS = Object.freeze(['node_modules', '.git']);
const SENSITIVE_NAME = /^(?:\.env(?:\..*)?|\.npmrc|\.pypirc|\.netrc|\.git-credentials|id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?|.*\.(?:pem|key|p12|pfx|jks|keystore|ppk)|credentials(?:\.json)?|.*\.tfstate)$/i;
/** Names a walk never reports or reads (credential/key material); explicit targets still go through the guards. */
export const isSensitiveName = (name) => SENSITIVE_NAME.test(name) && !/\.pub$/i.test(name) && !/^\.env\.(?:example|sample|template)$/i.test(name);
const WALK_MAX_FILES = 50_000;
const GREP_MAX_FILES = 5_000;
const GREP_MAX_FILE_BYTES = 2 * 1024 * 1024;
const GREP_MAX_LINE = 2_000;
const GREP_TIME_MS = 8_000;
const LINE_SCAN_CAP = 64 * 1024 * 1024;

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const posix = (p) => p.split(path.sep).join('/');
const jsonBytes = (v) => Buffer.byteLength(JSON.stringify(v) ?? 'null');

// --- schema validation (a small JSON-schema subset: object/string/integer/boolean, enum, bounds, required, no extras) ---------
export function validateArgs(schema, args) {
  const errors = [];
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return { ok: false, errors: ['arguments must be an object'] };
  const props = schema.properties ?? {};
  for (const key of Object.keys(args)) if (!(key in props)) errors.push(`unknown argument "${key}"`);
  for (const key of schema.required ?? []) if (args[key] === undefined) errors.push(`missing argument "${key}"`);
  for (const [key, def] of Object.entries(props)) {
    const v = args[key];
    if (v === undefined) continue;
    if (def.type === 'string') {
      if (typeof v !== 'string') { errors.push(`"${key}" must be a string`); continue; }
      if (v.includes('\0')) errors.push(`"${key}" must not contain NUL`);
      if (def.minLength !== undefined && v.length < def.minLength) errors.push(`"${key}" is too short`);
      if (def.maxLength !== undefined && v.length > def.maxLength) errors.push(`"${key}" is too long (max ${def.maxLength})`);
      if (def.enum && !def.enum.includes(v)) errors.push(`"${key}" must be one of ${def.enum.join(', ')}`);
      if (def.pattern && !new RegExp(def.pattern).test(v)) errors.push(`"${key}" has an invalid format`);
    } else if (def.type === 'integer') {
      if (!Number.isSafeInteger(v)) { errors.push(`"${key}" must be an integer`); continue; }
      if (def.minimum !== undefined && v < def.minimum) errors.push(`"${key}" must be >= ${def.minimum}`);
      if (def.maximum !== undefined && v > def.maximum) errors.push(`"${key}" must be <= ${def.maximum}`);
    } else if (def.type === 'boolean') {
      if (typeof v !== 'boolean') errors.push(`"${key}" must be a boolean`);
    }
  }
  return { ok: errors.length === 0, errors };
}

// --- globs ---------------------------------------------------------------------------------------------------------------
/** Glob -> anchored RegExp over '/'-separated relative paths. Supports **, *, ?, {a,b}, [abc]. Linear-time by construction. */
export function globToRegExp(glob) {
  let out = '';
  let inBrace = false;
  for (let i = 0; i < glob.length; i += 1) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        if (glob[i + 2] === '/') { out += '(?:[^/]+/)*'; i += 2; } else { out += '[^]*'; i += 1; }
      } else out += '[^/]*';
    } else if (c === '?') out += '[^/]';
    else if (c === '{') { out += '(?:'; inBrace = true; }
    else if (c === '}' && inBrace) { out += ')'; inBrace = false; }
    else if (c === ',' && inBrace) out += '|';
    else if (c === '[') {
      const end = glob.indexOf(']', i + 2);
      if (end === -1) out += '\\[';
      else { out += `[${glob.slice(i + 1, end).replace(/[\\^]/g, '\\$&')}]`; i = end; }
    } else out += c.replace(/[.+^$()|\\\]]/g, '\\$&');
  }
  if (inBrace) out = out.replace(/\(\?:(?!.*\(\?:)/, '\\(\\?:');
  return new RegExp(`^${out}$`);
}
const globMatcher = (pattern) => {
  const re = globToRegExp(pattern.replace(/^\.\//, ''));
  return pattern.includes('/') ? (rel) => re.test(rel) : (rel) => re.test(rel.slice(rel.lastIndexOf('/') + 1));
};

async function* walk(rootAbs, ctx, { skipDirs = DEFAULT_SKIP_DIRS, maxFiles = WALK_MAX_FILES, pre = null } = {}) {
  let count = 0;
  const stack = [rootAbs];
  while (stack.length) {
    if (ctx.signal?.aborted) return;
    const dir = stack.pop();
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    const subdirs = [];
    for (const e of entries) {
      if (e.isSymbolicLink()) continue; // never follow links during a walk
      const abs = path.join(dir, e.name);
      if (e.isDirectory()) { if (!skipDirs.includes(e.name)) subdirs.push(abs); continue; }
      if (!e.isFile() || isSensitiveName(e.name)) continue;
      if (pre && !pre(abs)) continue;
      if (!ctx.allowFile(abs)) continue;
      count += 1;
      if (count > maxFiles) { yield { limit: true }; return; }
      yield { abs };
    }
    for (let i = subdirs.length - 1; i >= 0; i -= 1) stack.push(subdirs[i]);
  }
}

/**
 * TOCTOU guard: the broker authorized `file` by its real path a moment ago. True only when `file` still resolves to itself (no symlink
 * was swapped into it or any ancestor since) and stays inside the project. Call again after opening and before a rename.
 */
export function stillConfined(projectRoot, file) {
  try {
    const real = fs.realpathSync.native(file);
    if (real !== file) return false;
    const rel = path.relative(projectRoot, real);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  } catch { return false; }
}
const NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0; // undefined on Windows; the real-path re-check below covers it there

const relOf = (ctx, abs) => posix(path.relative(ctx.projectRoot, abs));

// --- read -----------------------------------------------------------------------------------------------------------------
const trimToBudget = (text, limit) => {
  let t = text; let cut = false;
  while (t.length > 0 && jsonBytes(t) > limit) { t = t.slice(0, Math.floor(t.length * 0.8)); cut = true; }
  return { text: t, cut };
};

async function readRun(args, ctx) {
  const target = ctx.paths[0];
  const st = await fsp.stat(target.real).catch(mapFsError);
  if (!st.isFile()) throw new ToolError('invalid-args', 'not a regular file');
  const hardMax = Math.max(0, Math.min(args.maxBytes ?? 262_144, 524_288, ctx.limit - 512));
  if (hardMax <= 0) throw new ToolError('output-too-large', 'intermediate byte budget exhausted');
  const handle = await fsp.open(target.real, fs.constants.O_RDONLY | NOFOLLOW).catch(mapFsError);
  try {
    // the path was authorized before it was opened: make sure the opened file is that file and the path still resolves inside the project
    const opened = await handle.stat();
    if (!opened.isFile() || opened.ino !== st.ino || opened.dev !== st.dev || !stillConfined(ctx.projectRoot, target.real)) throw new ToolError('permission-denied', 'path changed while it was being read; read denied');
    let buf; let truncated; let total = st.size;
    const lineMode = args.offset !== undefined || args.lines !== undefined;
    if (!lineMode) {
      const want = Math.min(st.size, hardMax);
      buf = Buffer.alloc(want);
      const { bytesRead } = await handle.read(buf, 0, want, 0);
      buf = buf.subarray(0, bytesRead);
      truncated = st.size > want;
    } else {
      const skipLines = args.offset ?? 0; const takeLines = args.lines ?? Infinity;
      const chunk = Buffer.alloc(64 * KIB); const kept = []; let keptBytes = 0; let lineNo = 0; let pos = 0; truncated = false;
      scan: while (pos < st.size && pos < LINE_SCAN_CAP) {
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, pos);
        if (bytesRead <= 0) break;
        let start = 0;
        for (let i = 0; i < bytesRead; i += 1) {
          if (chunk[i] === 10) {
            if (lineNo >= skipLines) { kept.push(Buffer.from(chunk.subarray(start, i + 1))); keptBytes += i + 1 - start; }
            lineNo += 1; start = i + 1;
            if (lineNo >= skipLines + takeLines) { truncated = pos + i + 1 < st.size; break scan; }
          }
          if (keptBytes > hardMax) { truncated = true; break scan; }
        }
        if (start < bytesRead && lineNo >= skipLines) { kept.push(Buffer.from(chunk.subarray(start, bytesRead))); keptBytes += bytesRead - start; }
        pos += bytesRead;
        if (keptBytes > hardMax) { truncated = true; break; }
      }
      if (pos >= LINE_SCAN_CAP && pos < st.size) truncated = true;
      buf = Buffer.concat(kept).subarray(0, hardMax);
      if (keptBytes > hardMax) truncated = true;
    }
    if (buf.subarray(0, 8192).includes(0)) throw new ToolError('invalid-args', 'binary file (contains NUL)');
    let text = buf.toString('utf8');
    if (truncated && text.endsWith('\uFFFD')) text = text.slice(0, -1); // a cut multi-byte character
    const fitted = trimToBudget(text, ctx.limit - 256);
    return { path: target.rel, text: fitted.text, bytes: total, truncated: truncated || fitted.cut };
  } finally { await handle.close().catch(() => {}); }
}

function mapFsError(error, extra = {}) {
  const code = error?.code;
  if (code === 'ENOENT' || code === 'ENOTDIR') throw new ToolError('invalid-args', 'not found', { code: 'ENOENT', ...extra });
  if (code === 'EACCES' || code === 'EPERM') throw new ToolError('permission-denied', 'operating system denied access', { code, ...extra });
  if (code === 'EISDIR') throw new ToolError('invalid-args', 'is a directory', { code, ...extra });
  throw new ToolError('internal', `filesystem error ${code ?? ''}`.trim(), { code, ...extra });
}

// --- list / glob / stat ---------------------------------------------------------------------------------------------------
async function listRun(args, ctx) {
  const dir = ctx.paths[0];
  const match = args.glob ? globMatcher(args.glob) : null;
  const names = await fsp.readdir(dir.real, { withFileTypes: true }).catch(mapFsError);
  names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const max = args.maxEntries ?? 200; const entries = []; let truncated = false; let bytes = 0;
  for (const e of names) {
    if (DEFAULT_SKIP_DIRS.includes(e.name) || isSensitiveName(e.name)) continue;
    if (match && !match(e.name)) continue;
    const type = e.isSymbolicLink() ? 'symlink' : e.isDirectory() ? 'dir' : e.isFile() ? 'file' : 'other';
    if (type === 'file' && !ctx.allowFile(path.join(dir.real, e.name))) continue;
    const entry = { name: e.name, type };
    bytes += jsonBytes(entry) + 1;
    if (entries.length >= max || bytes > ctx.limit - 512) { truncated = true; break; }
    entries.push(entry);
  }
  return { dir: dir.rel || '.', entries, truncated };
}

async function globRun(args, ctx) {
  const match = globMatcher(args.pattern);
  const max = args.maxEntries ?? 200; const paths = []; let truncated = false; let bytes = 0;
  for await (const item of walk(ctx.paths[0].real, ctx, { pre: (abs) => match(relOf(ctx, abs)) })) {
    if (item.limit) { truncated = true; break; }
    const rel = relOf(ctx, item.abs);
    bytes += Buffer.byteLength(rel) + 4;
    if (paths.length >= max || bytes > ctx.limit - 512) { truncated = true; break; }
    paths.push(rel);
  }
  return { pattern: args.pattern, paths, truncated };
}

async function statRun(args, ctx) {
  const t = ctx.paths[0];
  let st;
  try { st = await fsp.lstat(t.real); } catch (error) { if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return { path: t.rel, exists: false }; return mapFsError(error); }
  return { path: t.rel, exists: true, type: st.isDirectory() ? 'dir' : st.isFile() ? 'file' : st.isSymbolicLink() ? 'symlink' : 'other', size: st.size, mtimeMs: Math.round(st.mtimeMs) };
}

// --- grep -----------------------------------------------------------------------------------------------------------------
/** Reject regex shapes that can backtrack catastrophically: nested quantifiers, backreferences, oversized patterns. */
export function regexGuard(pattern) {
  if (pattern.length > 200) return 'regex is longer than 200 characters';
  if (/\\[1-9]|\\k</.test(pattern)) return 'backreferences are not allowed';
  if (/\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,\d*\})/.test(pattern)) return 'nested quantifiers are not allowed';
  if (/\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,\d*\})/.test(pattern)) return 'quantified alternation is not allowed';
  if ((pattern.match(/[+*]|\{\d+,\d*\}/g) ?? []).length > 12) return 'too many quantifiers';
  return null;
}

async function grepRun(args, ctx) {
  const flags = args.flags ?? '';
  if (!/^[imsu]*$/.test(flags) || new Set(flags).size !== flags.length) throw new ToolError('invalid-args', 'flags may only contain i, m, s, u once each');
  let re;
  if (args.regex === true) {
    const bad = regexGuard(args.pattern);
    if (bad) throw new ToolError('invalid-args', bad);
    try { re = new RegExp(args.pattern, flags); } catch (error) { throw new ToolError('invalid-args', `invalid regex: ${String(error.message).slice(0, 120)}`); }
  } else re = new RegExp(args.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
  const globOk = args.glob ? globMatcher(args.glob) : () => true;
  const start = ctx.paths[0];
  const isDir = (await fsp.stat(start.real).catch(mapFsError)).isDirectory();
  const candidates = [];
  let truncated = false; let files = 0;
  if (isDir) {
    for await (const item of walk(start.real, ctx, { pre: (abs) => globOk(relOf(ctx, abs)) })) {
      if (item.limit) { truncated = true; break; }
      candidates.push(item.abs);
      if (candidates.length >= GREP_MAX_FILES) { truncated = true; break; }
    }
  } else if (ctx.allowFile(start.real)) candidates.push(start.real);
  let list = candidates;
  // A large literal search asks the native binary which files contain the text at all; the scan below still reads only those.
  if (args.regex !== true && !flags.includes('i') && candidates.length > 300) {
    try {
      const native = await loadNative();
      const rels = candidates.map((c) => relOf(ctx, c));
      const hits = await native.nativeGrepFiles(ctx.projectRoot, rels, [args.pattern], { maxBytes: GREP_MAX_FILE_BYTES, maxMatchesPerFile: 1, signal: ctx.signal });
      if (Array.isArray(hits)) list = candidates.filter((_, i) => hits[i] === null || hits[i].lines.length > 0);
    } catch { /* JS scan is the reference */ }
  }
  const max = args.maxMatches ?? 100; const matches = []; let bytes = 0; const deadline = Date.now() + GREP_TIME_MS; let skipped = 0;
  outer: for (const abs of list) {
    if (ctx.signal?.aborted) break;
    if (Date.now() > deadline) { truncated = true; break; }
    let st; try { st = await fsp.stat(abs); } catch { continue; }
    if (st.size > GREP_MAX_FILE_BYTES) { skipped += 1; continue; }
    let text; try { text = await fsp.readFile(abs, 'utf8'); } catch { continue; }
    if (text.includes('\0')) continue;
    files += 1;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].length > GREP_MAX_LINE ? lines[i].slice(0, GREP_MAX_LINE) : lines[i];
      re.lastIndex = 0;
      if (!re.test(line)) continue;
      const m = { path: relOf(ctx, abs), line: i + 1, text: line.slice(0, 300) };
      bytes += jsonBytes(m) + 1;
      if (matches.length >= max || bytes > ctx.limit - 512) { truncated = true; break outer; }
      matches.push(m);
    }
  }
  return { pattern: args.pattern, matches, filesScanned: files, skippedLarge: skipped, truncated };
}

// --- writeFile ------------------------------------------------------------------------------------------------------------
async function writeRun(args, ctx) {
  const target = ctx.paths[0];
  const data = Buffer.from(args.content, 'utf8');
  const next = sha256(data);
  let current = null; let mode = 0o644;
  try {
    const st = await fsp.stat(target.real);
    if (!st.isFile()) throw new ToolError('invalid-args', 'target is not a regular file', { effect: 'none' });
    if (st.size > 4 * 1024 * 1024) throw new ToolError('invalid-args', 'existing file is too large to verify', { effect: 'none' });
    current = sha256(await fsp.readFile(target.real)); mode = st.mode & 0o777;
  } catch (error) { if (error instanceof ToolError) throw error; if (error?.code !== 'ENOENT') mapFsError(error, { effect: 'none' }); }
  if (current === next) return { path: target.rel, status: 'already-applied', sha256: next, bytes: data.length };
  if (current !== null && args.expectSha256 === undefined) throw new ToolError('invalid-args', 'precondition failed: file exists; pass expectSha256 of its current content', { effect: 'none' });
  if (current !== null && args.expectSha256 !== current) throw new ToolError('invalid-args', 'precondition failed: file changed since it was read', { effect: 'none' });
  if (current === null && args.expectSha256 !== undefined) throw new ToolError('invalid-args', 'precondition failed: file does not exist', { effect: 'none' });
  const dir = path.dirname(target.real);
  const tmp = path.join(dir, `.${path.basename(target.real)}.ukit-cx-${crypto.randomBytes(5).toString('hex')}.tmp`);
  let handle = null; let renamed = false;
  try {
    if (!stillConfined(ctx.projectRoot, dir)) throw Object.assign(new Error('confinement-changed'), { code: 'ECONFINE' });
    handle = await fsp.open(tmp, 'wx', mode);
    await handle.writeFile(data); await handle.sync(); await handle.close(); handle = null;
    if (!stillConfined(ctx.projectRoot, dir) || !stillConfined(ctx.projectRoot, tmp)) throw Object.assign(new Error('confinement-changed'), { code: 'ECONFINE' }); // a swapped directory: fail closed, nothing is renamed
    await fsp.rename(tmp, target.real); renamed = true;
  } catch (error) {
    if (!renamed) throw new ToolError(error?.code === 'ENOENT' ? 'invalid-args' : error?.code === 'ECONFINE' ? 'permission-denied' : 'internal', `write failed before effect: ${error?.code ?? error?.message}`, { effect: 'none' });
    throw error;
  } finally {
    if (handle) await handle.close().catch(() => {});
    if (!renamed) await fsp.rm(tmp, { force: true }).catch(() => {});
  }
  return { path: target.rel, status: 'written', sha256: next, bytes: data.length };
}

// --- registry --------------------------------------------------------------------------------------------------------------
const P = { type: 'string', minLength: 1, maxLength: 4096 };
const def = (d) => Object.freeze({ ...d, schema: Object.freeze(d.schema) });

const READ_TOOLS = [
  def({
    name: 'read', class: OP_CLASSES['read-only'], maxResultBytes: 1024 * KIB, hosts: ['Read'],
    schema: { type: 'object', properties: { path: P, maxBytes: { type: 'integer', minimum: 1, maximum: 1024 * KIB }, offset: { type: 'integer', minimum: 0, maximum: 10_000_000 }, lines: { type: 'integer', minimum: 1, maximum: 100_000 } }, required: ['path'] },
    targets: (a) => [{ path: a.path, kind: 'file' }], run: readRun,
  }),
  def({
    name: 'list', class: OP_CLASSES['read-only'], maxResultBytes: 256 * KIB, hosts: ['Glob'],
    schema: { type: 'object', properties: { dir: P, glob: { type: 'string', minLength: 1, maxLength: 200 }, maxEntries: { type: 'integer', minimum: 1, maximum: 2000 } }, required: ['dir'] },
    targets: (a) => [{ path: a.dir, kind: 'dir' }], run: listRun,
  }),
  def({
    name: 'glob', class: OP_CLASSES['read-only'], maxResultBytes: 256 * KIB, hosts: ['Glob'],
    schema: { type: 'object', properties: { pattern: { type: 'string', minLength: 1, maxLength: 500 }, maxEntries: { type: 'integer', minimum: 1, maximum: 5000 } }, required: ['pattern'] },
    targets: () => [{ path: '.', kind: 'dir' }], run: globRun,
  }),
  def({
    name: 'grep', class: OP_CLASSES['read-only'], maxResultBytes: 256 * KIB, hosts: ['Grep'],
    schema: { type: 'object', properties: { pattern: { type: 'string', minLength: 1, maxLength: 500 }, regex: { type: 'boolean' }, flags: { type: 'string', maxLength: 4 }, glob: { type: 'string', minLength: 1, maxLength: 200 }, path: P, maxMatches: { type: 'integer', minimum: 1, maximum: 1000 } }, required: ['pattern'] },
    targets: (a) => [{ path: a.path ?? '.', kind: 'any' }], run: grepRun,
  }),
  def({
    name: 'stat', class: OP_CLASSES['read-only'], maxResultBytes: 4 * KIB, hosts: ['Read'],
    schema: { type: 'object', properties: { path: P }, required: ['path'] },
    targets: (a) => [{ path: a.path, kind: 'any' }], run: statRun,
  }),
];

// indexQuery is intentionally not registered: query-index.mjs is a CLI script with no exported function (running it would spawn a program).
const WRITE_TOOLS = [
  def({
    name: 'writeFile', class: OP_CLASSES['idempotent-write'], maxResultBytes: 4 * KIB, hosts: ['Edit', 'Write'], write: true,
    schema: { type: 'object', properties: { path: P, content: { type: 'string', maxLength: 1024 * KIB }, expectSha256: { type: 'string', pattern: '^[0-9a-f]{64}$' } }, required: ['path', 'content'] },
    targets: (a) => [{ path: a.path, kind: 'file' }], run: writeRun,
  }),
];

/** Tool definitions for a config. writeFile exists only when config.writes === true. */
export function createToolSet(config = {}) {
  const all = config?.writes === true ? [...READ_TOOLS, ...WRITE_TOOLS] : [...READ_TOOLS];
  return new Map(all.map((t) => [t.name, t]));
}
export const toolNames = (config = {}) => [...createToolSet(config).keys()];
