// What a stored PASS depends on, beyond the relative-import closure: outside state a test may touch, project files it reaches
// without an import edge, the toolchain, and the verification policy itself. Pure readers: nothing here writes or runs a test.
//
// A test whose sources touch state UVE cannot fingerprint (network, child processes, the filesystem, clock, randomness, host)
// is never reusable, unless every file it reads is named by a literal path (those are hashed) or the project declares why reuse is safe in .ukit/storage/test-batches.json:
//   "evidenceContracts": { "tests/x.test.js": { "allow": { "network": "talks to the pinned stub only" },
//                                              "externals": { "billing-api": "v3" }, "inputs": ["data/prices.json"] } }
// The whole contract enters the fingerprint; "network" also needs a versioned `externals` entry and "filesystem" needs `inputs`.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { isBuiltin } from 'node:module';
import { fileURLToPath } from 'node:url';
import { isJvmFile } from './lib/batch-kit.mjs';
import { DISCOVERY_RE, FIXTURE_RE, GENERATED_RE, isManifestPath, toolchainOf } from './uve-candidate.mjs';
import { factsOf, langOf } from './lib/file-facts.mjs';
import { packageNameOf, readJson, realOf, sha256 as sha, toPosix } from './lib/kit.mjs';
import { digestOf, grouped, keyOf, nodeId } from './uve-keys.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));

const PROCESS_PKG = /^(?:child_process|worker_threads|cluster|execa|cross-spawn|node-pty|zx)$/;
const NETWORK_PKG = /^(?:net|tls|dns|dns\/promises|http|https|http2|dgram|axios|undici|node-fetch|got|ky|superagent|supertest|ws|socket\.io-client|pg|mysql2?|redis|ioredis|mongodb|mongoose|kafkajs|amqplib|nodemailer|@prisma\/client|@aws-sdk\/.+|playwright|@playwright\/test|puppeteer)$/;
const FILES_PKG = /^(?:fs|fs\/promises|fs-extra|graceful-fs|sqlite|better-sqlite3|glob|fast-glob|globby|tinyglobby|chokidar|vm|bun|jiti|cosmiconfig|eslint|typescript|vite|esbuild|rollup|webpack|sass|postcss)$/; // directly, or by compiling and loading project files
/** True for a module that lets code read project files or run programs without an import edge that says which. */
export const readsFiles = (spec) => { const name = spec.replace(/^node:/, ''); return PROCESS_PKG.test(name) || FILES_PKG.test(name); };
// Component formats carry imports the index does not follow, so their closure is not known.
const OPAQUE_RE = /\.(?:vue|svelte|astro|mdx)$/;

/** { states: [[class, detail]], envNames: [] } of one file. `named`: every file it reads is known by path. */
export function externalStateOf(rel, facts, packages = [], named = false) {
  const states = new Map(facts.state ?? []);
  if (langOf(rel) === 'js') {
    for (const spec of packages) {
      const name = spec.replace(/^node:/, '');
      for (const [cls, re] of [['process', PROCESS_PKG], ['network', NETWORK_PKG], ['filesystem', FILES_PKG]]) if (re.test(name) && !states.has(cls) && !(named && cls === 'filesystem')) states.set(cls, `imports ${spec}`);
    }
    if (facts.dynamicEnv) states.set('environment', 'reads process.env dynamically');
    if (facts.url === 1 || (facts.url && !named)) states.set('filesystem', states.get('filesystem') ?? 'loads files relative to import.meta.url');
  }
  return { states: [...states], envNames: facts.names ?? [] };
}

// What a text says never changes while one hasher holds it, and most tests share most of their files: each fact is worked out once per
// plan, not once per test that reaches the file.
export function once(hasher, key, make) {
  const facts = hasher.facts ??= new Map();
  if (!facts.has(key)) facts.set(key, make());
  return facts.get(key);
}

/** The facts of a file as it is now: from the index when it read these bytes under these rules, else from the text. */
export const factsIn = (graph, hasher, file) => once(hasher, nodeId('facts', keyOf('file', file)), () => {
  const kept = graph?.facts?.get(file); return kept && kept.sha === hasher.file(file) ? kept.facts : factsOf(file, hasher.text(file) ?? '');
});

