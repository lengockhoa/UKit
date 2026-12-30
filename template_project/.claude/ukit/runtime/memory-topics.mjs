// Topic pages (3.5.5, decision D3'): per-module "mental model" pages under
// docs/memory/topics/<slug>.md. A page is a DETERMINISTIC skeleton built from the
// index (symbols), the edit graph (mirrors, tests, importers) and the memory
// notes that name paths inside the module - no LLM in the generator. One marked
// section is left for the running agent to fill in; a rebuild keeps it.
//
// Rules (D3'): never loaded unless asked for (recall by query, the edit hint
// pointer, `ukit memory topic show`); every page carries a fingerprint of the
// directory it describes and its evidence; a page whose directory changed is
// labelled stale, never served as current.
//
// This file imports node builtins only and is mirrored byte-identically as
// template_project/.claude/ukit/runtime/memory-topics.mjs (hook lanes load it).
// All I/O is async; every reader swallows errors and returns an empty value.

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

export const TOPIC_DIR = 'docs/memory/topics';
export const TOPIC_PAGE_MAX_BYTES = 9000;
export const TOPIC_LINE_MAX = 400;
export const TOPIC_MAX_PAGES = 40;
const MAX_FILES = 400;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_INDEX_BYTES = 40 * 1024 * 1024;
const SHOW_FILES = 14;
const SHOW_NOTES = 8;
const SKIP_DIRS = new Set(['node_modules', '.git', '.cache', '.ukit', 'dist', 'build', 'coverage']);
const SOURCE_RE = /\.(?:[cm]?[jt]sx?|vue|py|go|java|cs|php|rb|rs|sh|md|json|ya?ml)$/i;
const AGENT_START = '<!-- ukit-topic:agent-start -->';
const AGENT_END = '<!-- ukit-topic:agent-end -->';
const AGENT_PLACEHOLDER = '_Not filled in. The agent working in this module may replace this line with what it learned; keep it short and cite files._';
const HEADER_RE = /^<!--\s*ukit-topic\s+dir=(\S+)\s+fingerprint=([0-9a-f]{40}|none)\s+files=(\d+)\s*-->\s*$/m;

// One spelling per path: `src/./x`, `src//x` and `./src/x/` are the same module, so they
// must share one slug, one page and one fingerprint (and `.` alone is not a module).
const norm = (p) => String(p ?? '').trim().replace(/\\/g, '/').split('/').filter((seg) => seg !== '' && seg !== '.').join('/');
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function validTopicDir(dir) {
  const d = norm(dir);
  return d !== '' && !path.isAbsolute(d) && !d.split('/').includes('..') && /^[A-Za-z0-9._/@-]+$/.test(d);
}

const namesPathInside = (text, d) => {
  for (let at = text.indexOf(`${d}/`); at >= 0; at = text.indexOf(`${d}/`, at + 1)) {
    if (at === 0 || !/[A-Za-z0-9._/@-]/.test(text[at - 1])) return true;
  }
  return false;
};

export function topicSlug(dir) {
  const n = norm(dir);
  const base = n.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'root';
  // Plain `a/b` dirs keep the bare slug; any dir with other punctuation/case would collide
  // (`src/a-b` vs `src/a/b`), so it gets a short hash of the exact dir.
  if (/^[a-z0-9]+(?:\/[a-z0-9]+)*$/.test(n) || n === '') return base;
  return `${base}-${crypto.createHash('sha1').update(n).digest('hex').slice(0, 6)}`;
}

export const topicRel = (dir) => `${TOPIC_DIR}/${topicSlug(dir)}.md`;
// Pre-3.7.5 slug (no collision suffix): pages built before the fix are found and moved.
const legacyTopicRel = (dir) => `${TOPIC_DIR}/${norm(dir).replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'root'}.md`;
async function legacyPageFor(root, dir) {
  const rel = legacyTopicRel(dir);
  if (rel === topicRel(dir)) return null;
  const st = await fsp.lstat(path.resolve(root, rel)).catch(() => null);
  if (!st || !st.isFile()) return null;
  const text = (await readRegular(path.resolve(root, rel))) ?? '';
  return parseTopicHeader(text)?.dir === norm(dir) ? { rel, text } : null;
}

