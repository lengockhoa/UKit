// The JUnit adapter: which classes hold tests, what Maven would run of them, and what becomes of the result files. The build tool
// is a stand-in here (a wrapper script in the project, as Maven's own), so this needs no JDK; the contract with the real Maven and
// Gradle is in l1-adapter-contract.test.js and its record.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildTool, junitCases, jvmTests, jvmTypes, mavenModules, shellCall } from '../../../template_project/.claude/ukit/index/test-batches-junit.mjs';
import { detectFrameworks } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { externalInputs } from '../../../template_project/.claude/ukit/index/uve-evidence-inputs.mjs';
import { project } from './l1-kit.js';

const open = []; afterEach(async () => { for (const p of open.splice(0)) await p.cleanup(); });
const dir = (files) => { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l2-jvm-')); open.push({ cleanup: () => fs.rmSync(root, { recursive: true, force: true }) }); for (const [f, s] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), s); } return root; };
const held = (sources) => jvmTests(Object.fromEntries(Object.entries(sources).map(([f, s]) => [f, jvmTypes(s)])));

describe('which classes hold tests', () => {
  it('UVE:410 every kind of test method counts, a comment, a string and a class without one do not', () => {
    const cls = (name, body, head = '') => `${head}class ${name} { ${body} }\n`;
    expect(held({ 'A.java': `package a.b;\n${cls('A', '@Test void x() {}')}${cls('P', '@ParameterizedTest @ValueSource(ints = {1}) void x(int n) {}')}${cls('R', '@RepeatedTest(3) void x() {}')}${cls('F', '@org.junit.jupiter.api.TestFactory Object x() { return null; }')}${cls('In', '@Nested class Deep { @Test void x() {} }')}`
      + `${cls('C', '/* @Test */ // @Test\n String s = "@Test void x() { }"; char c = \'{\';')}${cls('H', 'void help() {}')}${cls('Old', 'public void testSum() {}', '').replace('Old', 'Old extends TestCase')}${cls('NotOld', 'public void testSum() {}')}` }))
      .toEqual({ 'A.java': ['a.b.A', 'a.b.P', 'a.b.R', 'a.b.F', 'a.b.In', 'a.b.Old'] });
  });

  it('UVE:410 a class has the tests it inherits from the project, also over several steps; an abstract one runs none itself; a base from outside counts by its name', () => {
    expect(held({
      'Base.java': 'package a; public abstract class Base<T> { @Test void shared() {} }', 'Mid.java': 'package a; abstract class Mid extends Base<java.util.Map<String, int[]>> { }',
      'One.java': 'package a; final class One extends Mid implements Runnable { public void run() {} }', 'Two.java': 'package a; class Two implements Contract { }', 'Contract.java': 'package a; interface Contract { @Test default void x() {} }',
      'Out.java': 'package a; class Out extends SpringBootTests { }', 'Plain.java': 'package a; class Plain extends Thread implements KnownTest { }',
    })).toEqual({ 'One.java': ['a.One'], 'Two.java': ['a.Two'], 'Out.java': ['a.Out'] });
  });

  it('UVE:410 an annotation of the project that carries @Test is a test annotation', () => {
    expect(held({ 'Fast.java': 'package a; @Tag("fast") @Test public @interface Fast { }', 'Quick.java': 'package a; @Fast @interface Quick { }', 'A.java': 'package a; class A { @Quick void x() {} }', 'B.java': 'package a; class B { @Slow void x() {} }' })).toEqual({ 'A.java': ['a.A'] });
  });

  it('UVE:410 Kotlin: a class without a body, constructor arguments, objects and tests named with backquotes', () => {
    expect(held({ 'K.kt': 'package a.k\n\nclass Data(val a: Int)\ndata class Point(val x: Int = f(1), val y: Int)\nopen class Base {\n  @Test fun `adds { two }`() {}\n}\nclass Sub(private val n: Int = 1) : Base(), Runnable {\n  override fun run() {}\n}\nclass Empty : Base()\nclass Last { fun a() = "${1}" }\n' }))
      .toEqual({ 'K.kt': ['a.k.Base', 'a.k.Sub', 'a.k.Empty'] });
  });
});

describe('what the build runs', () => {
  const pom = (body, name = 'root') => `<project><modelVersion>4.0.0</modelVersion><artifactId>${name}</artifactId>${body}</project>`;
  const surefire = (x) => `<build><plugins><plugin><artifactId>maven-surefire-plugin</artifactId><configuration>${x}</configuration></plugin></plugins></build>`;

  it('UVE:410 Maven takes four names by itself; includes, excludes and a test directory in the pom replace that, also for the modules below', () => {
    const plain = mavenModules(dir({ 'pom.xml': pom('') })); expect(['a.SumTest', 'a.TestSum', 'a.SumTests', 'a.SumTestCase', 'a.SumSpec', 'a.Testing.Sum'].filter(plain[0].takes)).toEqual(['a.SumTest', 'a.TestSum', 'a.SumTests', 'a.SumTestCase']);
    const root = dir({ 'pom.xml': pom(`<!-- <module>gone</module> --><modules><module>core</module><module>deep/web</module></modules>${surefire('<includes><include>**/*Spec.java</include><include>it/**</include></includes><excludes><exclude>**/Slow*</exclude></excludes>')}<profiles><profile><modules><module>never</module></modules></profile></profiles>`), 'core/pom.xml': pom('', 'core'), 'deep/web/pom.xml': pom('<build><testSourceDirectory>${project.basedir}/checks</testSourceDirectory></build>', 'web') });
    const all = mavenModules(root); expect(all.map((m) => m.id)).toEqual(['.', 'core', 'deep/web']); expect(all[2].tests[0]).toBe(path.join(root, 'deep/web/checks'));
    for (const m of all) expect(['a.SumTest', 'a.SumSpec', 'it.Any', 'a.SlowSpec'].map(m.takes)).toEqual([false, true, true, false]);
    expect(() => mavenModules(dir({ 'pom.xml': pom(surefire('<includes><include>%regex[.*]</include></includes>')) }))).toThrow(/%regex\[\.\*\]\) is not supported/); // never guess what runs
  });

  it('UVE:410 the wrapper of the project comes first, Gradle only wins over a pom when it is the one with a wrapper, and Windows starts a .cmd through its shell', () => {
    const at = (files, platform = 'linux') => { const t = buildTool(dir(Object.fromEntries(files.map((f) => [f, '']))), { platform }); return t && [t.kind, t.argv.map((a) => path.basename(a)), t.wrapped]; };
    expect(at(['pom.xml'])).toEqual(['maven', ['mvn'], false]); expect(at(['pom.xml', 'mvnw'])).toEqual(['maven', ['sh', 'mvnw'], true]); expect(at(['build.gradle.kts', 'gradlew'])).toEqual(['gradle', ['sh', 'gradlew'], true]);
    expect(at(['pom.xml', 'build.gradle'])[0]).toBe('maven'); expect(at(['pom.xml', 'build.gradle', 'gradlew'])[0]).toBe('gradle'); expect(at(['Makefile'])).toBe(null); expect(at(['pom.xml', 'mvnw.cmd'], 'win32')).toEqual(['maven', ['mvnw.cmd'], true]);
    expect(shellCall(['mvn', 'a'], 'linux')).toEqual({ cmd: 'mvn', args: ['a'], options: {} }); const mvn = ['C:', 'a b', 'mvn.cmd'].join('\\'); expect(shellCall([mvn, '-Dx="1"'], 'win32').args).toEqual(['/d', '/s', '/c', `""${mvn}" "-Dx=""1""""`]);
  });

  it('UVE:410 a JVM build is found by itself, but never takes over a project whose other runner was used so far', async () => {
    const p = await project({ 'pom.xml': '<project/>' }, { index: false }); open.push(p); expect(detectFrameworks(p.root)).toEqual(['vitest']);
    fs.unlinkSync(path.join(p.root, 'vitest.config.js')); expect(detectFrameworks(p.root)).toEqual(['junit']);
  });

  it('UVE:410 a passed JVM test is never kept as evidence, because what it uses is not indexed', () => {
    expect(externalInputs('/nowhere', 'src/test/java/a/ATest.java', new Set(), { hasher: { list: () => [], file: () => '0' } })).toMatchObject({ ok: false, reason: 'the classes a JVM test uses are not indexed' });
  });
});

