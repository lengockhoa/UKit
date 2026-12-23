// UVE environment preflight: pure checks for known release-verify environment failures.
// Failures are ENVIRONMENT errors (class: 'environment'), never test failures.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveNativeBackend } from './lib/native.mjs';
import { declaredNeeds, needsOf } from './uve-evidence-inputs.mjs';
import { buildTool } from './test-batches-junit.mjs';
import { readJson as parse } from './lib/kit.mjs';

// Managed instructions AND managed configuration (settings.json, config.yml, ...) can carry unrendered tokens.
const MANAGED_TEXT_RE = /\.(md|json|ya?ml|toml)$/;
function walkManaged(dir, out = [], depth = 0) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = path.join(dir, e.name);
    // .claude/worktrees holds whole checkouts (incl. unrendered templates), not this tree's mirror.
    if (e.isDirectory()) { if (e.name !== 'node_modules' && !(depth === 0 && e.name === 'worktrees')) walkManaged(p, out, depth + 1); } else if (MANAGED_TEXT_RE.test(e.name)) out.push(p);
  }
  return out;
}

// Generated index artifacts UVE planning reads (loadIndex): missing any of them means a half-built index.
const GENERATED_INDEX_FILES = Object.freeze(['meta.json', 'imports.json', 'files.json']);

/** Nested copies of the source tree inside itself: the root's absolute path re-created under the root
 *  (copy with a full path). Same-named package folders (dist/, app/) are legitimate and never reported. */
// KEEP (test-only export): uvePreflightEnvironmentClasses.test.js pins the single-segment root rule.
export function nestedSourceCopies(rootDir) {
  const root = path.resolve(rootDir);
  const found = [];
  const rel = root.replace(/^[A-Za-z]:/, '').replace(/^[\\/]+/, '');
  // A one-segment root (/app in a container) re-created under itself is an ordinary folder
  // (Next.js/Rails app/), not a copy made with an absolute path: need at least two segments.
  if (rel.split(/[\\/]/).filter(Boolean).length < 2) return found;
  if (fs.existsSync(path.join(root, rel))) found.push(rel.split(/[\\/]/)[0]);
  return found;
}

// Built without the literal token: the installer renders project-name tokens in every template file.
const PLACEHOLDER_TEXT = ['{', '{ project.name }', '}'].join('');
export const PLACEHOLDER_RE = /\{\{\s*project\.name\s*\}\}/;

export function checkVerifyEnvironment(rootDir) {
  const root = path.resolve(rootDir);
  const exists = (rel) => fs.existsSync(path.join(root, rel));
  const res = [];
  const add = (id, ok, detail, remedy) => res.push({ id, ok, detail: ok ? 'ok' : detail, remedy: ok ? '' : remedy, class: ok ? null : 'environment' });

  add('claude-mirror', exists('.claude') && fs.statSync(path.join(root, '.claude')).isDirectory(), '.claude mirror is missing', 'run `ukit install` or render the .claude mirror from template_project');

  const bad = walkManaged(path.join(root, '.claude')).filter((f) => { try { return PLACEHOLDER_RE.test(fs.readFileSync(f, 'utf8')); } catch { return false; } });
  add('unresolved-placeholders', bad.length === 0, `unresolved ${PLACEHOLDER_TEXT} in: ${bad.slice(0, 5).map((f) => path.relative(root, f)).join(', ')}`, 'rerender instructions (node scripts/docs/render-instructions.mjs) or rerun `ukit install`');

  for (const f of ['CLAUDE.md', 'AGENTS.md']) add(`root-${f}`, exists(f), `root ${f} is missing`, 'render root instructions (node scripts/docs/render-instructions.mjs)');

  add('ukit-config', exists('.ukit/storage/config.json'), '.ukit/storage/config.json is missing', 'rerun `ukit install` to create runtime config');
  add('tests-map', exists('.cache/index/tests-map.json'), '.cache/index/tests-map.json is missing', 'run `node .claude/ukit/index/refresh-index.mjs`');
  const missingGen = GENERATED_INDEX_FILES.filter((f) => !exists(`.cache/index/${f}`));
  add('index-generated', missingGen.length === 0, `generated index files missing: ${missingGen.map((f) => `.cache/index/${f}`).join(', ')}`, 'run `node .claude/ukit/index/refresh-index.mjs`');

  const nested = nestedSourceCopies(root);
  add('nested-source-copy', nested.length === 0, `nested copy of the source tree inside the root: ${nested.join(', ')}`, 'ask the owner to confirm it is a stray copy before removing it (copy the tree into an empty target, never with its absolute path), then re-run');

  let isLink = false;
  try { isLink = fs.lstatSync(path.join(root, 'node_modules')).isSymbolicLink(); } catch { /* absent */ }
  add('node-modules-symlink', !isLink, 'node_modules is a symlink', 'install real dependencies in this tree (yarn install --frozen-lockfile); do not symlink node_modules');

  const norm = root.replace(/\\/g, '/');
  add('root-not-tmp', !(norm === '/tmp' || norm.startsWith('/tmp/') || norm === '/private/tmp' || norm.startsWith('/private/tmp/')), `root ${root} is under /tmp`, 'use a worktree outside /tmp (e.g. a dedicated release dir on a real volume)');
  return res;
}