async function readJson(file, maxBytes = MAX_INDEX_BYTES) {
  try {
    const st = await fsp.stat(file);
    if (!st.isFile() || st.size > maxBytes) return null;
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

// ---- path safety ----------------------------------------------------------
// A page or module must never lead outside the repo: symlinks are refused for the
// topics directory chain, the page file and the module root; reads open with
// O_NOFOLLOW and require a regular file; writes go to a temp file + rename.

const NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0;
const TOPIC_CHAIN = ['docs', 'docs/memory', TOPIC_DIR];

async function topicsDirOk(root) {
  try {
    for (const p of TOPIC_CHAIN) {
      const st = await fsp.lstat(path.resolve(root, p));
      if (st.isSymbolicLink() || !st.isDirectory()) return false;
    }
    return (await fsp.realpath(path.resolve(root, TOPIC_DIR))) === path.join(await fsp.realpath(path.resolve(root)), TOPIC_DIR);
  } catch {
    return false;
  }
}

// Reads at most `maxBytes` (default whole file up to the page cap x4) of a regular,
// non-symlink file; null otherwise. `head` reads only the first N bytes.
async function readRegular(abs, { head = 0 } = {}) {
  let fh;
  try {
    fh = await fsp.open(abs, fs.constants.O_RDONLY | NOFOLLOW);
    const st = await fh.stat();
    if (!st.isFile()) return null;
    if (head > 0) {
      const buf = Buffer.alloc(head);
      const { bytesRead } = await fh.read(buf, 0, head, 0);
      return buf.toString('utf8', 0, bytesRead);
    }
    if (st.size > TOPIC_PAGE_MAX_BYTES * 4) return null;
    return await fh.readFile('utf8');
  } catch {
    return null;
  } finally {
    await fh?.close().catch(() => {});
  }
}

async function readTopicFile(root, rel, opts) {
  const abs = path.resolve(root, rel);
  if (!abs.startsWith(path.resolve(root, TOPIC_DIR) + path.sep)) return null;
  if (!(await topicsDirOk(root))) return null;
  return readRegular(abs, opts);
}

// A module root must be a real directory inside the repo (no symlink in its path).
async function moduleRootOk(root, dir) {
  try {
    const abs = path.resolve(root, norm(dir));
    const st = await fsp.lstat(abs);
    if (st.isSymbolicLink() || !st.isDirectory()) return false;
    return (await fsp.realpath(abs)) === path.join(await fsp.realpath(path.resolve(root)), ...norm(dir).split('/'));
  } catch {
    return false;
  }
}

// ---- fingerprint ----------------------------------------------------------

const hashCache = new Map(); // abs -> {size, mtimeMs, sha}

async function fileSha(abs) {
  const st = await fsp.stat(abs);
  if (!st.isFile()) return null;
  const cached = hashCache.get(abs);
  if (cached && cached.size === st.size && cached.mtimeMs === st.mtimeMs) return cached.sha;
  const sha = st.size > MAX_FILE_BYTES
    ? `size:${st.size}`
    : crypto.createHash('sha1').update(await fsp.readFile(abs)).digest('hex');
  hashCache.set(abs, { size: st.size, mtimeMs: st.mtimeMs, sha });
  return sha;
}

// Files of a module: every file under `dir` (recursive, dot-dirs and vendored dirs
// skipped), sorted, at most MAX_FILES. truncated=true when more existed.
export async function listModuleFiles(root, dir) {
  const base = path.resolve(root, norm(dir));
  const out = [];
  let truncated = false;
  if (!(await moduleRootOk(root, dir))) return { files: out, truncated };
  if (norm(dir) === TOPIC_DIR || norm(dir).startsWith(`${TOPIC_DIR}/`)) return { files: out, truncated };
  const walk = async (rel) => {
    let items;
    try { items = await fsp.readdir(path.join(base, rel), { withFileTypes: true }); } catch { return; }
    items.sort((a, b) => cmp(a.name, b.name));
    for (const item of items) {
      if (item.name.startsWith('.') || SKIP_DIRS.has(item.name)) continue;
      const next = rel ? `${rel}/${item.name}` : item.name;
      // The topic pages are not module content: a page built for `docs` (or a parent of the topics dir) would
      // otherwise change its own module's fingerprint by being written, and so read stale forever.
      if (item.isDirectory() && `${norm(dir)}/${next}` === TOPIC_DIR) continue;
      if (item.isDirectory()) { await walk(next); continue; }
      if (!item.isFile() || !SOURCE_RE.test(item.name)) continue;
      if (out.length >= MAX_FILES) { truncated = true; return; }
      out.push(`${norm(dir)}/${next}`);
    }
  };
  await walk('');
  return { files: out.sort(cmp), truncated };
}

// fingerprintDir -> { fingerprint, files, count, truncated, exists }. Content
// based (sha1 per file), so a fresh clone or a touched mtime never reads as a change.
export async function fingerprintDir(root, dir) {
  try {
    const st = await fsp.lstat(path.resolve(root, norm(dir)));
    if (st.isSymbolicLink()) return { fingerprint: 'none', files: [], count: 0, truncated: false, exists: false, refused: true };
    if (!st.isDirectory()) return { fingerprint: 'none', files: [], count: 0, truncated: false, exists: false };
  } catch {
    return { fingerprint: 'none', files: [], count: 0, truncated: false, exists: false };
  }
  if (!(await moduleRootOk(root, dir))) return { fingerprint: 'none', files: [], count: 0, truncated: false, exists: false, refused: true };
  const { files, truncated } = await listModuleFiles(root, dir);
  const shas = [];
  for (let i = 0; i < files.length; i += 16) {
    const slice = files.slice(i, i + 16);
    shas.push(...await Promise.all(slice.map((f) => fileSha(path.resolve(root, f)).catch(() => null))));
  }
  const h = crypto.createHash('sha1');
  files.forEach((f, i) => h.update(`${f}\0${shas[i] ?? 'unreadable'}\n`));
  return { fingerprint: h.digest('hex'), files, count: files.length, truncated, exists: true };
}

// ---- page parse / read ----------------------------------------------------

export function parseTopicHeader(text) {
  const m = HEADER_RE.exec(String(text ?? ''));
  return m ? { dir: m[1], fingerprint: m[2], files: Number(m[3]) } : null;
}

export function agentSection(text) {
  const t = String(text ?? '');
  const a = t.indexOf(AGENT_START);
  const b = t.indexOf(AGENT_END);
  if (a < 0 || b < a) return '';
  const body = t.slice(a + AGENT_START.length, b).trim();
  return body === AGENT_PLACEHOLDER ? '' : body;
}

// readTopicPage(root, rel) -> { rel, dir, fingerprint, current, stale, missing, text, agentText } | null
export async function readTopicPage(root, rel) {
  try {
    const text = await readTopicFile(root, rel);
    if (text === null) return null;
    const header = parseTopicHeader(text);
    if (!header || !validTopicDir(header.dir)) return null;
    const now = await fingerprintDir(root, header.dir);
    return {
      rel: norm(rel), dir: header.dir, fingerprint: header.fingerprint, currentFingerprint: now.fingerprint,
      missing: !now.exists, stale: !now.exists || now.fingerprint !== header.fingerprint,
      text, agentText: agentSection(text),
    };
  } catch {
    return null;
  }
}

export async function listTopicRels(root) {
  try {
    if (!(await topicsDirOk(root))) return [];
    const items = await fsp.readdir(path.resolve(root, TOPIC_DIR), { withFileTypes: true });
    return items.filter((d) => d.isFile() && /\.md$/i.test(d.name) && !d.name.startsWith('.'))
      .map((d) => `${TOPIC_DIR}/${d.name}`).sort(cmp).slice(0, TOPIC_MAX_PAGES);
  } catch {
    return [];
  }
}

export async function listTopics(root) {
  const out = [];
  for (const rel of await listTopicRels(root)) {
    const page = await readTopicPage(root, rel);
    if (page) out.push({ rel, dir: page.dir, stale: page.stale, missing: page.missing, bytes: Buffer.byteLength(page.text), filled: page.agentText !== '' });
  }
  return out;
}

// ---- build ----------------------------------------------------------------

async function headComment(root, file) {
  try {
    const fh = await fsp.open(path.resolve(root, file), 'r');
    try {
      const buf = Buffer.alloc(2048);
      const { bytesRead } = await fh.read(buf, 0, 2048, 0);
      const lines = buf.toString('utf8', 0, bytesRead).split(/\r?\n/).slice(0, 14);
      const picked = [];
      for (const line of lines) {
        if (/^#!/.test(line)) continue;
        const m = /^\s*(?:\/\/|#|\*|\/\*+)\s?(.*)$/.exec(line);
        if (!m) { if (picked.length || /\S/.test(line)) break; continue; }
        const body = m[1].replace(/\*\/\s*$/, '').trim();
        if (body) picked.push(body);
        if (picked.join(' ').length > 170) break;
      }
      const joined = flat(picked.join(' '));
      return joined.length > 190 ? `${joined.slice(0, 187).replace(/[\uD800-\uDBFF]$/, '')}...` : joined;
    } finally { await fh.close(); }
  } catch {
    return '';
  }
}

function exportsByFile(symbols, files) {
  const want = new Set(files);
  const map = new Map();
  for (const item of Array.isArray(symbols?.items) ? symbols.items : []) {
    if (!want.has(item?.filePath) || !/^\s*export\b/.test(String(item.signature ?? ''))) continue;
    if (!map.has(item.filePath)) map.set(item.filePath, []);
    map.get(item.filePath).push(item.name);
  }
  return map;
}

// buildTopicPage({ root, dir, notes, existingText, now }) -> { rel, text, fingerprint, count, truncated, bytes }
// `notes` = [{ ref, text, type? }] supplied by the caller (markdown bullets and
// active records); only notes that name a path inside `dir` are used.
export async function buildTopicPage({ root, dir, notes = [], existingText = '', now = Date.now() } = {}) {
  const d = norm(dir);
  if (!validTopicDir(d)) throw new Error(`Invalid topic directory: ${dir}`);
  const fp = await fingerprintDir(root, d);
  if (fp.refused) throw new Error(`Topic directory is a symlink or leaves the repo: ${d}`);
  if (!fp.exists) throw new Error(`Topic directory not found: ${d}`);
  if (fp.truncated) throw new Error(`Topic directory too large (>${MAX_FILES} files): pick a subdirectory of ${d}`);
  const graph = await readJson(path.resolve(root, '.cache/index/edit-graph.json'));
  const symbols = await readJson(path.resolve(root, '.cache/index/symbols.json'));
  const entries = graph?.files && typeof graph.files === 'object' ? graph.files : {};
  const exportsOf = exportsByFile(symbols, fp.files);
  const inside = (p) => p === d || p.startsWith(`${d}/`);
  const info = fp.files.map((f) => {
    const e = entries[f] ?? {};
    const importers = Array.isArray(e.i) ? e.i.map(norm) : [];
    return {
      file: f,
      exports: [...new Set(exportsOf.get(f) ?? [])].sort(cmp),
      importers,
      outside: importers.filter((p) => !inside(p)),
      mirrors: (Array.isArray(e.m) ? e.m : []).map((x) => norm(x?.p ?? x)).filter(Boolean),
      tests: (Array.isArray(e.t) ? e.t : []).map(norm).filter(Boolean),
    };
  });
  const code = info.filter((x) => /\.(?:[cm]?[jt]sx?|vue|py|go|java|cs|php|rb|rs|sh)$/i.test(x.file) && !x.tests.includes(x.file));
  const ranked = [...code].sort((a, b) => b.importers.length - a.importers.length || b.exports.length - a.exports.length || cmp(a.file, b.file));
  const shown = ranked.slice(0, SHOW_FILES);
  const bullet = (s) => `- ${flat(s).slice(0, TOPIC_LINE_MAX - 2).replace(/[\uD800-\uDBFF]$/, '')}`;

  const lines = [];
  lines.push(`# Topic: ${d}`);
  lines.push(`<!-- ukit-topic dir=${d} fingerprint=${fp.fingerprint} files=${fp.count} -->`);
  lines.push('');
  lines.push(`Generated skeleton for \`${d}\` (${fp.count} files, built ${new Date(now).toISOString().slice(0, 10)}). Facts below come from the index, the edit graph and cited notes; rebuild with \`ukit memory topic build ${d}\`. If the module changed since the build the page is stale: verify before relying on it.`);
  lines.push('');
  lines.push('## What it is for');
  for (const x of shown.slice(0, 6)) {
    const c = await headComment(root, x.file);
    if (c) lines.push(bullet(`\`${x.file}\`: ${c}`));
  }
  if (lines[lines.length - 1] === '## What it is for') lines.push('- No header comments found in the key files.');
  lines.push('');
  lines.push('## Key files');
  for (const x of shown) {
    const ex = x.exports.slice(0, 6).join(', ');
    lines.push(bullet(`\`${x.file}\`${ex ? ` exports ${ex}` : ''}; imported by ${x.importers.length >= 5 ? '5+' : x.importers.length} file(s)`));
  }
  if (code.length > shown.length) lines.push(`- ... ${code.length - shown.length} more file(s) under \`${d}\`.`);
  lines.push('');
  lines.push('## Entry points (imported from outside the module)');
  const entry = ranked.filter((x) => x.outside.length > 0).slice(0, 8);
  if (entry.length === 0) lines.push('- None recorded in the edit graph.');
  for (const x of entry) lines.push(bullet(`\`${x.file}\` used by ${x.outside.slice(0, 3).map((p) => `\`${p}\``).join(', ')}${x.outside.length > 3 ? ` (+${x.outside.length - 3})` : ''}`));
  lines.push('');
  lines.push('## Mirrors and tests');
  const mirrors = [...new Set(info.flatMap((x) => x.mirrors.map((m) => `${x.file} -> ${m}`)))].sort(cmp).slice(0, 8);
  const tests = [...new Set(info.flatMap((x) => x.tests))].sort(cmp);
  if (mirrors.length === 0 && tests.length === 0) lines.push('- No mirror or test edges recorded in the edit graph.');
  for (const m of mirrors) lines.push(bullet(`mirror: \`${m.split(' -> ')[0]}\` -> \`${m.split(' -> ')[1]}\``));
  if (tests.length) lines.push(bullet(`tests (${tests.length}): ${tests.slice(0, 8).map((t) => `\`${t}\``).join(', ')}${tests.length > 8 ? ', ...' : ''}`));
  lines.push('');
  lines.push('## Notes naming this module');
  const named = [];
  const seen = new Set();
  for (const n of Array.isArray(notes) ? notes : []) {
    const text = flat(n?.text);
    // The module path must stand alone: `tests/src/billing/x.js` or `xsrc/billing/x.js`
    // do not name a file inside `src/billing`.
    if (!text || !namesPathInside(text, d) || seen.has(n.ref)) continue;
    seen.add(n.ref);
    named.push({ ref: flat(n.ref), text, type: n.type });
  }
  if (named.length === 0) {
    // No note source supplied (index-refresh rebuild): carry the page's own cited notes.
    for (const l of sectionLines(existingText, 'Notes naming this module')) {
      const m = /^\[([^\]]+)\] (.*)$/.exec(l);
      if (m && !seen.has(m[1])) { seen.add(m[1]); named.push({ ref: m[1], text: m[2] }); }
    }
  }
  named.sort((a, b) => cmp(a.ref, b.ref));
  if (named.length === 0) lines.push('- No memory note names a path in this module.');
  for (const n of named.slice(0, SHOW_NOTES)) lines.push(bullet(`[${n.ref}] ${n.text.length > 230 ? `${n.text.slice(0, 227).replace(/[\uD800-\uDBFF]$/, '')}...` : n.text}`));
  lines.push('');
  lines.push('## Evidence');
  lines.push(bullet(`built from: .cache/index/edit-graph.json, .cache/index/symbols.json, ${fp.count} file(s) under \`${d}\``));
  if (named.length) {
    // Whole refs only: a ref cut by the line cap could never be matched (or scrubbed) again.
    let refs = '';
    for (const n of named.slice(0, SHOW_NOTES)) {
      const next = refs ? `${refs}, ${n.ref}` : n.ref;
      if (`- notes: ${next}`.length > TOPIC_LINE_MAX) break;
      refs = next;
    }
    if (refs) lines.push(`- notes: ${refs}`);
  }
  lines.push('');
  lines.push('## Agent notes (fill in; kept across rebuilds)');
  lines.push(AGENT_START);
  lines.push(agentSection(existingText) || AGENT_PLACEHOLDER);
  lines.push(AGENT_END);
  lines.push('');
  // The generator guarantees its own cap: drop the last bullet of the least valuable
  // section (notes, then purpose lines, then key files, then entry points) until it fits.
  const size = () => Buffer.byteLength(lines.join('\n'));
  for (const title of ['Notes naming this module', 'What it is for', 'Key files', 'Entry points (imported from outside the module)']) {
    while (size() > TOPIC_PAGE_MAX_BYTES) {
      const at = lines.indexOf(`## ${title}`);
      let end = at + 1;
      while (end < lines.length && !lines[end].startsWith('## ') && lines[end] !== '') end += 1;
      if (at < 0 || end - at <= 2) break;
      lines.splice(end - 1, 1);
    }
  }
  const text = lines.join('\n');
  if (Buffer.byteLength(text) > TOPIC_PAGE_MAX_BYTES) {
    throw new Error(`Topic page for ${d} would exceed ${TOPIC_PAGE_MAX_BYTES} bytes; pick a smaller module`);
  }
  return { rel: topicRel(d), text, fingerprint: fp.fingerprint, count: fp.count, truncated: false, bytes: Buffer.byteLength(text) };
}