describe('result files', () => {
  const cases = (xml) => { const f = path.join(dir({ 'r.xml': xml }), 'r.xml'); return [...junitCases(f)]; };

  it('UVE:410 passed, failed, ended by an error, skipped and passed after a retry are told apart; printed text that looks like a tag is text', () => {
    expect(cases(`<?xml version="1.0"?><testsuite name="a.B" tests="5">
<properties><property name="x" value="&lt;failure&gt;"/></properties>
<testcase name="ok" classname="a.B" time="1,000.5"/><testcase name="bad &quot;q&quot; &#x3b1;" classname='a.B' time="0.002"><failure message="a &gt; b">x</failure><system-out><![CDATA[</testcase><skipped/>]]></system-out></testcase>
<testcase name="err" classname="a.B$In" time="0"><error/></testcase><testcase name="off" classname="a.B"><skipped message=""/></testcase>
<!-- <testcase name="no"/> --><testcase name="twice" classname="a.B" time="0.1"><flakyFailure message="first"/></testcase></testsuite>`)).toEqual([
      { cls: 'a.B', name: 'ok', ms: 1000500, outcome: 'passed' }, { cls: 'a.B', name: 'bad "q" α', ms: 2, outcome: 'failed' }, { cls: 'a.B$In', name: 'err', ms: 0, outcome: 'failed' },
      { cls: 'a.B', name: 'off', ms: 0, outcome: 'skipped' }, { cls: 'a.B', name: 'twice', ms: 100, outcome: 'passed', flaky: { attempts: 2, initial: 'failed' } },
    ]);
  });
});