// `node_modules/<pkg>` below the root on the way up from `file` (Node takes those first): [folder, id], read once per plan; null: its content cannot be told, so run the tests.
export function nearerPackages(root, hasher, file, spec) {
  const found = [];
  for (let at = path.posix.dirname(file); at !== '.' && !isBuiltin(spec); at = path.posix.dirname(at)) {
    const dir = `${at}/node_modules/${packageNameOf(spec)}`; const id = once(hasher, nodeId('nearer', keyOf('file', dir)), () => folderId(root, hasher, dir));
    if (id === null) return null; if (id) found.push([dir, id]); // '': not there
  }
  return found;
}
function folderId(root, hasher, dir) {
  const read = (rel) => hasher.file(rel) ?? (() => { throw new Error('unreadable'); })();
  const walk = (d) => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap((e) => { const p = `${d}/${e.name}`; return e.isDirectory() ? walk(p) : [`${p} ${e.isSymbolicLink() ? `${fs.readlinkSync(path.join(root, p))} ${hasher.file(p) ?? ''}` : read(p)}`]; });
  let stat; try { stat = fs.lstatSync(path.join(root, dir)); } catch (e) { return e.code === 'ENOENT' || e.code === 'ENOTDIR' ? '' : null; }
  try {
    if (stat.isDirectory()) return digestOf(walk(dir).sort());
    if (!stat.isSymbolicLink()) return read(dir);
    // A link to an installed copy counts by where it points; a linked source folder has files nothing here reads: run the tests.
    const real = realOf(path.join(root, dir));
    return real.split(path.sep).includes('node_modules') ? `${toPosix(path.relative(root, real))} ${read(`${dir}/package.json`)}` : null;
  } catch { return null; }
}
const splitPackage = (spec) => (spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0]);

/** The installed identity of a non-relative import, or why it has none. */
export function packageInput(root, spec) {
  if (isBuiltin(spec)) return { ok: true };
  const name = splitPackage(spec);
  const dir = path.join(root, 'node_modules', name);
  if (spec.startsWith('#') || spec.startsWith('/')) return { ok: false, reason: `import "${spec}" goes through an alias the index does not resolve` };
  let real = null; try { real = fs.realpathSync(dir); } catch { /* not installed */ }
  if (real == null) {
    const pkg = readJson(path.join(root, 'package.json')) ?? {};
    const listed = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].some((k) => pkg[k]?.[name]);
    return listed ? { ok: true, name, version: 'declared' } : { ok: false, reason: `import "${spec}" is neither a project file nor an installed package` };
  }
  if (!real.split(path.sep).includes('node_modules')) return { ok: false, reason: `import "${spec}" is a linked workspace package` };
  return { ok: true, name, version: readJson(path.join(real, 'package.json'))?.version ?? 'unknown' };
}

export const evidenceContracts = (root) => { const c = readJson(path.join(root, '.ukit', 'storage', 'test-batches.json'))?.evidenceContracts; return c && typeof c === 'object' && !Array.isArray(c) ? c : {}; };

// Relations no import shows, declared by the project in the same file:
//   "relations": [{ "kind": "generator", "from": ["tools/gen.js", "schema/"], "to": ["src/api/types.js"] }]
// A change in `from` reaches everything that depends on `to`; a path that ends with "/" is a directory. A declaration can
// only add tests. One that cannot be read, or names a path that is not there, is a problem: the plan then trusts no link.
export const RELATION_KINDS = Object.freeze(['generator', 'contract', 'database', 'flag', 'registry']);
export function declaredRelations(root) {
  const list = readJson(path.join(root, '.ukit', 'storage', 'test-batches.json'))?.relations; const rules = []; const problems = [];
  if (list === undefined) return { rules, problems };
  if (!Array.isArray(list)) return { rules, problems: ['"relations" is not a list'] };
  list.forEach((r, i) => {
    const bad = !RELATION_KINDS.includes(r?.kind) ? `kind is not one of ${RELATION_KINDS.join(', ')}` : ['from', 'to'].map((k) => {
      if (!Array.isArray(r[k]) || !r[k].length || r[k].some((x) => typeof x !== 'string' || !x)) return `"${k}" is not a list of paths`;
      const lost = r[k].find((x) => path.isAbsolute(x) || path.posix.normalize(x) !== x || /^\.\.(?=$|[\\/])/.test(x) || !fs.existsSync(path.join(root, x)));
      return lost ? `"${lost}" is no path inside this project` : null;
    }).find(Boolean);
    if (bad) problems.push(`relation ${i + 1}: ${bad}`); else rules.push({ kind: r.kind, from: r.from, to: r.to });
  });
  return { rules, problems };
}
export const inPaths = (list, f) => list.some((x) => (x.endsWith('/') ? f.startsWith(x) : f === x));

