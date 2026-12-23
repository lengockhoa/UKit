// The persistent test index of a project: which tests exist, what each depends on, and what is known about it.
// <storage>/test-index-<framework>.json. It is discovery evidence only: nothing here says a test passed, and no reuse decision
// reads it. The framework names the test files on every run, so a new file can never be hidden; only the cases inside a file are
// remembered, and only while everything that could change them is unchanged. A file whose cases may be generated from the
// environment, the filesystem, the clock or another process is listed again every time; one that spells out every case is not.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as uve from './uve.mjs';
import { externalStateOf } from './uve-evidence-inputs.mjs';
import { readJson, readText, toPosix } from './lib/kit.mjs';
import { redactSaved, safeJson } from './lib/saved-text.mjs';

export const TEST_INDEX_SCHEMA = 1;
const RETIRED_MAX = 5000; // records of deleted tests kept so one that comes back, or moves, keeps its history
const SCOPED_MAX = 400; // above this many files one full listing is cheaper than a command line of names
const short = (x) => uve.sha256(x).slice(0, 16);

export const testIndexPath = (storage, framework) => path.join(storage, `test-index-${framework}.json`);
export function readTestIndex(storage, framework) {
  const v = readJson(testIndexPath(storage, framework));
  return v?.schema === TEST_INDEX_SCHEMA && v.files && typeof v.files === 'object' ? { ...v, retired: v.retired ?? {} } : { schema: TEST_INDEX_SCHEMA, framework, files: {}, retired: {} };
}
function writeTestIndex(storage, index) {
  const file = testIndexPath(storage, index.framework); const tmp = `${file}.${process.pid}.tmp`;
  fs.mkdirSync(storage, { recursive: true }); fs.writeFileSync(tmp, safeJson(index)); fs.renameSync(tmp, file);
}

/** Have the cases of these files listed again, keeping the history of each case. */
export function forgetCases(storage, framework, files) {
  const index = readTestIndex(storage, framework);
  for (const f of files) if (index.files[f]) index.files[f].sum = null;
  writeTestIndex(storage, index);
}

const nameOf = (id) => id.replace(/^.*?(?: > |::)/, '');
const slot = (t) => `${t.shown ?? nameOf(t.id)}\0${t.nth ?? 1}`;
const seal = (tests) => short(tests.map((t) => `${t.id}\0${t.sid}`).join('\n'));

/**
 * Records for the listed cases of a file. Two cases with one title are told apart by their order. A title that holds a secret value
 * is saved without it (`shown`); such a file is listed again every time, because the saved titles are not the ones the framework reports.
 */
function records(file, listed) {
  const seen = new Map(); const titles = listed.map((t) => t.id).join('\n'); const hide = redactSaved(titles) !== titles;
  return listed.map((t) => {
    const n = (seen.get(t.id) ?? 0) + 1; seen.set(t.id, n);
    return { id: t.id, sid: short(`${file}\0${nameOf(t.id)}\0${n}`), ...(n > 1 ? { nth: n } : {}), ...(hide ? { shown: redactSaved(nameOf(t.id)) } : {}), ...(t.line ? { line: t.line } : {}), ...(t.fixtures?.length ? { fixtures: t.fixtures } : {}), ...(t.instanceOf ? { instanceOf: t.instanceOf } : {}) };
  });
}

const MODULE_SHA = uve.sha256(readText(fileURLToPath(import.meta.url)) ?? '');
const HISTORY = ['sid', 'ms', 'runs', 'outcome', 'failures', 'regressions', 'seenAt', 'was'];
const inherit = (next, prev) => ({ ...next, ...Object.fromEntries(HISTORY.filter((k) => prev[k] !== undefined).map((k) => [k, prev[k]])), ...(prev.id === next.id || next.shown ? {} : { was: [...(prev.was ?? []), prev.id].slice(-5) }) });
/**
 * Identity and history from the previous records of a file: by title, then the one case renamed in place, then a case deleted
 * earlier that is back. `taken` holds every id in use, so a new case never receives the id of one that was renamed away from it.
 */