describe.skipIf(process.platform === 'win32')('a run', () => {
  // A stand-in for Maven: answers --version, and for `test` writes what results.json says for the classes named by -Dtest.
  const MVN = `const fs = require('fs'), path = require('path'); const a = process.argv.slice(2);
if (a.includes('--version')) { console.log('Apache Maven 3.9.9 (x)'); process.exit(0); }
fs.appendFileSync('calls.log', a.join(' ') + '\\n'); const want = a.find((x) => x.startsWith('-Dtest=')).slice(7).split(','); const plan = JSON.parse(fs.readFileSync('results.json', 'utf8')); let bad = 0;
for (const [cls, r] of Object.entries(plan.classes)) { if (!want.includes(cls) && !r.always) continue; const at = path.join(r.module || '.', 'target/surefire-reports'); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'TEST-' + cls + '.xml'), r.xml); if (/<failure|<error/.test(r.xml)) bad = 1; }
if (plan.error) { console.log('[INFO] noise'); console.log('[ERROR] ' + plan.error); bad = 1; } process.exit(bad);\n`;
  const suite = (cls, ...names) => ({ xml: `<testsuite name="${cls}">${names.map((n) => { const [name, tag] = n.split('!'); return `<testcase name="${name}" classname="${cls}" time="0.01">${tag ? `<${tag}/>` : ''}</testcase>`; }).join('')}</testsuite>` });
  const T = (pkg, ...names) => `package ${pkg};\n${names.map((n) => `class ${n} { @Test void x() {} }\n`).join('')}`; const M = 'src/test/java/a/';
  async function maven(files, classes, more = {}) {
    const p = await project({ 'pom.xml': '<project><artifactId>x</artifactId></project>', mvnw: 'exec node "$(dirname "$0")/fake.cjs" "$@"\n', 'fake.cjs': MVN, 'results.json': JSON.stringify({ classes, ...more }), ...files }, { index: false }); open.push(p);
    p.config({ framework: 'junit' }); p.calls = () => fs.readFileSync(path.join(p.root, 'calls.log'), 'utf8').trim().split('\n'); p.say = (c, m = {}) => p.write('results.json', JSON.stringify({ classes: c, ...m })); return p;
  }

  it('UVE:410 each batch runs its own classes, and every case is named after the file that holds it', async () => {
    const p = await maven({ [`${M}SumTest.java`]: T('a', 'SumTest'), [`${M}TwoTest.java`]: T('a', 'TwoTest', 'MoreTest'), [`${M}Unnamed.java`]: T('a', 'Unnamed') }, {
      'a.SumTest': { xml: suite('a.SumTest', 'adds', 'many(int)[1]', 'many(int)[1]', 'wrong!failure').xml.replace('</testsuite>', '<testcase name="deep" classname="a.SumTest$In$Er"/></testsuite>') }, 'a.TwoTest': suite('a.TwoTest', 'ok'), 'a.MoreTest': suite('a.MoreTest', 'ok', 'off!skipped'),
    });
    const { status, body } = await p.json(['run', '--batch-files', '1', '--batch-size', '1']); const file = `${M}SumTest.java`;
    expect([status, body.verdict, body.failedIds, body.counts.passed, body.counts.skipped]).toEqual([1, 'FAIL', [`${file}::wrong`], 6, 1]); expect(body.frameworkVersion).toBe('3.9.9');
    expect(p.calls().map((c) => /-Dtest=(\S+)/.exec(c)[1]).sort()).toEqual(['a.SumTest', 'a.TwoTest,a.MoreTest']); expect(p.calls().every((c) => c.endsWith(' test'))).toBe(true); // Unnamed is not one Maven takes
  }, 120_000);

  it('UVE:410 modules: only the one of a class is run, with what it needs, and a class of another module that ran too is not counted', async () => {
    const files = { 'pom.xml': '<project><modules><module>core</module><module>web</module></modules></project>', 'core/pom.xml': '<project/>', 'web/pom.xml': '<project/>', 'core/src/test/java/a/SameTest.java': T('a', 'SameTest'), 'web/src/test/java/a/SameTest.java': T('a', 'SameTest') };
    const p = await maven(files, { 'a.SameTest': { ...suite('a.SameTest', 'one', 'two'), module: 'web' }, 'a.Else': { ...suite('a.Else', 'no'), module: 'core', always: true } });
    const { body } = await p.json(['run', '--batch-files', '1', '--batch-size', '1']); expect(p.calls().map((c) => /-pl (\S+) -am/.exec(c)?.[1]).sort()).toEqual(['core', 'web']);
    expect(body.counts.passed).toBe(2); expect([body.verdict, body.fileErrors.map((e) => e.file)]).toEqual(['FAIL', ['core/src/test/java/a/SameTest.java']]); // its module wrote nothing for it
  }, 120_000);

  it('UVE:410 a result of an earlier run, a torn result, no result and a build that fails are errors of the files, with the reason', async () => {
    const at = `${M}SumTest.java`; const p = await maven({ [at]: T('a', 'SumTest') }, { 'a.SumTest': suite('a.SumTest', 'ok') });
    expect((await p.json(['run'])).body.verdict).toBe('PASS');
    const said = async (classes, more) => { p.say(classes, more); const { status, body } = await p.json(['run']); expect([status, body.verdict, body.counts?.passed ?? 0]).toEqual([1, 'FAIL', 0]); return body.fileErrors.map((e) => `${e.file}: ${e.message}`); };
    expect(await said({})).toEqual([`${at}: the build tool wrote no result for a.SumTest`]); // the file of the first run is still there
    expect(await said({ 'a.SumTest': { xml: '<testsuite><testcase name="ok" classname="a.SumTest"' } })).toEqual([expect.stringContaining(`${at}: unreadable result TEST-a.SumTest.xml: `)]);
    expect(await said({}, { error: 'cannot find symbol Sum' })).toEqual([expect.stringMatching(new RegExp(`^${at}: \\[ERROR\\] cannot find symbol Sum$`))]);
  }, 180_000);

  it('UVE:410 without a build tool or a JDK the run says what is missing before it starts, and passes nothing', async () => {
    const p = await project({ 'pom.xml': '<project/>', [`${M}SumTest.java`]: T('a', 'SumTest') }, { index: false }); open.push(p); p.config({ framework: 'junit' }); const empty = path.join(p.home, 'empty'); fs.mkdirSync(empty);
    const r = await p.cli(['run'], { PATH: empty }); expect(r.status).not.toBe(0); expect(`${r.stdout}${r.stderr}`).toContain('mvn is not on PATH and the project has no wrapper');
  }, 120_000);

  it('UVE:410 a changed class requires every test: classes of a package use each other without an import', async () => {
    const p = await maven({ [`${M}SumTest.java`]: T('a', 'SumTest'), [`${M}TwoTest.java`]: T('a', 'TwoTest'), 'src/main/java/a/Sum.java': 'package a; class Sum { }\n' }, { 'a.SumTest': suite('a.SumTest', 'ok'), 'a.TwoTest': suite('a.TwoTest', 'ok') });
    p.write('src/main/java/a/Sum.java', 'package a; class Sum { int n; }\n'); const { body } = await p.json(['run', '--changed']);
    expect([body.verdict, body.counts.passed]).toEqual(['PASS', 2]); expect(JSON.stringify(body.plan)).toContain('jvm-class-relations-not-indexed: src/main/java/a/Sum.java');
  }, 120_000);
});
