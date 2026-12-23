// Every adapter passes one contract against the real framework, and what was recorded with frameworks and projects outside this
// repository (scripts/bench/uve-adapter-lab.mjs) still belongs to the adapter code of today.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ADAPTERS } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { EXPECTED, KITS, adapterHash, mavenEnv, runContract } from './l1-adapter-contract.js';
import { project } from './l1-kit.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const lab = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l1-adapter-lab.json'), 'utf8'));
const doc = fs.readFileSync(path.join(ROOT, 'docs/release/uve-isolation.md'), 'utf8').split('\n## Adapters: what ran, and where\n')[1].split('\n## ')[0];
const has = (cmd, args) => spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;
const REAL = { vitest: true, pytest: has('python3', ['-m', 'pytest', '--version']), cargo: has('cargo', ['--version']), go: has('go', ['version']) };
const { UKIT_TEST_JEST_MODULES: JEST, UKIT_TEST_PLAYWRIGHT_MODULES: PLAYWRIGHT, UKIT_TEST_MAVEN_REPO: MAVEN } = process.env;

describe('the contract, live', () => {
  for (const name of Object.keys(REAL)) {
    it.skipIf(!REAL[name])(`UVE:418 UVE:620 ${name} finds, runs, counts, reports, stops and answers as the contract says`, async () => {
      const r = await runContract(name); expect(r.facts).toEqual(EXPECTED(name)); expect(r.frameworkVersion).toMatch(/\d/);
    }, 240_000);
  }
  // Neither is a dependency of this repository: a folder with the package, a Maven repository with JUnit in it (and mvn on PATH).
  it.skipIf(!PLAYWRIGHT)('UVE:411 UVE:418 UVE:620 Playwright passes the same contract', async () => { expect((await runContract('playwright', { modules: PLAYWRIGHT })).facts).toEqual(EXPECTED('playwright')); }, 240_000);
  it.skipIf(!MAVEN)('UVE:410 UVE:418 UVE:620 JUnit under Maven passes the same contract', async () => { expect((await runContract('junit', { env: mavenEnv(MAVEN) })).facts).toEqual(EXPECTED('junit')); }, 240_000);
  it.skipIf(!JEST)('UVE:407 UVE:418 UVE:620 jest passes the same contract', async () => { expect((await runContract('jest', { modules: JEST })).facts).toEqual(EXPECTED('jest')); }, 240_000);
});