function carry(next, prev, retired, taken) {
  const old = new Map(prev.map((t) => [slot(t), t])); const fresh = [];
  const out = next.map((t, i) => { const p = old.get(slot(t)); if (!p) { fresh.push(i); return t; } old.delete(slot(t)); return inherit(t, p); });
  if (old.size === 1 && fresh.length === 1 && next.length === prev.length && prev[fresh[0]] === [...old.values()][0]) { const [i] = fresh.splice(0); out[i] = inherit(out[i], prev[i]); old.clear(); }
  const own = new Set(out.filter((_, i) => !fresh.includes(i)).map((t) => t.sid));
  for (const i of fresh) {
    const back = retired[out[i].sid];
    if (back?.id === out[i].id) { delete retired[out[i].sid]; const { retiredAt, ...rest } = back; out[i] = inherit(out[i], rest); } // eslint-disable-line no-unused-vars
    for (let k = 2; own.has(out[i].sid) || taken.has(out[i].sid) || retired[out[i].sid]; k += 1) out[i] = { ...out[i], sid: short(`${out[i].sid}\0${k}`) };
    own.add(out[i].sid);
  }
  const at = new Date().toISOString();
  for (const t of old.values()) retired[t.sid] = { ...t, retiredAt: at };
  return out;
}
const idsInUse = (files, except) => { const s = new Set(); for (const [f, e] of Object.entries(files)) if (f !== except) for (const t of e.tests ?? []) s.add(t.sid); return s; };

// ------------------------------------------------ files that spell out their cases

