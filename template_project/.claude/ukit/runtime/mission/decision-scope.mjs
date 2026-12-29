// A chosen change is decided for the callers, the public behaviour, the supported platforms and the owner authority it had at that moment
// (V5 "reassess the chosen change if it expands affected callers, supported behavior, or owner authority").
//   scopeOf({projectRoot, files, plan})    what a decision over `files` rests on now; stored with the decision
//   expansionOf({projectRoot, decision, plan, cache?}) -> string[]   what has grown since; [] = nothing did
// Plain file reads on top of the code index, so it works the same on Claude Code, Codex and omp. Advisory: an index that
// cannot be built or read leaves callers and behaviour unknown (null), and unknown is never reported as grown.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const MAX_FILES = 12;
const MAX_NAMES = 5;
const short = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 10);
const uniq = (list) => [...new Set(list)].sort();
const relTo = (root, f) => path.relative(root, path.resolve(root, String(f).trim())).split(path.sep).join('/');

// Callers come from the index's own impact resolver (aliases, re-exports, deleted files), without its display cap.
async function readIndex(root) {
  try {
    const { ensureIndexFresh, resolveImpactContext } = await import('../../index/lib/index-core.mjs');
    await ensureIndexFresh({ rootDir: root });
    const { items: symbols } = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/symbols.json'), 'utf8'));
    if (!Array.isArray(symbols)) return null;
    const callersOf = async (file) => uniq((await resolveImpactContext({ rootDir: root, changedFiles: [file], limits: { maxImporters: Infinity } })).importers.filter((f) => f !== file));
    return { symbols, callersOf };
  } catch { return null; }
}
// JavaScript/TypeScript say what is public; elsewhere a leading underscore says what is not.
const publicOf = (index, file) => uniq(index.symbols
  .filter((s) => s.filePath === file && (/\.[cm]?[jt]sx?$/.test(file) ? /^export\b/.test(s.signature || '') : !s.name.startsWith('_')))
  .map((s) => s.name));
const authorityOf = (plan) => ({
  grants: uniq((plan?.evidence || []).filter((e) => e.kind === 'release-grant' && e.ok).map((e) => String(e.ref))),
  gates: plan?.releaseGates ? [...plan.releaseGates] : null,
  effects: plan?.effects ? [...plan.effects] : null,
  exclusions: [...(plan?.exclusions || [])],
});

// The platforms a project says it supports: what the usual manifests declare and the per-platform artifacts it ships
// (prebuilds/<platform>-<arch>/). Entries are named by their source, so a new target and a dropped `os` limit both show.
export function targetsOf(root) {
  const read = (f) => { try { return fs.readFileSync(path.join(root, f), 'utf8'); } catch { return ''; } };
  let pkg = {};
  try { pkg = JSON.parse(read('package.json').replace(/^\uFEFF/, '')) || {}; } catch { /* no or broken manifest: nothing declared */ }
  const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  const toolchain = /^\s*targets\s*=\s*\[([^\]]*)\]/m.exec(read('rust-toolchain.toml'))?.[1] || '';
  let shipped = [];
  try { shipped = fs.readdirSync(path.join(root, 'prebuilds'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name); } catch { /* none shipped */ }
  return uniq([
    ...['os', 'cpu', 'libc'].flatMap((k) => (list(pkg[k]).length ? list(pkg[k]) : ['any']).map((v) => `${k} ${v}`)),
    ...[...list(pkg.napi?.targets), ...list(pkg.napi?.triples?.additional)].map((t) => `target ${t}`),
    ...[...toolchain.matchAll(/["']([^"']+)["']/g)].map((m) => `target ${m[1]}`),
    ...shipped.map((d) => `prebuilt ${d}`),
  ]);
}

export async function scopeOf({ projectRoot, files = [], plan = null } = {}) {
  const root = path.resolve(projectRoot);
  const names = uniq(files.filter((f) => String(f).trim()).map((f) => relTo(root, f)));
  if (!names.length) return null;
  if (names.length > MAX_FILES) return { error: 'too-many-files' };
  if (names.some((f) => f.startsWith('../') || path.isAbsolute(f))) return { error: 'file-outside-project' };
  const index = await readIndex(root);
  const rows = [];
  for (const file of names) rows.push({ file, callers: index && (await index.callersOf(file)).map(short), public: index && publicOf(index, file).map(short) });
  return { files: rows, targets: targetsOf(root), authority: authorityOf(plan) };
}

const named = (list) => `${list.slice(0, MAX_NAMES).join(', ')}${list.length > MAX_NAMES ? ` and ${list.length - MAX_NAMES} more` : ''}`;

export async function expansionOf({ projectRoot, decision, plan = null, cache = {} } = {}) {
  const was = decision?.basis;
  if (!was) return [];
  const root = path.resolve(projectRoot);
  if (!('index' in cache)) cache.index = await readIndex(root);
  const out = [];
  for (const f of cache.index ? was.files : []) {
    const callers = f.callers ? (await cache.index.callersOf(f.file)).filter((c) => !f.callers.includes(short(c))) : [];
    if (callers.length) out.push(`callers-added: ${f.file} is now also used by ${named(callers)}`);
    const added = f.public ? publicOf(cache.index, f.file).filter((n) => !f.public.includes(short(n))) : [];
    if (added.length) out.push(`behavior-added: ${f.file} now also offers ${named(added)}`);
  }
  // A decision stored before targets were recorded has none to compare with.
  // `os any` before and `os darwin` now is a narrower promise, not a new target.
  const covered = (t) => was.targets.includes(t) || was.targets.includes(`${t.split(' ')[0]} any`);
  const targets = was.targets ? targetsOf(root).filter((t) => !covered(t)) : [];
  if (targets.length) out.push(`support-added: the project now also supports ${named(targets)}`);
  const now = authorityOf(plan);
  const wider = [
    ...now.grants.filter((g) => !was.authority.grants.includes(g)).map((g) => `grant ${g}`),
    ...(was.authority.gates || []).filter((g) => now.gates && !now.gates.includes(g)).map((g) => `gate ${g} dropped`),
    ...(was.authority.effects ? (now.effects ? now.effects.filter((e) => !was.authority.effects.includes(e)).map((e) => `effect ${e}`) : ['effects no longer limited']) : []),
    ...was.authority.exclusions.filter((x) => !now.exclusions.includes(x)).map((x) => `exclusion ${x} lifted`),
  ];
  if (wider.length) out.push(`authority-widened: ${named(wider)}`);
  return out;
}