// Services and programs a test needs, declared by the project in the same file. Nothing here starts one of them.
//   "needs": [{ "kind": "database", "name": "orders", "tests": ["tests/db/"], "check": { "port": "127.0.0.1:5432" },
//               "exclusive": true, "version": "postgres 16", "remedy": "docker compose up -d db" }]
// "connections": { "limit": 20, "perWorker": 2, "atSetup": 5 } keeps the workers of a run below the connections the service
// accepts; atSetup is what one worker opens while its fixtures start, since all workers may start at once.
// check: env (a variable that must be set), command (on PATH), port (accepts a connection), container (is running).
export const NEED_KINDS = Object.freeze(['database', 'cache', 'browser', 'queue', 'container', 'service']);
export const NEED_CHECKS = Object.freeze(['env', 'command', 'port', 'container']);
/** How many workers may use a service at once, or null when the declaration is unusable. */
function connectionsOf(c) {
  const { limit, perWorker = 1, atSetup = perWorker } = c ?? {};
  return [limit, perWorker, atSetup].every((x) => Number.isInteger(x) && x > 0) ? Math.floor(limit / Math.max(perWorker, atSetup)) || null : null;
}
export function declaredNeeds(root, config = readJson(path.join(root, '.ukit', 'storage', 'test-batches.json'))) {
  const list = config?.needs; const needs = []; const problems = [];
  if (list === undefined) return { needs, problems };
  if (!Array.isArray(list)) return { needs, problems: ['"needs" is not a list'] };
  list.forEach((n, i) => {
    const checks = Object.entries(n?.check ?? {});
    const bad = !NEED_KINDS.includes(n?.kind) ? `kind is not one of ${NEED_KINDS.join(', ')}` : typeof n.name !== 'string' || !n.name.trim() ? 'it has no name'
      : !Array.isArray(n.tests) || !n.tests.length || n.tests.some((t) => typeof t !== 'string' || !t) ? '"tests" is not a list of paths'
        : checks.some(([k, v]) => !NEED_CHECKS.includes(k) || typeof v !== 'string' || !v || (k === 'port' && !/^(?:.+:)?\d{1,5}$/.test(v)) || (k !== 'port' && !/^[\w.-]+$/.test(v))) ? `check is not one of ${NEED_CHECKS.join(', ')} with a usable value`
          : n.connections !== undefined && !connectionsOf(n.connections) ? 'connections is not { limit, perWorker, atSetup } in whole numbers, with room for one worker' : null;
    if (bad) problems.push(`need ${i + 1}: ${bad}`);
    else needs.push({ kind: n.kind, name: n.name.trim(), tests: n.tests, check: Object.fromEntries(checks), exclusive: n.exclusive === true, version: typeof n.version === 'string' && n.version.trim() ? n.version.trim() : null, remedy: typeof n.remedy === 'string' ? n.remedy : null, ...(n.connections ? { workers: connectionsOf(n.connections) } : {}) });
  });
  return { needs, problems };
}
export const needsOf = (needs, test) => needs.filter((n) => inPaths(n.tests, test));

const POLICY_FILES = ['uve.mjs', 'uve-keys.mjs', 'uve-graph-store.mjs', 'uve-evidence-inputs.mjs', 'uve-candidate.mjs', 'uve-worker-protocol.mjs', 'uve-resources.mjs', 'uve-test-index.mjs', 'test-batches.mjs', 'test-batches-adapters.mjs', 'test-batches-junit.mjs', 'test-batches-playwright.mjs', 'lib/batch-kit.mjs', 'lib/file-facts.mjs'];
let policyMemo = null;
/** Digest of the shipped code that selects, runs and judges tests: evidence made under other rules is not comparable. */
export const policyFingerprint = () => (policyMemo ??= sha(POLICY_FILES.map((f) => { try { return `${f}:${sha(fs.readFileSync(path.join(HERE, f)))}`; } catch { return `${f}:missing`; } }).join('\n')));

const SETUP_RE = /(?:^|\/)(?:setup|globalSetup|global-setup|test-setup|setupTests|vitest\.setup|jest\.setup)[^/]*\.[cm]?[jt]sx?$/;

/** A file that configures the test runner or runs before the tests, by its name. */
export const isRunnerInput = (f) => DISCOVERY_RE.test(f) || SETUP_RE.test(f);