export async function writeTopicPage(root, dir, notes = []) {
  const rel = topicRel(dir);
  const abs = path.resolve(root, rel);
  // Refuse symlinks anywhere in docs/memory/topics (and the page itself) before any write.
  for (const p of TOPIC_CHAIN) {
    const st = await fsp.lstat(path.resolve(root, p)).catch(() => null);
    if (st && (st.isSymbolicLink() || !st.isDirectory())) throw new Error(`Refusing to write: ${p} is a symlink or not a directory`);
  }
  const pst = await fsp.lstat(abs).catch(() => null);
  if (pst && (pst.isSymbolicLink() || !pst.isFile())) throw new Error(`Refusing to write: ${rel} is a symlink or not a regular file`);
  const legacy = pst ? null : await legacyPageFor(root, dir);
  const existing = pst ? (await readRegular(abs)) ?? '' : legacy?.text ?? '';
  const built = await buildTopicPage({ root, dir, notes, existingText: existing });
  await fsp.mkdir(path.dirname(abs), { recursive: true });
  if (!(await topicsDirOk(root))) throw new Error(`Refusing to write: ${TOPIC_DIR} does not resolve inside the project`);
  const tmp = path.join(path.dirname(abs), `.${topicSlug(dir)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  try {
    await fsp.writeFile(tmp, built.text, { encoding: 'utf8', flag: 'wx' });
    await fsp.rename(tmp, abs);
  } catch (error) {
    await fsp.unlink(tmp).catch(() => {});
    throw error;
  }
  if (legacy) await fsp.unlink(path.resolve(root, legacy.rel)).catch(() => {});
  return built;
}

// scrubTopicNotes(root, ids) -> { scrubbed: [rel], failed: [rel] } (V5-17): a forgotten/purged record must not
// survive as a cited note in a committed topic page. Removes `[record:<id>]` bullets from "Notes naming this
// module" and from the Evidence notes list of every page; the rebuild carry-over then has nothing to copy forward.
export async function scrubTopicNotes(root, ids = []) {
  const refs = new Set((Array.isArray(ids) ? ids : [ids]).map((id) => `record:${flat(id)}`).filter((r) => r !== 'record:'));
  const scrubbed = [];
  const failed = [];
  if (refs.size === 0) return { scrubbed, failed };
  for (const rel of await listTopicRels(root)) {
    try {
      const abs = path.resolve(root, rel);
      const text = await readRegular(abs);
      if (text == null || ![...refs].some((r) => text.includes(`[${r}]`))) continue;
      // A CRLF checkout must not leave '\r' glued to the last id on the Evidence line.
      const eol = text.includes('\r\n') ? '\r\n' : '\n';
      const lines = text.split(/\r?\n/);
      const out = [];
      let section = '';
      for (const l of lines) {
        if (/^## /.test(l)) section = l.slice(3).trim();
        const m = /^- \[([^\]]+)\] /.exec(l);
        if (section === 'Notes naming this module' && m && refs.has(m[1])) continue;
        if (section === 'Evidence' && l.startsWith('- notes: ')) {
          const kept = l.slice('- notes: '.length).split(', ').filter((r) => !refs.has(r));
          if (kept.length) out.push(`- notes: ${kept.join(', ')}`);
          continue;
        }
        out.push(l);
      }
      const at = out.findIndex((l) => l.trim() === '## Notes naming this module');
      if (at >= 0 && !/^- /.test(out[at + 1] ?? '')) out.splice(at + 1, 0, '- No memory note names a path in this module.');
      if (!(await topicsDirOk(root))) throw new Error(`Refusing to write: ${TOPIC_DIR} does not resolve inside the project`);
      const tmp = path.join(path.dirname(abs), `.scrub.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
      try {
        await fsp.writeFile(tmp, out.join(eol), { encoding: 'utf8', flag: 'wx' });
        await fsp.rename(tmp, abs);
      } catch (error) {
        await fsp.unlink(tmp).catch(() => {});
        throw error;
      }
      scrubbed.push(rel);
    } catch {
      failed.push(rel);
    }
  }
  return { scrubbed, failed };
}

