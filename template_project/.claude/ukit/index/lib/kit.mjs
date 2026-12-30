// The small helpers the scripts of this folder share. One copy each: tests/trace/b48/l2-one-copy.test.js fails when a script
// brings its own again. Only node built-ins here, so every script and hook step can load it.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Files and paths
export const toPosix = (p) => String(p).split(path.sep).join('/').replace(/\\/g, '/');
export const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
export const readJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
export const realOf = (p) => { try { return fs.realpathSync(p); } catch { return p; } };
export const realPath = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };

/**
 * Resolve symlinks in the LONGEST EXISTING ancestor of a not-yet-created path, then append the remaining segments.
 * macOS `os.tmpdir()` (/var → /private/var) makes a naive resolve() a different string from the realpath'd roots, which
 * would silently defeat the containment checks of the worktree scripts.
 */
export function resolveReal(p) {
  const abs = path.resolve(p);
  const { root } = path.parse(abs);
  const parts = abs.slice(root.length).split(path.sep).filter(Boolean);
  let cur = root;
  let i = 0;
  for (; i < parts.length; i += 1) {
    const next = path.join(cur, parts[i]);
    if (fs.existsSync(next)) cur = next; else break;
  }
  return path.join(realPath(cur), ...parts.slice(i));
}
export const isInsideOrEqual = (child, parent) => {
  const c = resolveReal(child);
  const p = realPath(parent);
  return c === p || c.startsWith(p + path.sep);
};
export function isTestLikeFile(filePath) {
  return /\.(test|spec)\.[a-z0-9]+$/i.test(filePath)
    || /(^|\/)(?:__tests__|tests?|specs?)\//i.test(filePath);
}

// Values
export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
/** Replaces a file in one step: readers see the old text or the new one. */
export function writeAtomic(target, text) {
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try { fs.writeFileSync(tmp, text); fs.renameSync(tmp, target); } catch (e) { try { fs.rmSync(tmp, { force: true }); } catch { /* swept later */ } throw e; }
}
export const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const unique = (values = []) => [...new Set(values.filter(Boolean))];
export const packageNameOf = (spec) => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');
export function getDeclaredPackageManager(pkg = null) {
  const declared = String(pkg?.packageManager ?? '').toLowerCase();
  return ['pnpm', 'yarn', 'bun', 'npm'].find((name) => declared.startsWith(name)) ?? null;
}
export const stableMachineDigest = (payload) => crypto.createHash('sha256').update(JSON.stringify(payload)).digest('base64url');
export const buildCompactMachineKey = (prefix, payload) => `${prefix}:${stableMachineDigest(payload)}`;
/** The cache key of a verify-context answer. The autonomy level steers the execution policy, so a cached plan never bleeds across levels. */
export const buildVerifyContextRequestKey = ({ indexGeneratedAtMs = null, projectFingerprint = '', intent = '', targetFile = null, taskType = null, autonomyLevel = 'balanced' } = {}) => buildCompactMachineKey('verify-v1', {
  indexGeneratedAtMs,
  projectFingerprint,
  intent: String(intent || '').trim(),
  targetFile: String(targetFile || '').trim(),
  taskType: String(taskType || '').trim(),
  autonomyLevel: String(autonomyLevel || 'balanced').trim(),
});
/** The cache key of a resolve-context answer; the router and verify-context look answers up under the same key. */
export const buildResolveContextRequestKey = ({ indexGeneratedAtMs = null, intent = '', targetFile = null, taskType = null } = {}) => buildCompactMachineKey('resolve-v1', {
  indexGeneratedAtMs,
  intent: String(intent || '').trim(),
  targetFile: String(targetFile || '').trim(),
  taskType: String(taskType || '').trim(),
});

// Configuration: the project's file over the user's
export function mergeConfigObjects(base, override) {
  if (!isPlainObject(base)) return isPlainObject(override) ? { ...override } : {};
  if (!isPlainObject(override)) return { ...base };
  const out = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    out[key] = isPlainObject(value) && isPlainObject(base[key]) ? mergeConfigObjects(base[key], value) : value;
  }
  return out;
}
/** `.ukit/storage/config.json` of the project over the one in the user's home. */
export const readMergedConfig = (rootDir, homeDir) => mergeConfigObjects(
  readJson(path.join(homeDir ?? os.homedir(), '.ukit', 'storage', 'config.json')) ?? {},
  (rootDir ? readJson(path.join(rootDir, '.ukit', 'storage', 'config.json')) : null) ?? {},
);