const CASE_CALL = /(?<![.\w$])(it|test|describe|suite)((?:\s*\.\s*\w+)*)\s*(\(?)/y;
const PLAIN = /^(?:\.(?:only|concurrent|sequential|fails|shuffle))*$/;
/**
 * How many cases a JS test file registers when each one is written out under a literal title, straight inside describe blocks;
 * null when a loop, a condition, a table, a computed title or an alias is involved. The caller also requires the framework to have
 * listed exactly this many, so a case registered from elsewhere (a helper, a package) is never overlooked.
 */
export function literalCases(text) {
  const stack = []; let cases = 0; let prev = ''; let word = ''; let head = null; let i = 0; const n = text.length;
  // Every enclosing frame must be a describe call or the body of its callback.
  const inBlocks = () => stack.every((f, k) => f.block || (f.ch === '{' && f.fn && stack[k - 1]?.block));
  const inBody = () => !stack.length || (stack.at(-1).ch === '{' && inBlocks());
  while (i < n) {
    const c = text[i];
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2) + 2; if (i < 2) return null; continue; }
    if (/\s/.test(c)) { i += 1; continue; }
    if (c === '"' || c === "'") { for (i += 1; i < n && text[i] !== c; i += 1) if (text[i] === '\\') i += 1; i += 1; prev = 's'; word = ''; continue; }
    if (c === '`') { // a template: its expressions cannot register a case in a way worth following
      for (i += 1; i < n && text[i] !== '`'; i += 1) { if (text[i] === '\\') i += 1; else if (text[i] === '$' && text[i + 1] === '{') { let d = 0; for (i += 1; i < n; i += 1) { if (text[i] === '{') d += 1; else if (text[i] === '}' && !(d -= 1)) break; else if (text[i] === '`') return null; } } }
      i += 1; prev = 's'; word = ''; continue;
    }
    if (c === '/' && (!prev || /[(,=:[!&|?{};>+\-*%~^<]/.test(prev) || /^(?:return|typeof|case|in|of|throw|await)$/.test(word))) { // a regular expression
      let set = false; for (i += 1; i < n && (set || text[i] !== '/'); i += 1) { if (text[i] === '\\') i += 1; else if (text[i] === '[') set = true; else if (text[i] === ']') set = false; else if (text[i] === '\n') return null; }
      i += 1; prev = 's'; word = ''; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      CASE_CALL.lastIndex = i; const m = CASE_CALL.exec(text);
      if (m && !/[\w$]/.test(text[i + m[1].length] ?? '')) {
        const importing = /\bimport\s*(?:\w+\s*,\s*)?\{[^}]*$/.test(text.slice(Math.max(0, i - 400), i));
        if (!importing) {
          const chain = m[2].replace(/\s/g, ''); const block = m[1] === 'describe' || m[1] === 'suite';
          const title = /^\s*(?:'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\$]|\\.)*`)\s*[,)]/.test(text.slice(i + m[0].length, i + m[0].length + 2000));
          if (!m[3] || !PLAIN.test(chain) || !title || !inBody() || !/^[;{}s)]?$/.test(prev) || (prev === ')' && /^(?:if|for|while|with)$/.test(head ?? ''))) return null;
          if (!block) cases += 1;
          stack.push({ ch: '(', block, call: !block, head: m[1] }); i += m[0].length; prev = '('; word = ''; continue;
        }
        i += m[1].length; prev = 'w'; word = m[1]; continue;
      }
      const w = /^[\w$]+/.exec(text.slice(i, i + 200))[0];
      // Leaving a describe body early, or looping in one, makes the cases after it conditional.
      if (/^(?:return|throw|break|continue|process)$/.test(w) && prev !== '.') { let k = stack.length; while (k && stack[k - 1].ch === '{' && !stack[k - 1].fn) k -= 1; if (k && stack[k - 1].ch === '{' && stack.slice(0, k).every((f, q) => f.block || (f.ch === '{' && f.fn && stack[q - 1]?.block))) return null; }
      i += w.length; prev = 'w'; word = w; continue;
    }
    if (c === '(' || c === '{' || c === '[') { stack.push({ ch: c, head: word, fn: c === '{' && (prev === '>' || (prev === ')' && !/^(?:if|for|while|switch|catch|with)$/.test(head ?? ''))) }); i += 1; prev = c; word = ''; continue; }
    if (c === ')' || c === '}' || c === ']') { const f = stack.pop(); if (!f || f.ch !== { ')': '(', '}': '{', ']': '[' }[c]) return null; head = f.head; i += 1; prev = c; word = ''; continue; }
    prev = /\d/.test(c) ? 'w' : c; word = ''; i += 1;
  }
  return stack.length ? null : cases;
}
const PY_GENERATES = /\bparametrize\b|\bpytest_generate_tests\b|\bpytest_(?:collect\w*|pycollect\w*|itemcollected)\b|\bcollect_ignore\w*|\bparams\s*=|\b(?:setattr|globals|locals|exec|eval|type)\s*\(|\bload_tests\b|\b(?:hypothesis|subtests)\b/;
/** The same for a Python file with the conftest files that apply to it. */
export function literalPythonCases(text, conftests = []) {
  if ([text, ...conftests].some((t) => PY_GENERATES.test(t)) || /^(?:if(?!\s+__name__)|for|while|with|try)\b/m.test(text) || /^[ \t]+(?:if|for|while|with|try)\b[^\n]*:\s*\n[ \t]+(?:async\s+)?(?:def|class)\s+[tT]est/m.test(text)) return null;
  return (text.match(/^(?: {4}|\t)?(?:async[ \t]+)?def[ \t]+test\w*/gm) ?? []).length;
}

// A Python module path names files by suffix: every project file that could be meant counts, so a wrong guess only widens the set.
function pythonClosure(start, py, hasher) {
  const seen = new Set([start]); const stack = [start]; let dynamic = null;
  while (stack.length) {
    const f = stack.pop(); const text = hasher.text(f) ?? '';
    if (/\bimportlib\b|\b__import__\s*\(|\bpytest_plugins\b|\bimportorskip\b/.test(text)) dynamic ??= `non-literal dynamic load in ${f}`;
    const names = [];
    for (const m of text.matchAll(/^[ \t]*import[ \t]+([\w., \t]+)/gm)) names.push(...m[1].split(',').map((x) => x.trim().split(/\s+/)[0]));
    for (const m of text.matchAll(/^[ \t]*from[ \t]+(\.*)([\w.]*)[ \t]+import[ \t]+(\([^)]*\)|[^\n]*)/gm)) { const base = m[2]; if (base) names.push(base); for (const n of m[3].replace(/[()#]/g, ' ').split(',')) { const x = n.trim().split(/\s+/)[0]; if (x) names.push(base ? `${base}.${x}` : x); } }
    for (const n of names.filter(Boolean)) for (const c of py.get(n.split('.').pop()) ?? []) { const p = n.split('.').join('/'); if ((c === `${p}.py` || c.endsWith(`/${p}.py`) || c.endsWith(`${p}/__init__.py`)) && !seen.has(c)) { seen.add(c); stack.push(c); } }
  }
  return { files: seen, dynamic };
}

/**
 * What decides the cases of a file: { key, reason, literal, closure, direct, packages }. With a reason they are listed again every
 * time, unless the file spells out its cases (`literal`): then only its own code, its imports and the configuration can change them.
 */
function collectionInputs(root, projectRoot, runner, extra) {
  const idx = uve.loadIndex(projectRoot); const hasher = uve.createHasher(root);
  const graph = idx.ok ? uve.buildGraph(root, idx) : null;
  const shared = uve.sharedInputs(root, hasher, runner);
  const { common, target, config, lockfile, packageJson, env, envValues } = shared;
  const setup = { config: common?.config, manifests: common?.manifests, toolchain: common?.toolchain, platform: common?.platform, policy: common?.policy, own: MODULE_SHA, target, configs: config, lockfile, packageJson, env, envValues, runner, extra, addopts: process.env.PYTEST_ADDOPTS ?? null };
  const keyOf = (file, files, more = null) => uve.sha256(uve.canonical({ file, setup, more, files: Object.fromEntries([...files].sort().map((f) => [f, hasher.file(f)])) }));
  const py = new Map(); const conftests = [];
  for (const f of hasher.list()) if (f.endsWith('.py')) { const n = f.endsWith('__init__.py') ? path.posix.basename(path.posix.dirname(f)) : path.posix.basename(f, '.py'); py.set(n, [...(py.get(n) ?? []), f]); if (path.posix.basename(f) === 'conftest.py') conftests.push(f); }
  return { hasher, shared, prepare: (files) => { if (graph) uve.followImports(graph, files.filter((f) => !f.endsWith('.py'))); }, of(file) {
    if (file.endsWith('.py')) {
      const { files, dynamic } = pythonClosure(file, py, hasher); let reason = dynamic;
      const near = conftests.filter((c) => file.startsWith(c.slice(0, -'conftest.py'.length)));
      for (const c of near) for (const x of pythonClosure(c, py, hasher).files) files.add(x);
      for (const f of files) { const [s] = externalStateOf(f, hasher.text(f)).states; if (s) reason ??= `may depend on ${s[0]} (${s[1]} in ${f})`; }
      return { key: keyOf(file, files, [common?.fixtures, common?.generated]), reason, literal: literalPythonCases(hasher.text(file) ?? '', near.map((c) => hasher.text(c) ?? '')), closure: files, direct: [...files].filter((f) => f !== file), packages: [] };
    }
    if (!graph) return { key: null, reason: `${idx.reason ?? 'no code index'}: its imports are unknown`, literal: null, closure: new Set([file]), direct: [], packages: [] };
    const fp = uve.evidenceFingerprint(file, graph, hasher, shared);
    const closure = uve.forwardClosure(graph, file) ?? new Set([file]); const literal = literalCases(hasher.text(file) ?? '');
    return { key: keyOf(file, closure, literal == null ? fp.key : null), reason: fp.reason, literal, closure, direct: [...(graph.fwd.get(file) ?? [])], packages: [...(graph.packages.get(file) ?? [])] };
  } };
}

// Packages a non-JS file and the project files it loads import. Python: a module no project file provides. Rust and Go: what the
// nearest manifest declares, so a local module of the same spelling is not taken for one.
const manifestAbove = (hasher, file, name) => { for (let d = path.posix.dirname(file); ; d = path.posix.dirname(d)) { const t = hasher.text(path.posix.join(d, name)); if (t != null || d === '.' || d === '/') return t ?? ''; } };
const IMPORTED = {
  '.py'(text, hasher) {
    const own = new Set(hasher.list().filter((f) => f.endsWith('.py')).flatMap((f) => f.split('/')).map((x) => x.replace(/\.py$/, '')));
    return [...text.matchAll(/^[ \t]*(?:from[ \t]+(\w+)[\w.]*[ \t]+import\b|import[ \t]+([\w., \t]+))/gm)].flatMap((m) => (m[1] ?? m[2]).split(',').map((x) => x.trim().split(/[.\s]/)[0])).filter((n) => n && !own.has(n));
  },
  '.rs'(text, hasher, file) {
    const declared = manifestAbove(hasher, file, 'Cargo.toml').split(/^\s*\[/m).flatMap((part) => { const head = /^(?:[^\]]*\.)?(?:dev-|build-)?dependencies(?:\.([\w-]+))?\]/.exec(part); return !head ? [] : head[1] ? [head[1]] : [...part.matchAll(/^\s*([\w-]+)(?:\.\w+)?\s*=/gm)].map((m) => m[1]); });
    return declared.filter((n) => new RegExp(`\\b${n.replaceAll('-', '_')}\\b\\s*(?:::|;|\\bas\\b)`).test(text));
  },
  '.go'(text, hasher, file) {
    const required = [...manifestAbove(hasher, file, 'go.mod').matchAll(/^\s*(?:require\s+)?([\w.-]+\.[\w.-]+\/\S+)\s+v\d/gm)].map((m) => m[1]);
    return required.filter((n) => text.includes(`"${n}"`) || text.includes(`"${n}/`));
  },
};
function importedPackages(file, closure, hasher) {
  const ext = path.posix.extname(file); const read = IMPORTED[ext]; if (!read) return [];
  return [...new Set([...closure].filter((f) => f.endsWith(ext)).flatMap((f) => read(hasher.text(f) ?? '', hasher, f)))];
}

function ownerRules(root) {
  const text = ['.github/CODEOWNERS', 'CODEOWNERS', 'docs/CODEOWNERS'].map((f) => readText(path.join(root, f))).find((t) => t != null) ?? '';
  return text.split(/\r?\n/).map((l) => l.replace(/(^|\s)#.*$/, '').trim().split(/\s+/)).filter((p) => p[0]).map(([pat, ...owners]) => {
    const anchored = pat.startsWith('/') || pat.slice(0, -1).includes('/');
    const body = pat.replace(/^\//, '').replace(/\/$/, '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\0').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\0/g, '.*');
    return [new RegExp(`${anchored ? '^' : '(?:^|/)'}${body}${pat.endsWith('/*') ? '$' : '(?:/|$)'}`), owners];
  });
}
// The package a file belongs to: the nearest manifest of its own language, else the nearest one of any.
const NAMED = { '.py': ['pyproject.toml', /^\s*name\s*=\s*["']([^"']+)["']/m], '.rs': ['Cargo.toml', /^\s*name\s*=\s*"([^"]+)"/m], '.go': ['go.mod', /^module\s+(\S+)/m], js: ['package.json', null] };
const packageOf = (root, file) => {
  const own = NAMED[path.posix.extname(file)] ?? NAMED.js;
  for (const set of [[own], Object.values(NAMED)]) for (let d = path.posix.dirname(file); ; d = path.posix.dirname(d)) {
    for (const [name, re] of set) { const at = path.join(root, d, name); const n = re ? re.exec(readText(at) ?? '')?.[1] : readJson(at)?.name; if (n) return n; }
    if (d === '.' || d === '/') break;
  }
  return null;
};
const FIXTURE_FILE = /(?:^|\/)(?:fixtures?|__fixtures__|__mocks__|helpers?|support)(?:\/|\.)|(?:^|\/)conftest\.py$/i;
const SETUP_CALL = /\b(beforeAll|beforeEach|afterAll|afterEach|setup_module|setup_class|setup_method|teardown_module|teardown_method|setUp|setUpClass|tearDown)\b/g;
const TRAIT = { network: 'external-resources', filesystem: 'stateful', process: 'non-hermetic', environment: 'non-hermetic', host: 'non-hermetic', clock: 'non-deterministic', randomness: 'non-deterministic' };

/** Everything recorded about a file besides its cases. Unknown facts stay null; nothing is guessed. */
function describeFile(root, file, inputs, { hasher, config, runner, contract, resources, owners, states: seen, suiteOf, isolation }) {
  const text = hasher.text(file) ?? ''; const states = new Map();
  const external = (f) => { if (f === file) return externalStateOf(f, text, inputs.packages).states; if (!seen.has(f)) seen.set(f, externalStateOf(f, hasher.text(f)).states); return seen.get(f); };
  for (const f of inputs.closure) for (const [c, what] of external(f)) if (!states.has(c)) states.set(c, `${what} in ${f}`);
  const uses = resources.filter(([, at]) => at.some((p) => file.startsWith(p))).map(([n]) => n);
  const traits = [...new Set([...[...states.keys()].map((c) => TRAIT[c]), ...(uses.length || contract?.externals ? ['external-resources'] : [])])].sort();
  const rule = owners.filter(([re]) => re.test(file)).pop();
  const level = Object.entries(config.criticality ?? {}).find(([, at]) => [at].flat().some((p) => typeof p === 'string' && file.startsWith(p)));
  return { owner: rule?.[1].join(' ') || null, package: packageOf(root, file), suite: suiteOf?.(file) ?? null, runner: `${runner.name}@${runner.version ?? 'unknown'}`,
    contract: { env: contract ?? null, exclusiveResources: uses, isolation: isolation ?? null },
    dependencies: { direct: inputs.direct.sort(), indirect: [...inputs.closure].filter((f) => f !== file && !inputs.direct.includes(f)).sort(), packages: [...new Set([...inputs.packages, ...importedPackages(file, inputs.closure, hasher)])].sort() },
    fixtures: [...inputs.closure].filter((f) => f !== file && FIXTURE_FILE.test(f)).sort(), setup: [...new Set(text.match(SETUP_CALL) ?? [])].sort(),
    criticality: level?.[0] ?? null, // only what .ukit/storage/test-batches.json "criticality" declares
    traits: traits.length ? traits : inputs.reason && /import|changed after|dynamic load|code index/.test(inputs.reason) ? ['unknown'] : ['deterministic'], states: Object.fromEntries(states) };
}
// The line of a case: from the framework when it reports one, else the only place its literal title appears.
function lineFinder(text) {
  const starts = [0]; for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
  return (t) => {
    if (t.line) return t.line;
    const title = nameOf(t.id).split(/ > |::/).pop(); const at = title ? text.indexOf(title) : -1;
    if (at < 0 || text.indexOf(title, at + 1) >= 0) return undefined;
    let lo = 0; let hi = starts.length; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid; }
    return lo + 1;
  };
}

// Names of the project's files: while they stay the same, a file list taken earlier in this run still holds. Null: ask again.
export function filesStamp(root) {
  const r = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', timeout: 20_000, maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  return r.status === 0 ? crypto.createHash('sha256').update(`${root}\0${r.stdout}`).digest('hex') : null;
}

/**
 * Discovery through the index: { ok, version, files, tests, error, collection }. `only` limits the listing to files that will run.
 * An index that cannot be read or does not fit is rebuilt by listing again.
 */
export function discoverIndexed(ctx, adapter, { only = null, config = {}, resources = [], suiteOf = null, isolation = null, persist = true } = {}) {
  const t0 = performance.now(); const took = () => Math.round(performance.now() - t0);
  const universe = ctx.known?.stamp && ctx.known.stamp === filesStamp(ctx.root) ? ctx.known : adapter.discover({ ...ctx, filesOnly: true });
  if (!universe.ok) return universe;
  const all = [...new Set((universe.files ?? []).map(toPosix))].sort(); const present = new Set(all);
  const wanted = only ? only.map(toPosix).filter((f) => present.has(f)) : all;
  const index = persist ? readTestIndex(ctx.storage, adapter.name) : { schema: TEST_INDEX_SCHEMA, framework: adapter.name, files: {}, retired: {} };
  const runner = { name: adapter.name, version: universe.version ?? null };
  const inputs = collectionInputs(ctx.root, ctx.projectRoot ?? ctx.root, runner, [...(ctx.extra ?? []), ...(universe.plugins ?? [])]);
  inputs.prepare(wanted); const known = new Map(wanted.map((f) => [f, inputs.of(f)]));
  const listing = universe.listsCases !== false; const why = {};
  const stale = wanted.filter((f) => {
    const e = index.files[f]; const i = known.get(f);
    const reason = !e ? 'new' : e.sum !== seal(e.tests ?? []) ? 'record incomplete' : listing && e.source !== 'listed' ? 'cases never listed' : e.tests.some((t) => t.shown) ? 'a title holds a secret value' : i.reason && !(i.literal != null && i.literal === e.tests.length) ? i.reason : e.key !== i.key ? 'changed' : null;
    if (reason) why[f] = reason;
    return reason;
  });
  let listed = null; let scoped = false;
  if (listing && stale.length) {
    scoped = stale.length < all.length && stale.length <= SCOPED_MAX && !(ctx.extra ?? []).some((x) => x.includes('::'));
    let res = adapter.discover({ ...ctx, universe, collectFiles: scoped ? stale : null });
    // Names that do not belong to the project's own file list mean the narrow listing was read from another base: list everything.
    if (scoped && (!res.ok || res.tests?.some((t) => !present.has(toPosix(t.file))))) { scoped = false; res = adapter.discover({ ...ctx, universe }); }
    if (!res.ok) return res;
    if (Array.isArray(res.tests)) { listed = new Map(stale.map((f) => [f, []])); for (const t of res.tests) listed.get(toPosix(t.file))?.push(t); }
  }
  // Without case ids for every file the plan stays at file level, and the index keeps what it had.
  const complete = listing && (listed || !stale.length);

  const now = new Date().toISOString(); const moved = {}; const removed = Object.keys(index.files).filter((f) => !present.has(f));
  const facts = { hasher: inputs.hasher, config, runner, resources, owners: ownerRules(ctx.root), states: new Map(), suiteOf, isolation };
  const taken = stale.length ? idsInUse(index.files) : new Set();
  const gone = new Map(removed.map((f) => [f, index.files[f]]));
  for (const f of stale) {
    const i = known.get(f); const prev = index.files[f];
    let next = complete ? records(f, listed.get(f)) : (prev?.tests ?? []); let from = null; let base = prev?.tests ?? [];
    if (!prev && next.length && gone.size) { // a new file holding the cases of one that vanished is that file, moved
      const titles = new Set(next.map((t) => nameOf(t.id)));
      const score = (e) => (e.tests ?? []).filter((t) => titles.has(nameOf(t.id))).length / Math.max(titles.size, e.tests?.length ?? 0, 1);
      const [best] = [...gone].map(([o, e]) => [o, score(e)]).filter(([, x]) => x >= 0.5).sort((a, b) => b[1] - a[1]);
      if (best) { [from] = best; base = gone.get(from).tests; moved[f] = from; gone.delete(from); }
    }
    if (complete) {
      for (const t of base) taken.delete(t.sid);
      next = carry(next, base, index.retired, taken); for (const t of next) taken.add(t.sid);
      const line = lineFinder(inputs.hasher.text(f) ?? ''); next = next.map((t) => { const at = line(t); return at ? { ...t, line: at } : t; });
    }
    index.files[f] = { ...describeFile(ctx.root, f, i, { ...facts, contract: inputs.shared.contracts?.[f] ?? null }), ...(prev?.peakMb ? { peakMb: prev.peakMb } : {}), ...(from ? { movedFrom: from } : {}),
      key: i.key, relist: i.reason ?? null, source: complete ? 'listed' : 'files', listedAt: now, tests: next, sum: seal(next) };
  }
  for (const e of gone.values()) for (const t of e.tests ?? []) index.retired[t.sid] = { ...t, retiredAt: now };
  for (const f of removed) delete index.files[f];
  const extra = Object.entries(index.retired); if (extra.length > RETIRED_MAX) index.retired = Object.fromEntries(extra.sort((a, b) => (a[1].retiredAt < b[1].retiredAt ? 1 : -1)).slice(0, RETIRED_MAX));
  if (persist && (stale.length || removed.length)) try { writeTestIndex(ctx.storage, { ...index, updatedAt: now }); } catch { /* the run lists again next time */ }

  const tests = complete ? wanted.flatMap((f) => index.files[f].tests.map((t) => ({ id: t.id, file: f }))) : null;
  // A framework that names a file only through its cases (pytest) has no use for one without any.
  const files = complete && universe.filesHaveCases ? wanted.filter((f) => index.files[f].tests.length) : wanted;
  return { ok: true, version: universe.version, files, tests, reusedFiles: complete ? wanted.filter((f) => !why[f]) : [], collection: { ms: took(), files: all.length, wanted: wanted.length, listed: complete ? stale.length : 0, reused: wanted.length - stale.length, scoped, added: stale.filter((f) => why[f] === 'new' && !moved[f]).length, removed: removed.length - Object.keys(moved).length, moved, why: Object.fromEntries(Object.entries(why).slice(0, 50)) } };
}

// The cases of a deleted file that a newly reported one holds, for a framework whose cases are only known after a run.
function movedCases(next, retired) {
  const titles = new Set(next.map((t) => nameOf(t.id))); const by = new Map();
  for (const t of Object.values(retired)) { const f = t.id.slice(0, t.id.length - nameOf(t.id).length); by.set(f, [...(by.get(f) ?? []), t]); }
  const [best] = [...by.values()].map((ts) => [ts, ts.filter((t) => titles.has(nameOf(t.id))).length / Math.max(titles.size, ts.length)]).filter(([, x]) => x >= 0.5).sort((x, y) => y[1] - x[1]);
  for (const t of best?.[0] ?? []) delete retired[t.sid];
  return (best?.[0] ?? []).map(({ retiredAt, ...t }) => t); // eslint-disable-line no-unused-vars
}

/** After a run: durations, outcomes, failures and the fixes that followed them. A result never becomes PASS evidence here. */
export function recordObservations(storage, framework, batchResults, { candidate = null } = {}) {
  const index = readTestIndex(storage, framework); const at = new Date().toISOString(); let seen = 0;
  for (const b of batchResults) {
    if (!b.complete) continue;
    const by = new Map(); for (const r of b.results ?? []) by.set(r.file, [...(by.get(r.file) ?? []), r]);
    for (const [file, results] of by) {
      const e = index.files[toPosix(file)]; if (!e) continue;
      // A framework that cannot list cases (jest, cargo) names them in its report: a whole-file report is the listing.
      if (e.source !== 'listed' && !b.split && !b.selectors) { const next = records(toPosix(file), results); const base = e.tests.length ? e.tests : movedCases(next, index.retired); e.tests = carry(next, base, index.retired, idsInUse(index.files, toPosix(file))); }
      const hidden = e.tests.some((t) => t.shown); const known = new Map(); for (const t of e.tests) known.set(t.id, [...(known.get(t.id) ?? []), t]);
      for (const r of results) {
        const same = known.get(r.id) ?? (hidden ? known.get(redactSaved(r.id)) : undefined); const t = same?.length > 1 ? same.shift() : same?.[0];
        if (!t) continue; // a skipped case is reported but not listed
        const bad = r.outcome === 'failed' || r.outcome === 'error'; const wasBad = t.outcome === 'failed' || t.outcome === 'error'; seen += 1;
        if (bad) t.failures = [...(t.failures ?? []), { at, candidate }].slice(-5);
        // Verified detection: it failed on one candidate and passes, without a retry, on a different one.
        const last = t.failures?.at(-1);
        if (wasBad && r.outcome === 'passed' && !r.flaky && last && candidate && last.candidate && last.candidate !== candidate) t.regressions = [...(t.regressions ?? []), { failedOn: last.candidate, fixedOn: candidate, at }].slice(-5);
        if (r.flaky && !e.traits.includes('flaky')) e.traits = [...e.traits.filter((x) => x !== 'deterministic'), 'flaky'].sort();
        Object.assign(t, { outcome: r.outcome, runs: (t.runs ?? 0) + 1, seenAt: at, ...(Number.isFinite(r.ms) ? { ms: Math.round(r.ms * 100) / 100 } : {}), ...(r.line && !t.line ? { line: r.line } : {}) });
      }
      if (b.files.length === 1 && !b.split && b.peakRss != null) e.peakMb = Math.round(b.peakRss / 1048576);
      if (b.fileMs?.[file] != null) e.ms = b.fileMs[file];
      e.sum = seal(e.tests);
    }
  }
  if (seen) writeTestIndex(storage, { ...index, updatedAt: at });
  return seen;
}