// refreshTopics(root) -> { rebuilt: [rel], failed: [rel] }: rebuild only pages that
// already exist and are stale (never creates a page); the agent block and the cited
// notes are carried over. Called from the index refresh, never from a hook.
export async function refreshTopics(root) {
  const rebuilt = [];
  const failed = [];
  for (const rel of await listTopicRels(root)) {
    try {
      const page = await readTopicPage(root, rel);
      if (!page || page.missing || !page.stale) continue;
      await writeTopicPage(root, page.dir, []);
      rebuilt.push(rel);
    } catch {
      failed.push(rel);
    }
  }
  return { rebuilt, failed };
}

// ---- recall documents -----------------------------------------------------

const sectionLines = (text, title) => {
  const lines = String(text).split(/\r?\n/);
  const at = lines.findIndex((l) => l.trim() === `## ${title}`);
  if (at < 0) return [];
  const out = [];
  for (const l of lines.slice(at + 1)) { if (/^##\s/.test(l)) break; if (/^- /.test(l)) out.push(l.slice(2)); }
  return out;
};

// One recall document per page: title, purpose, key files, entry points, tests.
// type 'markdown' + kind 'topic' so it flows through every existing lane; a stale
// page carries validity 'changed' (or 'missing'), which the renderers label and
// the engine demotes. Never throws.
export async function loadTopicDocs(root, { maxPages = TOPIC_MAX_PAGES } = {}) {
  const docs = [];
  try {
    for (const rel of (await listTopicRels(root)).slice(0, maxPages)) {
      const page = await readTopicPage(root, rel);
      if (!page) continue;
      const strip = (s) => s.replace(/`/g, '');
      // Rendered recall lines cut at ~160 chars, so the cheap-to-read part comes
      // first: the module, then its key files by name relative to the module.
      const rel2 = (f) => (f.startsWith(`${page.dir}/`) ? f.slice(page.dir.length + 1) : f);
      const keyNames = sectionLines(page.text, 'Key files').slice(0, 10)
        .map((l) => rel2(strip(l).split(' exports ')[0].split(';')[0].trim())).filter((f) => f && !f.startsWith('...'));
      const parts = [
        `Module ${page.dir} key files: ${keyNames.join(', ')}.`,
        // Identifier-level text only: prose header comments added generic words
        // ("mode", "toggle") that let a long page clear the floor on off-topic queries.
        ...sectionLines(page.text, 'Key files').slice(0, 10)
          .map((l) => / exports ([^;]+)/.exec(strip(l))?.[1]).filter(Boolean)
          // The doc tokenizer does not split camelCase (queries are split), so spell the words out.
          .map((e) => `exports ${e.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase()}.`),
        ...(page.agentText ? [`Agent notes: ${flat(page.agentText)}`] : []),
      ];
      docs.push({
        id: `topic:${topicSlug(page.dir)}`, type: 'markdown', source: 'markdown', kind: 'topic',
        text: flat(parts.join(' ')).slice(0, 1400).replace(/[\uD800-\uDBFF]$/, ''), provenance: `${rel}:1`, line: 1, heading: `Topic: ${page.dir}`,
        created_at: 0, ...(page.stale ? { validity: page.missing ? 'missing' : 'changed' } : {}),
      });
    }
  } catch {
    return docs;
  }
  return docs;
}

// Config gate: UKIT_MEMORY_TOPICS=1|0 wins over memory.topics.recall (default on:
// gold topic set 0/12 -> 9/12 with headline unchanged; inert while no page exists).
export function topicsRecallEnabled(config) {
  const env = process.env.UKIT_MEMORY_TOPICS;
  if (env === '1') return true;
  if (env === '0') return false;
  return config?.memory?.topics?.recall !== false;
}

// findTopicFor(root, relFile, { checkStale }) -> { rel, dir, stale } | null: the page
// of the deepest ancestor directory of `relFile` that has one. Probes one path per
// ancestor (the slug is derived from the directory) and reads one 600-byte header;
// with checkStale false (hooks) it never hashes the module and `stale` is null.
export async function findTopicFor(root, relFile, { checkStale = true } = {}) {
  try {
    const parts = norm(relFile).split('/');
    if (!(await topicsDirOk(root))) return null;
    for (let n = parts.length - 1; n >= 1; n -= 1) {
      const dir = parts.slice(0, n).join('/');
      if (!validTopicDir(dir)) continue;
      let rel = topicRel(dir);
      let head = (await readRegular(path.resolve(root, rel), { head: 600 })) ?? '';
      if (!head && legacyTopicRel(dir) !== rel) {
        rel = legacyTopicRel(dir);
        head = (await readRegular(path.resolve(root, rel), { head: 600 })) ?? '';
      }
      const header = parseTopicHeader(head.split('\n').slice(0, 3).join('\n'));
      if (!header || header.dir !== dir) continue;
      if (!checkStale) return { rel, dir, stale: null };
      const now = await fingerprintDir(root, dir);
      return { rel, dir, stale: !now.exists || now.fingerprint !== header.fingerprint };
    }
    return null;
  } catch {
    return null;
  }
}

// ---- check ----------------------------------------------------------------

// checkTopics(root, { scan }) -> { violations, warnings, pages }. Oversize,
// over-long lines, secrets (injected `scan(text) -> {labels}`, like memoryCheck) and
// an unreadable header are violations; a stale or missing-dir fingerprint is a warning.
export async function checkTopics(root, { scan = null } = {}) {
  const violations = [];
  const warnings = [];
  const rels = await listTopicRels(root);
  for (const rel of rels) {
    const text = await readTopicFile(root, rel);
    if (text === null) continue;
    const bytes = Buffer.byteLength(text);
    if (!parseTopicHeader(text)) { violations.push({ file: rel, line: 1, code: 'topic-bad-header', message: 'missing or malformed ukit-topic header' }); continue; }
    if (bytes > TOPIC_PAGE_MAX_BYTES) violations.push({ file: rel, line: 1, code: 'topic-over-bytes', message: `${bytes} bytes exceeds ${TOPIC_PAGE_MAX_BYTES}` });
    text.split(/\r?\n/).forEach((l, i) => {
      if (l.length > TOPIC_LINE_MAX && !HEADER_RE.test(l)) violations.push({ file: rel, line: i + 1, code: 'topic-line-too-long', message: `${l.length} chars exceeds ${TOPIC_LINE_MAX}` });
    });
    if (typeof scan === 'function') {
      try {
        const res = scan(text);
        if ((res?.labels?.length ?? 0) > 0) violations.push({ file: rel, line: 1, code: 'secret-detected', message: 'a secret-like value is present' });
      } catch { /* scanner failure is not a violation */ }
    }
    const page = await readTopicPage(root, rel);
    if (page?.missing) warnings.push({ file: rel, line: 1, code: 'topic-dir-missing', message: `${page.dir} no longer exists` });
    else if (page?.stale) warnings.push({ file: rel, line: 1, code: 'topic-stale', message: `${page.dir} changed since the page was built; rebuild with ukit memory topic build ${page.dir}` });
  }
  return { violations, warnings, pages: rels.length };
}