// KEEP (test-only export): covered by uvePreflight.test.js as the failing-checks view of checkVerifyEnvironment.
export const environmentFailures = (rootDir) => checkVerifyEnvironment(rootDir).filter((c) => !c.ok);

// ---------------------------------------------------------------- run preflight (every `run` of test-batches.mjs)

// Every known way a verification environment is built wrong, and the check that finds it. `level`: "error" stops the run before a
// single test process starts; "warn" is reported with the result; "release" stops release verification and warns otherwise.
export const ENVIRONMENT_FAILURES = Object.freeze([
  { id: 'config-unreadable', level: 'error', mode: 'managed configuration the run depends on is not valid JSON, so its limits, contracts and exclusive resources would be dropped silently' },
  { id: 'config-incomplete', level: 'warn', mode: 'managed configuration the run does not read itself is missing or unreadable' },
  { id: 'config-placeholder', level: 'error', mode: 'a runner or managed configuration still carries an unrendered template token' },
  { id: 'instructions-placeholder', level: 'warn', mode: 'managed instructions still carry an unrendered template token' },
  { id: 'nested-source-copy', level: 'error', mode: 'the tree was copied into itself, so two versions of each source and test exist and it is unclear which one runs' },
  { id: 'engine-missing', level: 'error', mode: 'installed verification files are missing from the managed mirror' },
  { id: 'mirror-stale', level: 'release', mode: 'the managed mirror differs from the source or install record it was generated from' },
  { id: 'index-missing', level: 'warn', mode: 'the generated test index is missing, partial or unreadable' },
  { id: 'runner-missing', level: 'error', mode: 'the test framework of the project is not installed in this tree' },
  { id: 'needs-invalid', level: 'error', mode: 'a declared database, cache, browser, queue or container cannot be understood, so tests that need it would fail for another reason' },
  { id: 'need-missing', level: 'error', mode: 'something the selected tests need is not there; looked at after selection, for those tests only' },
  { id: 'dependencies-drift', level: 'release', mode: 'the installed packages are not the ones the lockfile names' },
  { id: 'native-invalid', level: 'release', mode: 'the native executable is for another platform or protocol, or its checksum does not match' },
  { id: 'node-modules-symlink', level: 'warn', mode: 'dependencies are linked from another tree and can change or resolve outside the candidate' },
  { id: 'root-in-tmp', level: 'warn', mode: 'the tree lives in the shared temporary directory, which the system cleans and tests write to' },
]);

const HERE = path.dirname(fileURLToPath(import.meta.url));
const same = (a, b) => { try { return fs.readFileSync(a).equals(fs.readFileSync(b)); } catch { return false; } };
const names = (xs) => `${xs.slice(0, 5).join(', ')}${xs.length > 5 ? ` and ${xs.length - 5} more` : ''}`;

// `cp -R tree tree-copy` into an existing folder leaves tree-copy/tree: same manifest, same test folder.
function directCopies(root) {
  const mine = ['package.json', 'pyproject.toml', 'Cargo.toml'].filter((f) => fs.existsSync(path.join(root, f)));
  const tests = ['tests', 'test', '__tests__', 'spec'].filter((d) => fs.existsSync(path.join(root, d)));
  if (!mine.length || !tests.length) return [];
  return fs.readdirSync(root, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name !== 'node_modules' && !e.name.startsWith('.'))
    .map((e) => e.name).filter((d) => mine.every((f) => same(path.join(root, f), path.join(root, d, f))) && tests.every((t) => fs.existsSync(path.join(root, d, t))));
}

function listFiles(dir, base = dir, out = []) {
  let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) { const p = path.join(dir, e.name); if (e.isDirectory()) listFiles(p, base, out); else if (e.isFile()) out.push(path.relative(base, p).split(path.sep).join('/')); }
  return out;
}