// A configuration file is only as fixed as the plugins and setup files it names: every project file one of its strings resolves to
// counts as configuration, and so on through those files.
function configFiles(files, hasher) {
  const known = new Set(files); const out = new Set(files.filter(isRunnerInput));
  const queue = [...out].map((f) => [f, hasher.text(f)]);
  for (const f of files) if (path.posix.basename(f) === 'package.json') { const j = (() => { try { return JSON.parse(hasher.text(f).replace(/^\uFEFF/, '')); } catch { return null; } })(); if (j?.jest || j?.vitest) queue.push([f, JSON.stringify([j.jest, j.vitest])]); }
  while (queue.length) {
    const [f, text] = queue.pop();
    if (!/\.(?:[cm]?[jt]sx?|json)$/.test(f)) continue;
    for (const m of String(text ?? '').matchAll(/(['"`])([^'"`\n*]{2,200})\1/g)) {
      const base = path.posix.join(path.posix.dirname(f), m[2].replace(/^<rootDir>\/?/, ''));
      const hit = ['', '.js', '.mjs', '.cjs', '.ts', '.mts', '.json', '/index.js', '/index.ts'].map((e) => base + e).find((x) => known.has(x));
      if (hit && !out.has(hit)) { out.add(hit); queue.push([hit, hasher.text(hit)]); }
    }
  }
  return out;
}

/** Inputs every test of the project shares, by section: { config, manifests, fixtures, generated, toolchain, platform, policy }. */
export function commonInputs(root, hasher, runner = {}) {
  const files = hasher.list();
  const map = (test, more = []) => Object.fromEntries([...new Set([...files.filter(test), ...more])].filter((f) => hasher.file(f) != null).map((f) => [f, hasher.file(f)]));
  const configs = configFiles(files, hasher);
  return {
    config: map((f) => configs.has(f), ['vitest.config.js', 'vitest.config.mjs', 'vitest.config.ts', 'jest.config.js']),
    manifests: map((f) => isManifestPath(f), ['package.json', 'yarn.lock', 'package-lock.json', 'pnpm-lock.yaml']),
    fixtures: grouped(map((f) => FIXTURE_RE.test(f), [...hasher.tree('tests/fixtures'), ...hasher.tree('tests/helpers'), 'tests/helpers.js'])),
    generated: grouped(map((f) => GENERATED_RE.test(f))),
    toolchain: toolchainOf(root, runner),
    platform: { os: `${os.type()} ${os.release()}`, endianness: os.endianness() },
    policy: policyFingerprint(),
  };
}

/** Extra inputs of one test: { ok, reason?, packages, env: names, contract, inputs, sources }. */
export function externalInputs(root, testFile, closure, { hasher, packages = new Map(), reader = null, contract = null, facts = (f) => factsIn(null, hasher, f) }) {
  const out = { ok: true, packages: {}, env: [], contract: contract ?? null, inputs: {}, sources: {} };
  const refuse = (reason) => { if (out.ok) Object.assign(out, { ok: false, reason }); }; // the first reason is reported; hashing still completes
  const lang = langOf(testFile);
  if (testFile.endsWith('.go')) refuse('the inputs of a Go package are not indexed');
  if (isJvmFile(testFile)) refuse('the classes a JVM test uses are not indexed');
  const scan = new Set(closure);
  // Python and Rust imports are module paths the index does not turn into file edges: every source file of the language counts.
  if (lang === 'py' || lang === 'rs') {
    const ignored = hasher.ignored?.() ?? [];
    if (hasher.ignored?.() === null) refuse('too many git-ignored files to compare');
    for (const f of [...hasher.list(), ...ignored]) if (langOf(f) === lang) { scan.add(f); out.sources[f] = hasher.file(f); }
  }
  const env = new Set(); const states = new Map();
  for (const f of [...scan].sort()) {
    if (OPAQUE_RE.test(f)) refuse(`${f} is a component file whose own imports are not indexed`);
    const specs = [...(packages.get(f) ?? [])];
    const named = Boolean(reader?.(f)?.reads); const s = once(hasher, nodeId('outside-state', keyOf('module', f), named, ...specs), () => externalStateOf(f, facts(f), specs, named));
    for (const [cls, what] of s.states) if (!states.has(cls)) states.set(cls, `${what} in ${f}`);
    for (const n of s.envNames) env.add(n);
    if (langOf(f) !== 'js') continue;
    for (const spec of specs) {
      const p = once(hasher, nodeId('installed', keyOf('package', spec), root), () => packageInput(root, spec));
      if (!p.ok) refuse(`${p.reason} (${f})`);
      if (p.name) out.packages[p.name] = p.version;
      const nearer = nearerPackages(root, hasher, f, spec); if (!nearer) refuse(`a node_modules folder holding "${spec}" cannot be read or links to source files (${f})`);
      for (const [dir, id] of nearer ?? []) out.packages[dir] = id; // part of the key: an older pass must not be reused past a new one
    }
  }
  out.env = [...env].sort();
  for (const f of Array.isArray(contract?.inputs) ? contract.inputs : []) out.inputs[f] = hasher.file(f) ?? hasher.dir(f);
  const versioned = contract?.externals && typeof contract.externals === 'object' && Object.values(contract.externals).some((v) => typeof v === 'string' && v.trim());
  for (const [cls, where] of states) {
    const why = contract?.allow?.[cls];
    if (typeof why !== 'string' || !why.trim()) refuse(`depends on ${cls} (${where})`);
    else if (cls === 'network' && !versioned) refuse(`network is allowed but no versioned external contract is declared (${where})`);
    else if (cls === 'filesystem' && !Object.keys(out.inputs).length) refuse(`filesystem is allowed but no inputs are declared (${where})`);
  }
  return out;
}
