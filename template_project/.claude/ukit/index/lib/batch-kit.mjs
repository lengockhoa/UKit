// What the framework adapters of test-batches.mjs share. Reports are read piece by piece: a batch may write far more than fits
// in memory (requirement 603), so a reader hands over one line, one list entry or one tag at a time and keeps nothing else.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { readText, toPosix } from './kit.mjs';
export { readText, toPosix };

const BLOCK = 64 * 1024;
export const rel = (root, p) => toPosix(path.isAbsolute(p) ? path.relative(root, p) : p);
export const workersOf = (ctx) => (Number.isInteger(ctx.workers) && ctx.workers > 1 ? ctx.workers : 1);
export const isJvmFile = (f) => /\.(?:java|kt|groovy|scala)$/.test(f);
export const tail = (s, n = 1500) => String(s ?? '').slice(-n);

export function run(cmd, args, { cwd, env, timeoutMs = 10 * 60 * 1000, ...more } = {}) {
  const res = spawnSync(cmd, args, { cwd, env: { ...process.env, ...(env ?? {}) }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024, windowsHide: true, ...more });
  return { code: res.status, signal: res.signal, stdout: res.stdout ?? '', stderr: res.stderr ?? '', error: res.error };
}

/** The text of a file in blocks of `block` bytes. */
export function* blocksOf(file, block = BLOCK) {
  const fd = fs.openSync(file, 'r'); const buf = Buffer.alloc(block); const decoder = new StringDecoder('utf8');
  try { for (let n = fs.readSync(fd, buf, 0, block, null); n > 0; n = fs.readSync(fd, buf, 0, block, null)) yield decoder.write(buf.subarray(0, n)); yield decoder.end(); } finally { fs.closeSync(fd); }
}

export function* linesOf(file) {
  let rest = '';
  for (const text of blocksOf(file)) { const lines = (rest + text).split('\n'); rest = lines.pop(); yield* lines; }
  if (rest) yield rest;
}

/** Each entry of the list `key` of the object in a JSON file; `onRest` gets the object with that list empty. Throws on text that is no JSON. */
export function* itemsOf(file, key, onRest = () => {}) {
  let depth = 0; let quoted = false; let escaped = false; let inside = false; let word = ''; let held = ''; let rest = '';
  for (const text of blocksOf(file)) {
    let from = 0; const cut = (to) => { const s = held + text.slice(from, to); held = ''; return s; };
    for (let i = 0; i < text.length; i += 1) {
      const c = text.charCodeAt(i);
      if (quoted) { if (escaped) escaped = false; else if (c === 92) escaped = true; else if (c === 34) quoted = false; else if (depth === 1) word += text[i]; continue; }
      if (c === 34) { quoted = true; if (depth === 1) word = ''; continue; }
      if (inside && depth === 2 && (c === 44 || c === 93)) { const one = cut(i); if (one.trim()) yield JSON.parse(one); from = c === 44 ? i + 1 : i; }
      if (c === 91 && depth === 1 && word === key) { rest += cut(i + 1); from = i + 1; inside = true; }
      if (c === 123 || c === 91) depth += 1; else if (c === 125 || c === 93) { depth -= 1; if (depth === 1) inside = false; } else if (c === 44 && depth === 1) word = '';
    }
    if (inside) held = cut(text.length); else rest += cut(text.length);
  }
  onRest(JSON.parse(rest));
}

const ENTITY = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const plain = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (all, dec, hex, name) => { try { return dec || hex ? String.fromCodePoint(dec ? Number(dec) : parseInt(hex, 16)) : ENTITY[name] ?? all; } catch { return all; } });
const SKIPPED = [['<![CDATA[', ']]>'], ['<!--', '-->'], ['<?', '?>'], ['<!', '>']];
/** The tags of an XML file: { name, attrs, open, close }. Text between tags (the output of the tests) is dropped as it passes. Throws when the file ends inside one. */
export function* tagsOf(file) {
  let rest = ''; let until = null;
  for (const text of blocksOf(file)) {
    rest += text;
    for (;;) {
      if (until) { const at = rest.indexOf(until); if (at < 0) { rest = rest.slice(1 - until.length); break; } rest = rest.slice(at + until.length); until = null; }
      const at = rest.indexOf('<'); if (at < 0) { rest = ''; break; } rest = rest.slice(at);
      if (rest.startsWith('<!') && rest.length < 9) break;
      until = SKIPPED.find(([from]) => rest.startsWith(from))?.[1] ?? null; if (until) continue;
      const tag = /^<(\/?)([^\s/>]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/.exec(rest);
      if (!tag) break;
      rest = rest.slice(tag[0].length);
      yield { name: tag[2], open: !tag[1], close: Boolean(tag[1] || tag[4]), attrs: Object.fromEntries([...tag[3].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1], plain(m[2] ?? m[3])])) };
    }
  }
  if (until || rest) throw new Error('the XML file ends inside a tag');
}

/** The last `bytes` of a file, null without one. */
export function tailOf(file, bytes = BLOCK) {
  let fd; try { fd = fs.openSync(file, 'r'); } catch { return null; }
  try { const { size } = fs.fstatSync(fd); const buf = Buffer.alloc(Math.min(size, bytes)); const n = fs.readSync(fd, buf, 0, buf.length, size - buf.length); return buf.toString('utf8', 0, n); } finally { fs.closeSync(fd); }
}

// `-- <files> [flags]`: the leading paths choose what discovery lists. A batch already names its own files, and test runners add
// up every path they get, so repeating them would run the whole selection again in each batch. A path that selects INSIDE a file
// (`a.py::case`, `a.test.ts:12`) stays, and so does everything from the first bare option on: a word after it may be its value.
const leading = (extra) => { const bare = extra.findIndex((a) => /^-[^=]*$/.test(a)); return bare < 0 ? extra.length : bare; };
const plainPath = (a) => !a.startsWith('-') && !a.includes('::') && !/:\d+$/.test(a);
export const batchExtra = (extra = []) => [...extra.slice(0, leading(extra)).filter((a) => !plainPath(a)), ...extra.slice(leading(extra))];
/** The files below the leading paths of `extra`, all of them without one: for a framework that takes no path itself. */
export function belowPaths(root, files, extra = []) {
  const at = extra.slice(0, leading(extra)).filter(plainPath).map((p) => rel(root, path.resolve(root, p)));
  return at.length ? files.filter((f) => at.some((p) => p === '' || f === p || f.startsWith(`${p}/`))) : files;
}

// Explains the common "framework not installed locally" failure instead of a bare npx error.
export function missingHint(ctx, name) {
  return fs.existsSync(path.join(ctx.root, 'node_modules', name)) ? '' : ` — ${name} is not installed locally (no node_modules/${name}); install project dependencies first`;
}

// win32: Node >= 18.20.2/20.12.2 refuses to spawn a .cmd/.bat without a shell (EINVAL, CVE-2024-27980), so `npx.cmd`
// can never start there. Run npm's own npx-cli.js (shipped next to node.exe on Windows) with this node instead.
export function nodeBin(ctx, name, entry, { platform = process.platform, execPath = process.execPath, exists = fs.existsSync } = {}) {
  const local = path.join(ctx.root, 'node_modules', name, entry);
  if (exists(local)) return { cmd: execPath, pre: [local] };
  if (platform === 'win32') {
    const npxCli = path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
    if (exists(npxCli)) return { cmd: execPath, pre: [npxCli, '--no-install', name] };
  }
  return { cmd: platform === 'win32' ? 'npx.cmd' : 'npx', pre: ['--no-install', name] };
}