// Command line
/** Is the module with this `import.meta.url` the script node was started with? Installed files may be reached through a symlink. */
export function isDirectRun(url) {
  try { return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(url)); } catch { return false; }
}
/** `--flag value` or `--flag=value`. A `--flag` token is never the value of the flag before it (W3-VC3). */
export function readFlagValue(argv, flag) {
  const exact = argv.indexOf(flag);
  if (exact >= 0 && argv[exact + 1] && !argv[exact + 1].startsWith('--')) return argv[exact + 1];
  const withEquals = argv.find((item) => item.startsWith(`${flag}=`));
  return withEquals ? withEquals.slice(flag.length + 1) : null;
}
/** `a.js,b.js` as a list. A comma may belong to a name: pieces join again when only the joined path is a file, on disk or (deleted) in the index. */
export function splitPathList(value, rootDir = process.cwd()) {
  const parts = String(value ?? '').split(',');
  let indexed = null;
  const known = (file) => {
    if (!file) return false;
    try { if (fs.statSync(path.resolve(rootDir, file)).isFile()) return true; } catch { /* deleted, or only a piece of a name */ }
    if (parts.length < 2) return false;
    indexed ??= new Set((readJson(path.join(rootDir, '.cache/index/files.json'))?.items ?? []).map((item) => item?.filePath));
    return indexed.has(toPosix(file).replace(/^\.\//, '').normalize('NFC'));
  };
  const files = [];
  for (let i = 0; i < parts.length; i += 1) {
    let end = i + 1;
    if (!known(parts[i].trim())) {
      for (let j = i + 2; j <= Math.min(parts.length, i + 8); j += 1) if (known(parts.slice(i, j).join(',').trim())) { end = j; break; }
    }
    files.push(parts.slice(i, end).join(',').trim());
    i = end - 1;
  }
  return files.filter(Boolean);
}
export function getRootDir(argv, read = readFlagValue) {
  const value = read(argv, '--root');
  if (value) return path.resolve(value);
  // Run from a sub-folder (agents `cd` into packages), the helper still belongs to the project that
  // holds it: <root>/.claude/ukit/index/lib/kit.mjs. Without this it indexed the sub-folder as a new
  // project (stray .cache/.claude, "no matches").
  const cwd = process.cwd();
  const own = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
  const rel = path.relative(own, cwd);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(path.join(own, '.ukit')) ? own : cwd;
}
/** A `--target` typed relative to the folder the agent stands in, as a project-relative path (unchanged at the project root or when it does not exist there). */
export function targetFromCwd(rootDir, target) {
  if (!target || typeof target !== 'string') return target;
  const abs = path.resolve(process.cwd(), target);
  if (abs === path.resolve(rootDir, target) || !fs.existsSync(abs)) return target;
  const rel = path.relative(rootDir, abs);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : target;
}
function isFlagOrValue(argv, index, flagsWithValues) {
  const arg = argv[index];
  if (!arg.startsWith('--')) return index > 0 && flagsWithValues.includes(argv[index - 1]);
  // A sentence may itself start with `--` (e.g. "--max-old-space-size exceeded"); a real flag is `--name` or `--name=value`.
  return /^--[\w-]*(=|$)/.test(arg);
}
export const collectPositionalArgs = (argv, flagsWithValues = []) => argv.filter((_, index) => !isFlagOrValue(argv, index, flagsWithValues)).join(' ').trim();

// Standard input and output
export const printResult = (result) => { process.stdout.write(`${JSON.stringify(result, null, 2)}\n`); };
/** All of standard input; null when it is longer than `maxBytes`. */
export function readStdin(maxBytes = Infinity) {
  return new Promise((resolve, reject) => {
    let data = '';
    let bytes = 0;
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      bytes += Buffer.byteLength(chunk, 'utf8');
      data = bytes > maxBytes ? '' : data + chunk;
    });
    process.stdin.on('end', () => resolve(bytes > maxBytes ? null : data));
    process.stdin.on('error', reject);
  });
}

// Hook steps
export const getFilePath = (payload = {}) => payload.tool_input?.file_path || payload.file_path || '';
/** The other files of a multi-file edit (omp lists every target in `paths`), without the one getFilePath returns. */
export const extraTargets = (payload = {}) => unique(Array.isArray(payload.tool_input?.paths) ? payload.tool_input.paths : [])
  .filter((file) => typeof file === 'string' && file !== getFilePath(payload));
/**
 * SPEC §8: stdout is the only surface the hook consumer reliably shows the user (stderr reaches the model). writeSync(1)
 * because a same-tick process.exit() can discard a buffered async write on a pipe.
 */
export function emitSystemMessage(text) {
  try { fs.writeSync(1, `${JSON.stringify({ systemMessage: text })}\n`); } catch { /* stdout already gone */ }
}

// Only a file, a link or a repository of its own at that very path: git refuses one below a link, and adding a directory takes in
// everything ignored inside it.
function addable(root, p, git) {
  const parts = p.split('/'); let cur = root;
  try {
    for (const part of parts.slice(0, -1)) { cur = path.join(cur, part); if (fs.lstatSync(cur).isSymbolicLink()) return false; }
    const full = path.join(root, p);
    if (!fs.lstatSync(full).isDirectory()) return true;
    // git refuses a repository that has no commit yet.
    return fs.existsSync(path.join(full, '.git')) && git([`--git-dir=${path.join(full, '.git')}`, 'rev-parse', '--verify', '-q', 'HEAD']).status === 0;
  } catch { return false; }
}
/** `git add -f` of the paths git can take; `git(args)` runs git in root. Gives the first failed result, or null. */
export function forceAddPresent(root, paths, git) {
  const present = paths.filter((p) => addable(root, p, git));
  for (let i = 0; i < present.length; i += 100) {
    const add = (...flags) => git(['--literal-pathspecs', 'add', '-f', ...flags, '--', ...present.slice(i, i + 100)]);
    let r = add();
    // A sparse checkout refuses a path outside its cone unless told; git older than 2.34 has no such flag and no such refusal.
    if (r.status !== 0) r = add('--sparse');
    if (r.status !== 0) return r;
  }
  return null;
}
