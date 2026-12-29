// JUnit through Maven or Gradle, for test-batches.mjs; the adapter contract is described in test-batches-adapters.mjs.
// The build tool compiles, runs and writes one XML file per test class. Which classes are tests is read from the source, so that
// the list of tests needs no compiler. Where that is not certain a class is listed: a missing result then shows.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { batchExtra, belowPaths, isJvmFile, readText, rel, run, tagsOf, tail, tailOf, workersOf } from './lib/batch-kit.mjs';
import { realOf as real } from './lib/kit.mjs';

const SKIP_DIRS = new Set(['target', 'build', 'node_modules']);
const LANGS = ['java', 'kotlin', 'groovy', 'scala'];
const TEST = String.raw`(?:Test|ParameterizedTest|RepeatedTest|TestFactory|TestTemplate|ArchTest|Property|Theory|Example)`;
// Other libraries have annotations of these names too (Spring Data, Micronaut): a test only when the file takes it from a test library.
const FROM = { ArchTest: ['com.tngtech.archunit.junit'], Property: ['net.jqwik.api', 'com.pholser.junit.quickcheck'], Theory: ['org.junit.experimental.theories'], Example: ['net.jqwik.api'] };
function meant(code, name) {
  if (!FROM[name]) return true;
  const at = FROM[name].map((p) => p.replace(/\./g, '\\.')).join('|');
  if (new RegExp(`(?:@|\\bimport\\s+)(?:${at})\\.(?:${name}\\b|\\{[^}]*\\b${name}\\b)`).test(code)) return true;
  // Scala names a package by its last part after importing it: @api.Property.
  if (FROM[name].some((p) => new RegExp(`\\bimport\\s+${p.replace(/\./g, '\\.')}(?![\\w.])`).test(code) && new RegExp(`@${p.split('.').pop()}\\.${name}\\b`).test(code))) return true;
  // An import of that very name from elsewhere outranks a wildcard, unless that import renames it.
  return !new RegExp(`\\bimport\\s+[\\w.]+\\.${name}\\b(?!\\s+as\\b|\\s*=>|\\.)`).test(code) && new RegExp(`\\bimport\\s+(?:${at})\\.[*_]`).test(code);
}
// Kotlin and Groovy `import a.b.Property as Prop`, Scala `import a.b.{Property => Prop}`: what the new name stands for.
function renamedImports(code) {
  const names = new Map(); const test = new RegExp(`^${TEST}$`);
  const note = (pkg, from, to) => { if (test.test(from) && (FROM[from]?.includes(pkg) || /^org\.junit(?:\.|$)/.test(pkg))) names.set(to, from); };
  for (const [, pkg, from, to] of code.matchAll(/\bimport\s+([\w.]+)\.(\w+)\s+as\s+(\w+)/g)) note(pkg, from, to);
  for (const [, pkg, body] of code.matchAll(/\bimport\s+([\w.]+)\.\{([^}]*)\}/g)) for (const [, from, to] of body.matchAll(/(\w+)\s*(?:=>|\bas\b)\s*(\w+)/g)) note(pkg, from, to);
  return names;
}
const list = (dir) => { try { return fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; } };
function sourcesBelow(dir) {
  return list(dir).flatMap((e) => (e.isDirectory() ? (SKIP_DIRS.has(e.name) ? [] : sourcesBelow(path.join(dir, e.name))) : isJvmFile(e.name) ? [path.join(dir, e.name)] : []));
}