/** Generated files that are missing from, or differ from, what they were generated from: { missing, stale }. */
function mirrorState(root) {
  const missing = []; const stale = [];
  const source = path.join(root, 'template_project', '.claude', 'ukit', 'index');
  if (fs.existsSync(source)) { // UKit's own repository: the template is the source
    for (const f of listFiles(source)) { const rel = `.claude/ukit/index/${f}`; if (!same(path.join(root, rel), path.join(source, f))) stale.push(rel); }
    return { missing, stale };
  }
  for (const [rel, hash] of Object.entries(parse(path.join(root, '.claude', 'ukit', '.ukit', 'install.json'))?.managedHashes ?? {})) {
    if (!rel.startsWith('.claude/ukit/')) continue; // other managed files are the owner's to edit
    let bytes = null; try { bytes = fs.readFileSync(path.join(root, rel)); } catch { missing.push(rel); continue; }
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== hash) stale.push(rel);
  }
  return { missing, stale };
}

const INDEX_FILES = ['meta.json', 'imports.json', 'files.json', 'tests-map.json'];
const brokenIndex = (root) => INDEX_FILES.filter((f) => parse(path.join(root, '.cache', 'index', f)) == null);

const onPath = (cmd, env) => (env.PATH ?? env.Path ?? '').split(path.delimiter).some((d) => d && ['', '.exe', '.cmd', '.bat'].some((x) => fs.existsSync(path.join(d, cmd + x))));

const CONNECT = "const [ms,...at]=process.argv.slice(1);const net=require('net');let left=at.length;const out=at.map(()=>0);at.forEach((a,i)=>{const n=a.lastIndexOf(':');const s=net.connect(+a.slice(n+1),a.slice(0,n));let over=false;const done=(ok)=>{if(over)return;over=true;out[i]=ok;s.destroy();if(!--left)process.stdout.write(out.join(''),()=>process.exit(0))};s.once('connect',()=>done(1));s.once('error',()=>done(0));setTimeout(done,+ms,0)})";
/** Which of these "host:port" accept a connection: all asked at once, by one child process. */
function answering(ports, { env = process.env, timeoutMs = 3000 } = {}) {
  if (!ports.length) return [];
  const r = spawnSync(process.execPath, ['-e', CONNECT, String(timeoutMs), ...ports], { env, encoding: 'utf8', timeout: timeoutMs + 10_000, windowsHide: true });
  return ports.map((_, i) => r.stdout?.[i] === '1');
}
const CHECK = {
  env: (v, { env }) => (env[v] ? null : `the environment variable ${v} is not set`),
  command: (v, { env }) => (onPath(v, env) ? null : `${v} is not on PATH`),
  port: (v, { env }) => { const at = v.includes(':') ? v : `127.0.0.1:${v}`; return answering([at], { env })[0] ? null : `nothing answers on ${at}`; },
  container: (v, { env }) => {
    const tool = ['docker', 'podman'].find((c) => onPath(c, env)); if (!tool) return 'neither docker nor podman is on PATH';
    const r = spawnSync(tool, ['ps', '--quiet', '--filter', `name=^/?${v}$`], { env, encoding: 'utf8', timeout: 20_000, windowsHide: true });
    return r.status === 0 && r.stdout.trim() ? null : `container ${v} is not running`;
  },
};
/** What the given tests need and do not find: checked, never started. Nothing is asked for tests that are not about to run. */
export function missingNeeds(rootDir, tests, { env = process.env } = {}) {
  const wanted = declaredNeeds(rootDir).needs.map((n) => [n, tests.filter((t) => needsOf([n], t).length)]).filter(([, at]) => at.length);
  return wanted.flatMap(([n, at]) => {
    const why = Object.entries(n.check).map(([k, v]) => CHECK[k](v, { env })).filter(Boolean);
    return why.length ? [{ id: 'need-missing', class: 'environment', blocking: true, detail: `${n.kind} "${n.name}" for ${names(at)}: ${why.join('; ')}`, remedy: n.remedy ?? `start or install ${n.name}, then run again` }] : [];
  });
}

// ---------------------------------------------------------------- what the project says every run needs

const REQUIRES_REMEDY = 'fix .ukit/storage/test-batches.json';
/**
 * `"requires": { "env": ["DATABASE_URL", "TZ=UTC"], "services": ["127.0.0.1:5432"] }` in .ukit/storage/test-batches.json: what does
 * not hold, checked before the first test starts. `needs` says the same for single tests. An entry that cannot be checked (unknown
 * kind, malformed) is a failure, never a pass. Values of environment variables are never put in the result.
 */