describe('the contract, recorded', () => {
  it('UVE:407 UVE:418 UVE:620 there is a passed contract for every adapter, made with the adapter code of today', () => {
    expect(Object.keys(KITS).sort()).toEqual(Object.keys(ADAPTERS).sort()); expect(Object.keys(lab.contract).sort()).toEqual(Object.keys(ADAPTERS).sort());
    for (const [name, r] of Object.entries(lab.contract)) { expect(r.facts, name).toEqual(EXPECTED(name)); expect(r.adapterHash, `${name}: run the contract again`).toBe(adapterHash(name)); expect(r.frameworkVersion).toMatch(/\d/); }
  });

  it('UVE:417 each adapter ran a project written by others and agreed with the own command of that project', () => {
    const all = Object.values(lab.project); expect([...new Set(all.map((r) => r.adapter))].sort()).toEqual(Object.keys(ADAPTERS).sort());
    for (const r of all) {
      expect(r.repository).toMatch(/^https:\/\/github\.com\//); expect(r.commit).toMatch(/^[0-9a-f]{40}$/); expect(r.adapterHash, `${r.repository}: run it again`).toBe(adapterHash(r.adapter));
      // One test of the Playwright project fails under its own command too when one worker runs all tests; the runner has to say the same.
      const bad = r.adapter === 'playwright' ? 1 : 0; expect([r.own.exit, r.ukit.exit, r.ukit.verdict, r.ukit.problems, r.sourcesUntouched]).toEqual([bad, bad, bad ? 'FAIL' : 'PASS', [], true]);
      if (bad) { expect(r.own.failing).toHaveLength(1); expect(r.ukit.failing).toEqual(r.own.failing); }
      expect(r.own.counts[0]).toBeGreaterThan(30); expect(r.own.counts.slice(1)).toEqual([bad, 0]);
      expect(r.ukit.reported ?? r.ukit.counts[0]).toBe(r.own.counts[0]); expect(r.ukit.counts.slice(1)).toEqual([bad, 0]); // two cases with one name are one id
    }
  });

  it('UVE:419 the documentation names a platform for an adapter only where a contract or a project ran, and marks the rest as not run', () => {
    const rows = [...doc.matchAll(/^\| `(\w+)` \| ([^|]+) \| ([^|]+) \| ([^|]+) \|$/gm)].map((m) => m.slice(1).map((s) => s.trim()));
    const ran = (name) => [...new Set([lab.contract[name], ...Object.values(lab.project).filter((r) => r.adapter === name)].map((r) => r.platform.split('-')[0]))];
    expect(rows.map((r) => r[0]).sort()).toEqual(Object.keys(ADAPTERS).sort());
    for (const [name, ...cells] of rows) ['darwin', 'linux', 'win32'].forEach((os, i) => {
      if (!ran(name).includes(os)) return expect(cells[i], `${name} ${os}`).toBe('not recorded');
      expect(cells[i], `${name} ${os}`).toContain(lab.contract[name].frameworkVersion);
      for (const v of cells[i].match(/\d+\.\d+\.\d+/g)) expect([lab.contract[name], ...Object.values(lab.project).filter((r) => r.adapter === name)].map((r) => r.frameworkVersion)).toContain(v);
    });
  });
});

describe('what Jest is started with', () => {
  // A stand-in for the package: `run` where Jest has it, and a test that looks at the command line as an argument parser would.
  const fake = (exported) => ({
    'package.json': '{"name":"fx","private":true}\n', 'tests/a.test.js': '\n',
    'node_modules/jest/package.json': '{"name":"jest","version":"30.0.0","main":"index.js"}\n',
    'node_modules/jest/index.js': `const fs = require('fs'), path = require('path');
const run = (a = process.argv.slice(2)) => { const file = path.resolve('tests/a.test.js');
  fs.writeFileSync('seen.json', JSON.stringify({ a, argv: process.argv, execArgv: process.execArgv, env: process.env.NODE_ENV }));
  fs.writeFileSync(a.find((x) => x.startsWith('--outputFile=')).slice(13), JSON.stringify({ testResults: [{ name: file, status: 'passed', assertionResults: [{ ancestorTitles: [], title: 'one', status: 'passed' }] }] })); };
module.exports = ${exported ? '{ run }' : '{}'}; module.exports.old = run;\n`,
    'node_modules/jest/bin/jest.js': `const a = process.argv.slice(2);
if (a.includes('--version')) console.log('30.0.0'); else if (a.includes('--listTests')) console.log(JSON.stringify([require('path').resolve('tests/a.test.js')])); else require('..').old();\n`,
  });
  const start = async (exported) => {
    const { 'node_modules/jest/package.json': pkg, 'node_modules/jest/index.js': index, 'node_modules/jest/bin/jest.js': bin, ...own } = fake(exported); const p = await project(own, { index: false });
    try {
      fs.unlinkSync(path.join(p.root, 'node_modules')); p.write('node_modules/jest/package.json', pkg); p.write('node_modules/jest/index.js', index); p.write('node_modules/jest/bin/jest.js', bin); p.config({ framework: 'jest' });
      const { body } = await p.json(['run'], { NODE_ENV: undefined }); return { verdict: body.verdict, bin: fs.realpathSync(path.join(p.root, 'node_modules/jest/bin/jest.js')), seen: JSON.parse(fs.readFileSync(path.join(p.root, 'seen.json'), 'utf8'), (k, v) => (k === 'argv' ? v.map((x, i) => (i === 1 ? fs.realpathSync(x) : x)) : v)) };
    } finally { p.cleanup(); }
  };

  it('UVE:407 UVE:417 a test that reads process.argv sees no flag of the adapter, and Jest still gets all of them', async () => {
    const { verdict, bin, seen } = await start(true); expect(verdict).toBe('PASS');
    expect(seen.argv).toHaveLength(2); expect(seen.argv[1]).toBe(bin); expect(seen.execArgv).toEqual([]); expect(seen.env).toBe('test');
    expect(seen.a).toEqual(['--runInBand', '--json', expect.stringMatching(/^--outputFile=/), '--passWithNoTests', '--runTestsByPath', 'tests/a.test.js']);
  });

  it('UVE:407 a package without that function is started by its own program, as before', async () => {
    const { verdict, seen } = await start(false); expect(verdict).toBe('PASS'); expect(seen.argv.slice(2)).toEqual(seen.a); expect(seen.a).toContain('--runInBand');
  });
});

describe('tools that were evaluated and not adopted', () => {
  it('UVE:405 testmon was tried on seven kinds of dependency; the four it misses are written down, and the plan of UVE misses none', () => {
    const { cases } = lab.testmon; expect(cases).toHaveLength(7);
    for (const c of cases) { expect(c.seedPassed, c.kind).toBe(true); expect(c.brokenByTheEdit, c.kind).toEqual([c.test]); expect(c.testmonFound, c.kind).toBe(c.testmonRan.includes(c.test)); expect(c.planFound, c.kind).toBe(true); }
    const missed = cases.filter((c) => !c.testmonFound).map((c) => c.kind); expect(missed).toHaveLength(4); for (const k of missed) expect(doc).toContain(k);
    expect(doc).toContain('testmon'); expect(cases.every((c) => c.planRequires.length === lab.testmon.files)).toBe(true); expect(doc).toMatch(/UVE requires all seven tests/); // it finds them by not narrowing
  });

  it('UVE:408 cargo test and nextest ran the same tests in turns on two workspaces, and the documentation repeats the medians', () => {
    const median = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)]; expect(Object.keys(lab.nextest)).toHaveLength(2);
    for (const [name, r] of Object.entries(lab.nextest)) {
      const of = (arm) => r.rounds.filter((x) => x.arm === arm); expect([of('cargo test').length, of('nextest').length], name).toEqual([5, 5]);
      expect(r.rounds.every((x) => x.exit === 0 && x.passed === r.rounds[0].passed && x.passed > 0), name).toBe(true);
      const [a, b] = ['cargo test', 'nextest'].map((k) => (median(of(k).map((x) => x.ms)) / 1000).toFixed(2)); expect(doc, name).toContain(`| ${name} | ${r.rounds[0].passed} | ${a} s | ${b} s |`);
    }
  });
});