/** The top-level types of a source file: { name (with package), simple, abstract, parents: { extends, all }, tests, marks }. Comments and strings do not count. */
export function jvmTypes(source) {
  const code = String(source).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (m) => (m[0] === '/' ? ' ' : '""'));
  const pkg = /^\s*package\s+([\w.`]+)/m.exec(code)?.[1].replace(/`/g, '') ?? ''; const out = [];
  const plain = code.replace(/`/g, ''); const renamed = renamedImports(plain);
  const annotations = (text, re) => [...text.matchAll(re)].map((x) => renamed.get(x[1]) ?? x[1]);
  const head = /(?:^|[;}\s)])((?:(?:public|protected|private|internal|final|abstract|open|sealed|static|strictfp|data|annotation|case|non-sealed)\s+)*)(class|@?interface|record|enum|object|trait)\s+(\w+)/g;
  for (let m = head.exec(code); m; m = head.exec(code)) {
    // To the body, then over it: a type inside another one belongs to that one. A Kotlin class may have no body at all.
    let i = head.lastIndex; let round = 0; while (i < code.length && (round > 0 || (code[i] !== '{' && code[i] !== ';' && !(code[i] === '\n' && /^\s*(?:@|(?:\w+\s+)*(?:class|interface|object|fun|val)\b|$)/.test(code.slice(i + 1, i + 200)))))) { if (code[i] === '(') round += 1; else if (code[i] === ')') round -= 1; i += 1; }
    const header = code.slice(head.lastIndex, i); const from = i;
    if (code[i] === '{') for (let depth = 0; i < code.length; i += 1) { if (code[i] === '{') depth += 1; else if (code[i] === '}' && (depth -= 1) === 0) break; }
    const body = code.slice(from, i + 1); head.lastIndex = Math.max(i, head.lastIndex); const before = code.slice(Math.max(0, m.index - 400), m.index + 1).split(/[;}]/).pop();
    const names = (s) => (s ?? '').replace(/<[^<>]*(?:<[^<>]*(?:<[^<>]*>)?[^<>]*>)?[^<>]*>/g, '').replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, '').split(/,|\bwith\b/).map((x) => /([\w]+)\s*$/.exec(x.trim())?.[1]).filter(Boolean);
    const clean = header.replace(/^\s*(?:<[^{]*?>)?\s*(?:\((?:[^()]|\([^()]*\))*\))?/, ''); const colon = /^\s*:\s*([\s\S]*)$/.exec(clean)?.[1];
    const ext = colon != null ? names(colon) : names(/\bextends\s+([\s\S]*?)(?:\bimplements\b|\bpermits\b|$)/.exec(header)?.[1]);
    const impl = names(/\bimplements\s+([\s\S]*?)(?:\bpermits\b|$)/.exec(header)?.[1]);
    out.push({ name: pkg ? `${pkg}.${m[3]}` : m[3], simple: m[3], abstract: /\b(?:abstract|sealed|annotation)\b/.test(m[1]) || /interface|trait/.test(m[2]), marker: m[2] === '@interface' || /\bannotation\b/.test(m[1]),
      extends: ext, parents: [...ext, ...impl], marks: annotations(before, /@(?:[\w.]+\.)?(\w+)/g), used: new Set(annotations(body, /@(?:[\w]+\.)*(\w+)/g)), old: /\bvoid\s+test\w*\s*\(/.test(body) });
  }
  // Names that look like a test annotation and that this file takes from somewhere else. A project's own annotation is judged by jvmTests.
  const foreign = Object.keys(FROM).filter((name) => !meant(plain, name));
  return out.map((type) => ({ ...type, foreign }));
}

const ANNOTATION = new RegExp(`^${TEST}$`);
const TEST_BASE = /(?:Tests?|TestCase|TestBase|Spec|Specification|Suite)$/;
/** The types that hold tests, over all files of the build: { file: [names] }. A type also has the tests of what it extends. */
export function jvmTests(files) {
  const all = Object.entries(files).flatMap(([file, types]) => types.map((t) => ({ ...t, file }))); const bySimple = new Map();
  for (const t of all) bySimple.set(t.simple, [...(bySimple.get(t.simple) ?? []), t]);
  // An annotation of the project that carries @Test is one itself, also through another one.
  const own = new Set(); const declared = new Set(all.filter((t) => t.marker && t.simple !== 'Example').map((t) => t.simple));
  const isTest = (t, a) => own.has(a) || (ANNOTATION.test(a) && (declared.has(a) || !t.foreign.includes(a)));
  for (let more = true; more;) { more = false; for (const t of all) if (t.marker && !own.has(t.simple) && t.marks.some((a) => isTest(t, a))) { own.add(t.simple); more = true; } }
  const holds = (t, seen = new Set()) => {
    if (seen.has(t)) return false; seen.add(t);
    if ([...t.used].some((a) => isTest(t, a)) || (t.old && t.extends.includes('TestCase'))) return true;
    return t.parents.some((p) => (bySimple.has(p) ? bySimple.get(p).some((q) => holds(q, seen)) : t.extends.includes(p) && p !== 'TestCase' && TEST_BASE.test(p)));
  };
  const out = {}; for (const t of all) if (!t.abstract && holds(t)) (out[t.file] ??= []).push(t.name);
  return out;
}

// ---- what the build tool runs

const SUREFIRE = ['**/Test*.java', '**/*Test.java', '**/*Tests.java', '**/*TestCase.java']; // the four names Maven takes by itself
const globRe = (glob) => new RegExp(`^${glob.replace(/\.(?:java|class|kt|groovy|scala)$/, '').replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/|\*\*|\*|\?/g, (g) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[g])}$`);
const values = (xml, tag) => [...xml.matchAll(new RegExp(`<${tag}>\\s*([^<]+?)\\s*</${tag}>`, 'g'))].map((m) => m[1]);

/** The modules of a Maven build below its root: { dir, id, dirs of test source, takes(file below that directory) }. */
export function mavenModules(root) {
  const modules = [];
  const visit = (dir, above) => {
    const text = readText(path.join(dir, 'pom.xml')); if (text == null) return;
    const pom = text.replace(/<!--[\s\S]*?-->/g, ''); const main = pom.replace(/<profiles>[\s\S]*?<\/profiles>/g, '');
    const plugin = main.split(/<plugin>/).find((p) => /<artifactId>\s*maven-surefire-plugin\s*</.test(p.split('</plugin>')[0]))?.split('</plugin>')[0] ?? '';
    const lists = ['include', 'exclude'].map((t) => values(plugin, t).flatMap((v) => v.split(/\s*,\s*/)));
    const own = { includes: lists[0].length ? lists[0] : above?.includes ?? SUREFIRE, excludes: lists[1].length ? lists[1] : above?.excludes ?? [], source: values(main, 'testSourceDirectory')[0]?.replace(/^\$\{(?:project\.)?basedir\}\//, '') ?? above?.source ?? null };
    if ([...own.includes, ...own.excludes].some((g) => /^%|#|\$\{/.test(g))) throw new Error(`${rel(root, path.join(dir, 'pom.xml'))}: a surefire include or exclude that is no plain path pattern (${[...own.includes, ...own.excludes].find((g) => /^%|#|\$\{/.test(g))}) is not supported`);
    const [inc, exc] = [own.includes.map(globRe), own.excludes.map(globRe)];
    modules.push({ dir, id: rel(root, dir) || '.', tests: [...new Set([...(own.source ? [own.source] : []), ...LANGS.map((l) => `src/test/${l}`)])].map((d) => path.join(dir, d)), reports: path.join(dir, 'target', 'surefire-reports'), takes: (cls) => { const p = cls.replace(/\./g, '/'); return inc.some((r) => r.test(p)) && !exc.some((r) => r.test(p)); } });
    for (const m of values(main, 'module')) { const at = path.resolve(dir, m); visit(at.endsWith('.xml') ? path.dirname(at) : at, own); }
  };
  visit(root, null); return modules;
}

// Gradle builds are programs, so Gradle itself says which projects have a test task, which files belong to it and where its results go.
const GRADLE_INIT = String.raw`gradle.projectsEvaluated { g -> g.rootProject.allprojects { p ->
  def set = p.extensions.findByName('sourceSets')?.findByName('test')
  if (set != null && p.tasks.names.contains('test')) {
    def files = set.allSource.files.findAll { it.name ==~ /.*\.(java|kt|groovy|scala)/ }*.path
    println 'UKIT_JVM ' + groovy.json.JsonOutput.toJson([id: p.path, files: files, reports: p.tasks.getByName('test').reports.junitXml.outputLocation.get().asFile.path])
  }
} ; println 'UKIT_JVM ' + groovy.json.JsonOutput.toJson([version: g.gradleVersion]) }
`;
const GRADLE = ['--no-daemon', '--console=plain', '-Dorg.gradle.configuration-cache=false', '-Dorg.gradle.unsafe.configuration-cache=false'];

/** Maven or Gradle, and how it is started: the wrapper of the project first. */
export function buildTool(root, { platform = process.platform } = {}) {
  const has = (f) => fs.existsSync(path.join(root, f)); const win = platform === 'win32';
  const gradle = ['settings.gradle', 'settings.gradle.kts', 'build.gradle', 'build.gradle.kts'].some(has);
  const kind = has('pom.xml') && !(gradle && has('gradlew') && !has('mvnw')) ? 'maven' : gradle ? 'gradle' : null; if (!kind) return null;
  const [wrapper, plain] = kind === 'maven' ? ['mvnw', 'mvn'] : ['gradlew', 'gradle'];
  const file = win ? `${wrapper}${kind === 'maven' ? '.cmd' : '.bat'}` : wrapper;
  return { kind, name: plain, wrapped: has(file), argv: has(file) ? (win ? [path.join(root, file)] : ['sh', path.join(root, file)]) : [win ? `${plain}${kind === 'maven' ? '.cmd' : '.bat'}` : plain] };
}
/** win32: a .cmd or .bat starts only through cmd.exe, which gets one quoted line. */
export function shellCall([cmd, ...args], platform = process.platform) {
  if (platform !== 'win32') return { cmd, args, options: {} };
  return { cmd: process.env.ComSpec ?? 'cmd.exe', args: ['/d', '/s', '/c', `"${[cmd, ...args].map((a) => `"${String(a).replace(/"/g, '""')}"`).join(' ')}"`], options: { windowsVerbatimArguments: true } };
}
const call = (root, tool, args) => { const c = shellCall([...tool.argv, ...args]); return run(c.cmd, c.args, { cwd: root, ...c.options }); };

const builds = new Map(); // one answer per tree and process: a batch of a run must not ask the build tool again
function buildOf(ctx, fresh = false) {
  if (!fresh && builds.has(ctx.root)) return builds.get(ctx.root);
  const root = real(ctx.root); const tool = buildTool(root); const fail = (error) => ({ error, version: null, modules: [] });
  if (!tool) return fail('no Maven or Gradle build found (pom.xml, build.gradle or settings.gradle)');
  const gone = (r) => `${tool.name} toolchain unavailable: install a JDK and ${tool.name}, or add its wrapper to the project\n${r.error?.message ?? tail(r.stdout + r.stderr)}`;
  let version; let modules;
  if (tool.kind === 'maven') {
    const r = call(root, tool, ['-B', '--version']); version = /Apache Maven (\d+\.\d+\.\d+\S*)/.exec(r.stdout)?.[1]; if (r.code !== 0 || !version) return fail(gone(r));
    try { modules = mavenModules(root).map((m) => ({ ...m, files: m.tests.flatMap(sourcesBelow) })); } catch (e) { return fail(e.message); }
  } else {
    const dir = fs.mkdtempSync(path.join(ctx.tmpDir ?? os.tmpdir(), 'gradle-'));
    try {
      const init = path.join(dir, 'ukit.gradle'); fs.writeFileSync(init, GRADLE_INIT);
      const r = call(root, tool, [...GRADLE, '-q', '-I', init, 'help']); const said = [...r.stdout.matchAll(/^UKIT_JVM (\{.*\})\s*$/gm)].map((m) => JSON.parse(m[1]));
      version = said.find((x) => x.version)?.version; if (r.code !== 0 || !version) return fail(r.error || /JAVA_HOME|java' command|Unable to locate a Java/i.test(r.stdout + r.stderr) ? gone(r) : `gradle could not evaluate this build (exit ${r.code}):\n${tail(r.stdout + r.stderr)}`);
      modules = said.filter((x) => x.id).map((x) => ({ ...x, takes: () => true }));
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  const types = {}; const of = new Map(); // a file belongs to the module that lists it
  for (const m of modules) for (const f of new Set(m.files.map(real))) { const at = rel(root, f); if (at.startsWith('../')) continue; types[at] = jvmTypes(readText(f) ?? ''); of.set(at, m); }
  const tests = jvmTests(types); const files = {};
  for (const [f, names] of Object.entries(tests)) { const taken = names.filter((n) => of.get(f).takes(n)); if (taken.length) files[f] = { module: of.get(f).id, classes: taken }; }
  const build = { tool, version, error: null, files, modules: modules.map(({ id, reports }) => ({ id, reports })), owner: Object.fromEntries(Object.entries(types).flatMap(([f, ts]) => ts.map((t) => [`${of.get(f).id}\0${t.name}`, f]))) };
  builds.set(ctx.root, build); return build;
}

// Runs the build tool, passes its output on and leaves in the report when it began, how it ended and the lines that name an error.
const JVM_WRAPPER = `const { spawn } = require('child_process');
const fs = require('fs');
const [report, plan] = process.argv.slice(1);
const { cmd, args, options } = JSON.parse(plan);
fs.writeFileSync(report, '{}');
const began = fs.statSync(report).mtimeMs; let errors = ''; let line = '';
const end = (code, more) => { fs.writeFileSync(report, JSON.stringify({ began, code, errors, ...more })); process.exitCode = code; };
const child = spawn(cmd, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
const keep = (l) => { if (errors.length < 8000 && /^\\\\[ERROR\\\\]|\\\\berror:|^e: |^\\\\* What went wrong|^> |^Execution failed|BUILD FAIL/.test(l)) errors += l.slice(0, 500) + '\\\\n'; };
const read = (from, to) => { let rest = ''; from.setEncoding('utf8'); from.on('data', (d) => { to.write(d); const ls = (rest + d).split('\\\\n'); rest = ls.pop().slice(-4000); ls.forEach(keep); }); };
read(child.stdout, process.stdout); read(child.stderr, process.stderr);
child.on('error', (e) => end(127, { spawnError: e.code || e.message }));
child.on('close', (code, signal) => { if (code !== null || signal) end(code === null ? 2 : code ? 1 : 0, { signal }); });
`.replace(/\\\\/g, '\\');

/** The cases of one XML file: { cls, name, ms, outcome, flaky }. A retried case counts with its last outcome. */
export function* junitCases(file) {
  let c = null; let failed = 0;
  for (const t of tagsOf(file)) {
    if (t.name === 'testcase') {
      if (t.open) { c = { cls: t.attrs.classname ?? '', name: t.attrs.name ?? '', ms: Math.round(Number(String(t.attrs.time ?? '').replace(/,/g, '')) * 1000), outcome: 'passed' }; failed = 0; }
      if (t.close && c) { yield { ...c, ...(c.outcome === 'passed' && failed ? { flaky: { attempts: failed + 1, initial: 'failed' } } : {}) }; c = null; }
    } else if (c && t.open) {
      if (t.name === 'failure' || t.name === 'error') c.outcome = 'failed'; else if (t.name === 'skipped') c.outcome = 'skipped'; else if (t.name === 'flakyFailure' || t.name === 'flakyError') failed += 1;
    }
  }
}

export const junit = {
  name: 'junit',
  discover(ctx) {
    const b = buildOf(ctx, true); if (b.error) return { ok: false, version: b.version, error: b.error };
    // Parameters and factories make cases only while a test runs: file-level inventory (tests: null).
    return { ok: true, version: b.version, files: belowPaths(ctx.root, Object.keys(b.files).sort(), ctx.extra), tests: null, listsCases: false };
  },
  batchCommand(ctx, files, report) {
    const b = buildOf(ctx); const mine = new Map();
    for (const f of files) if (b.files?.[f]) mine.set(b.files[f].module, [...(mine.get(b.files[f].module) ?? []), ...b.files[f].classes]);
    const extra = batchExtra(ctx.extra); let args = [];
    if (b.tool?.kind === 'maven') args = ['-B', '-ntp', '-fae', ...extra, ...([...mine.keys()].every((m) => m === '.') ? (b.modules.length > 1 ? ['-N'] : []) : ['-pl', [...mine.keys()].join(','), '-am']), `-Dtest=${[...mine.values()].flat().join(',')}`, '-DfailIfNoTests=false', '-Dsurefire.failIfNoSpecifiedTests=false', 'test'];
    else if (b.tool) args = [...GRADLE, '--no-build-cache', '--continue', `--max-workers=${workersOf(ctx)}`, ...extra, ...[...mine].flatMap(([m, classes]) => { const at = m === ':' ? '' : m; return [`${at}:cleanTest`, `${at}:test`, ...classes.flatMap((c) => ['--tests', c])]; })];
    return { cmd: process.execPath, args: ['-e', JVM_WRAPPER, report, JSON.stringify(shellCall([...(b.tool?.argv ?? ['mvn']), ...args]))], env: {} };
  },
  parseReport(ctx, files, report) {
    const said = (() => { try { return JSON.parse(readText(report)); } catch { return null; } })(); const bad = (error) => ({ ok: false, results: [], fileErrors: [], error });
    if (!said) return bad('no result file written (the build tool did not start?)');
    if (said.spawnError) return bad(`JVM build tool unavailable (${said.spawnError}): install a JDK with Maven or Gradle, or add the wrapper of the project`);
    if (said.code === undefined) return bad('the build tool was ended before it finished');
    const b = buildOf(ctx); const wanted = new Set(files); const results = []; const fileErrors = []; const ids = new Map(); const torn = new Set();
    for (const m of b.modules ?? []) for (const e of list(m.reports)) {
      const at = path.join(m.reports, e.name); if (!/^TEST-.*\.xml$/.test(e.name) || fs.statSync(at).mtimeMs < said.began) continue; // a result of an earlier run
      const fileOf = (cls) => { let c = cls; for (;;) { const f = b.owner[`${m.id}\0${c}`]; if (f || !c.includes('$')) return f; c = c.slice(0, c.lastIndexOf('$')); } };
      const suite = e.name.slice(5, -4);
      try {
        for (const c of junitCases(at)) {
          const f = fileOf(c.cls) ?? fileOf(suite); if (!f || !wanted.has(f)) continue; // a class the build ran beyond the batch
          const inner = c.cls.includes('$') ? `${c.cls.slice(c.cls.indexOf('$') + 1).replace(/\$/g, '.')}.` : ''; const many = b.files[f].classes.length > 1 ? `${c.cls.split('.').pop().split('$')[0]}.` : '';
          const base = `${f}::${many}${inner}${c.name || '(class)'}`; const n = (ids.get(base) ?? 0) + 1; ids.set(base, n);
          results.push({ id: n > 1 ? `${base}#${n}` : base, file: f, outcome: c.name || c.outcome !== 'failed' ? c.outcome : 'error', ...(Number.isFinite(c.ms) ? { ms: c.ms } : {}), ...(c.flaky ? { flaky: c.flaky } : {}) });
        }
      } catch (err) { const f = fileOf(suite); if (f && wanted.has(f)) { torn.add(f); fileErrors.push({ file: f, message: `unreadable result ${e.name}: ${err.message}` }); } }
    }
    const seen = new Set(results.map((r) => r.file)); const why = said.errors.trim() || tail(tailOf(path.join(path.dirname(report), 'output.log')) ?? '', 600);
    for (const f of files) if (!seen.has(f) && !torn.has(f)) fileErrors.push({ file: f, message: said.code ? tail(why, 1500) : `the build tool wrote no result for ${b.files?.[f]?.classes.join(', ') ?? f}` });
    return { ok: true, results, fileErrors };
  },
};