export function checkRequirements(rootDir, { env = process.env, timeoutMs = 1500 } = {}) {
  const requires = parse(path.join(path.resolve(rootDir), '.ukit', 'storage', 'test-batches.json'))?.requires;
  if (requires === undefined) return [];
  const failed = []; const services = [];
  const fail = (check, detail, remedy, id = 'need-missing') => failed.push({ id, check, class: 'environment', blocking: true, detail, remedy });
  const notRun = (check, why) => fail(check, `required check was not performed: ${why}`, REQUIRES_REMEDY, 'needs-invalid');
  if (!requires || typeof requires !== 'object' || Array.isArray(requires)) { notRun('requires', '"requires" is not an object'); return failed; }
  for (const [kind, list] of Object.entries(requires)) {
    if (!['env', 'services'].includes(kind) || !Array.isArray(list)) { notRun(`requires.${kind}`, 'unknown kind or not a list (known: env, services)'); continue; }
    for (const entry of list) {
      if (kind === 'env') {
        const [, name, want] = /^([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/s.exec(String(entry)) ?? [];
        if (!name) notRun('env:?', 'an env entry is "NAME" or "NAME=value"');
        else if (!env[name]) fail(`env:${name}`, `environment variable ${name} is not set`, `set ${name} before running the tests`);
        else if (want !== undefined && env[name] !== want) fail(`env:${name}`, `environment variable ${name} differs from the value this project declares`, `set ${name} to the value in .ukit/storage/test-batches.json`);
      } else {
        const [, host, port] = /^(?:\[?([^\]\s]+?)\]?):(\d{1,5})$/.exec(String(entry)) ?? [];
        if (!host || Number(port) < 1 || Number(port) > 65535) notRun('service:?', 'a service entry is "host:port"'); else services.push(`${host}:${port}`);
      }
    }
  }
  const up = answering(services, { timeoutMs });
  services.forEach((at, i) => { if (!up[i]) fail(`service:${at}`, `nothing answers on ${at}`, 'start the service, then run again'); });
  return failed;
}

const DRIFT_REMEDY = { 'package-lock.json': 'run `npm ci`', 'yarn.lock': 'run `yarn install --frozen-lockfile`', 'pnpm-lock.yaml': 'run `pnpm install --frozen-lockfile`' };
/** Packages whose installed version is not the one the lockfile names, from the record the package manager left in node_modules. */
function lockfileDrift(root) {
  const text = (...x) => { try { return fs.readFileSync(path.join(root, ...x), 'utf8'); } catch { return null; } };
  const npm = parse(path.join(root, 'package-lock.json'))?.packages; const got = parse(path.join(root, 'node_modules', '.package-lock.json'))?.packages;
  if (npm && got) return { file: 'package-lock.json', off: Object.entries(npm).filter(([k, v]) => k.startsWith('node_modules/') && (got[k] ? got[k].version !== v.version : !v.optional && !v.dev && !v.devOptional && !v.peer)).map(([k]) => k.slice(13)) };
  const entries = parse(path.join(root, 'node_modules', '.yarn-integrity'))?.lockfileEntries; const yarn = text('yarn.lock');
  if (entries && yarn && /^# yarn lockfile v1$/m.test(yarn)) {
    const want = {}; let keys = [];
    for (const line of yarn.split(/\r?\n/)) {
      if (/^\S.*:$/.test(line)) keys = line.slice(0, -1).split(', ').map((k) => k.replace(/^"|"$/g, ''));
      const m = /^ {2}resolved "([^"]*)"$/.exec(line); if (m) for (const k of keys) want[k] = m[1];
    }
    return { file: 'yarn.lock', off: [...new Set([...Object.keys(want), ...Object.keys(entries)])].filter((k) => want[k] !== (entries[k] || undefined)) };
  }
  const pnpm = text('pnpm-lock.yaml'); const mine = text('node_modules', '.pnpm', 'lock.yaml');
  if (pnpm != null && mine != null && pnpm !== mine) return { file: 'pnpm-lock.yaml', off: ['the installed lockfile differs'] };
  return null; // nothing recorded what was installed
}

const PACKAGE_RUNNERS = { vitest: 'vitest', jest: 'jest', playwright: '@playwright/test' };
function runnerProblem(root, framework, { python, env }) {
  if (PACKAGE_RUNNERS[framework]) {
    const name = PACKAGE_RUNNERS[framework];
    for (let d = root; ; d = path.dirname(d)) { if (fs.existsSync(path.join(d, 'node_modules', name, 'package.json')) || fs.existsSync(path.join(d, '.pnp.cjs'))) return null; if (d === path.dirname(d)) break; }
    return onPath(framework, env) ? null : { detail: `${name} is not installed in this tree or on PATH`, remedy: 'install the project dependencies, then run again' };
  }
  if (framework === 'cargo') return onPath('cargo', env) ? null : { detail: 'cargo is not on PATH', remedy: 'install a Rust toolchain or put cargo on PATH' };
  if (framework === 'go') return onPath('go', env) ? null : { detail: 'go is not on PATH', remedy: 'install Go or put go on PATH' };
  if (framework === 'junit') {
    const tool = buildTool(root); if (!tool) return { detail: 'no pom.xml, build.gradle or settings.gradle in this tree', remedy: 'run in the directory of the Maven or Gradle build' };
    if (!tool.wrapped && !onPath(tool.name, env)) return { detail: `${tool.name} is not on PATH and the project has no wrapper`, remedy: `install ${tool.name} or add its wrapper to the project` };
    return env.JAVA_HOME || onPath('java', env) ? null : { detail: 'no JDK: java is not on PATH and JAVA_HOME is not set', remedy: 'install a JDK or set JAVA_HOME' };
  }
  if (framework === 'pytest') {
    const r = spawnSync(python, ['-c', 'import pytest'], { cwd: root, encoding: 'utf8', timeout: 30_000, windowsHide: true });
    if (r.error?.code === 'ENOENT') return { detail: `${python} was not found`, remedy: 'install Python or pass --python <interpreter>' };
    if (r.status !== 0 && /No module named ['"]?pytest/.test(r.stderr ?? '')) return { detail: `pytest is not installed for ${python}`, remedy: 'install the project test dependencies or pass --python <interpreter>' };
  }
  return null;
}

/**
 * Cheap checks before any slot is taken, test is collected or snapshot is copied: { ok, failures, warnings, regenerated, checked, durationMs }.
 * A missing index is rebuilt from the sources when `index` asks for it. `ignore` lists check ids the project accepts.
 */
export function runPreflight(rootDir, { framework = null, purpose = 'daily', index = false, python = 'python3', ignore = [], env = process.env, nativeDir = undefined } = {}) {
  const t0 = performance.now();
  const root = path.resolve(rootDir);
  const at = (...x) => path.join(root, ...x);
  const found = []; const regenerated = [];
  const report = (id, detail, remedy) => {
    if (ignore.includes(id)) return;
    const { level } = ENVIRONMENT_FAILURES.find((x) => x.id === id);
    found.push({ id, class: 'environment', blocking: level === 'error' || (level === 'release' && purpose === 'release'), detail, remedy });
  };
  const installed = fs.existsSync(at('.claude', 'ukit', '.ukit', 'install.json'));

  const configs = ['.ukit/storage/config.json', '.ukit/storage/test-batches.json', 'package.json'].filter((f) => fs.existsSync(at(f)));
  const broken = configs.filter((f) => { const v = parse(at(f)); return v == null || typeof v !== 'object' || Array.isArray(v); });
  if (broken.length) report('config-unreadable', `not a valid JSON object: ${names(broken)}`, 'fix the JSON; for UKit files `ukit install` restores the defaults');
  if (installed && !fs.existsSync(at('.ukit', 'storage', 'config.json'))) report('config-incomplete', '.ukit/storage/config.json is missing', 'rerun `ukit install`');
  if (fs.existsSync(at('.claude', 'settings.json')) && parse(at('.claude', 'settings.json')) == null) report('config-incomplete', '.claude/settings.json is not valid JSON', 'fix the JSON or rerun `ukit install`');

  const token = (f) => { try { return PLACEHOLDER_RE.test(fs.readFileSync(f, 'utf8')); } catch { return false; } };
  const runnerConfigs = fs.readdirSync(root).filter((f) => /^(?:(?:vitest|vite|jest)\.config\.[cm]?[jt]s|pytest\.ini|pyproject\.toml|setup\.cfg|tox\.ini|Cargo\.toml|playwright\.config\.[cm]?[jt]s)$/.test(f));
  const managed = walkManaged(at('.claude')).map((f) => path.relative(root, f).split(path.sep).join('/')).concat(['CLAUDE.md', 'AGENTS.md']).filter((f) => token(at(f)));
  const inConfig = [...new Set([...configs, ...runnerConfigs])].filter((f) => token(at(f)));
  if (inConfig.length) report('config-placeholder', `unresolved ${PLACEHOLDER_TEXT} in ${names(inConfig)}`, 'render the configuration again (`ukit install`)');
  const inText = managed.filter((f) => !inConfig.includes(f));
  if (inText.length) report('instructions-placeholder', `unresolved ${PLACEHOLDER_TEXT} in ${names(inText)}`, 'rerun `ukit install`');

  const copies = [...new Set([...nestedSourceCopies(root), ...directCopies(root)])];
  if (copies.length) report('nested-source-copy', `a copy of this source tree sits inside it: ${names(copies)}`, 'confirm it is a stray copy, move it out of the tree, then run again');

  const mirror = mirrorState(root);
  if (mirror.missing.length) report('engine-missing', `missing: ${names(mirror.missing)}`, 'rerun `ukit install`');
  if (mirror.stale.length) report('mirror-stale', `differs from its source: ${names(mirror.stale)}`, 'rerun `ukit install`');

  if (framework) { const p = runnerProblem(root, framework, { python, env }); if (p) report('runner-missing', p.detail, p.remedy); }
  const { problems } = declaredNeeds(root); if (problems.length) report('needs-invalid', names(problems), 'correct "needs" in .ukit/storage/test-batches.json');
  found.push(...checkRequirements(root, { env }).filter((f) => !ignore.includes(f.id)));
  const drift = lockfileDrift(root); if (drift?.off.length) report('dependencies-drift', `not as in ${drift.file}: ${names(drift.off)}`, DRIFT_REMEDY[drift.file]);
  const native = resolveNativeBackend({ env, nativeDir });
  if (!native.ok && !['disabled', 'not-installed'].includes(native.reason)) report('native-invalid', `${native.reason}${native.detail ? ` (${native.detail})` : ''}`, 'rerun `ukit install`; until then the slower built-in analysis is used');

  let linked = false; try { linked = fs.lstatSync(at('node_modules')).isSymbolicLink(); } catch { /* absent */ }
  if (linked) report('node-modules-symlink', 'node_modules is a symlink', 'install real dependencies in this tree');
  if (/^(?:\/private)?\/tmp(?:\/|$)/.test(root.replace(/\\/g, '/'))) report('root-in-tmp', 'the tree is under /tmp', 'use a directory on a real volume');

  // Forced: a damaged file does not make a recent index stale. Last, so nothing is rebuilt for a run that is refused anyway.
  const lost = brokenIndex(root);
  if (index && lost.length && !found.some((f) => f.blocking)) {
    const r = spawnSync(process.execPath, [path.join(HERE, 'refresh-index.mjs'), '--root', root, '--force'], { cwd: root, encoding: 'utf8', timeout: 600_000, windowsHide: true });
    const still = brokenIndex(root);
    if (still.length) report('index-missing', `could not be rebuilt (${r.error?.message ?? `exit ${r.status}`}): ${names(still.map((f) => `.cache/index/${f}`))}`, 'every test runs until `node .claude/ukit/index/refresh-index.mjs` succeeds');
    else regenerated.push(...lost.map((f) => `.cache/index/${f}`));
  }
  const failures = found.filter((f) => f.blocking);
  return { ok: !failures.length, failures, warnings: found.filter((f) => !f.blocking), regenerated, checked: ENVIRONMENT_FAILURES.map((x) => x.id), durationMs: Math.round(performance.now() - t0) };
}

/** What someone needs to rebuild this environment and see the same failure: no environment values, no absolute home paths. */
export function environmentRecord(rootDir, environment, { framework, frameworkVersion = null, command = [], runId = null, purpose = 'daily' }) {
  const top = (args) => { const r = spawnSync('git', args, { cwd: rootDir, encoding: 'utf8', windowsHide: true }); return r.status === 0 ? r.stdout.trim() : null; };
  return { schema: 1, kind: 'verification-environment', runId, createdAt: new Date().toISOString(), purpose, framework, frameworkVersion, command,
    host: { platform: process.platform, arch: process.arch, release: os.release(), node: process.versions.node, abi: process.versions.modules },
    source: { head: top(['rev-parse', 'HEAD']), dirty: (top(['status', '--porcelain']) ?? '').split('\n').filter(Boolean).length }, ...environment };
}
