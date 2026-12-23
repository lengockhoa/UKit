// b48 lane 5: the packed UKit on every platform and Node version it ships for (V5-16). The real runs are kept as evidence, copied
// from the mission journal of the packed UKit; the same script runs again here on the host with the package of this checkout.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NATIVE_TARGETS } from '../../../src/native/prebuilds.js';
import { closeCheck, events } from './l5-cargo.js';
import { available, key } from './l5-installed-native.js';
import { commitAll, mkBase, packPrefix, project, readJson, REPO, ukit, write } from './l5-installed.js';

const SCRIPT = 'tests/trace/b48/l5-platform-cell.mjs';
const E = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-platform-cells.json'));
const CI = readJson(path.join(REPO, 'docs/release/evidence/w21-windows-native-ci.json'));
const prebuilt = readJson(path.join(REPO, 'prebuilds/manifest.json')).targets;
const LINE = /^PASS (\S+) node v(\S+) package (\w{12}) binary (\w{12}); live: native index = JavaScript index, bash (true|false), adapters (\S+); injected: foreign-platform manifest$/;
const cells = E.runs.filter((r) => r.how !== 'live-ci').map((r) => { const m = LINE.exec(r.output); return { ...r, target: m?.[1], node: m?.[2], pkg: m?.[3], binary: m?.[4], bash: m?.[5] === 'true', adapters: m?.[6].split('+') }; });
const ci = E.runs.filter((r) => r.how === 'live-ci');

describe.skipIf(!available || process.platform === 'win32')('b48 l5: native platforms', () => {
  let base, prefix, tgz;
  beforeAll(() => {
    base = mkBase('platforms'); prefix = packPrefix(base);
    // the same package with its one dependency inside, so that npm needs no registry here
    const file = path.join(prefix.pkg, 'package.json'); fs.writeFileSync(file, JSON.stringify({ ...readJson(file), bundleDependencies: ['yaml'] }));
    tgz = path.join(base, 'ukit-bundled.tgz');
    const r = spawnSync('tar', ['-czf', tgz, '-C', path.dirname(prefix.pkg), path.basename(prefix.pkg)], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr);
  }, 300_000);
  afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); });

  it('V5-16:362 V5-16:223 every shipped target was installed from a package on its own platform, with the binary this package ships', () => {
    // the script that made the evidence is the one in this checkout
    expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, SCRIPT))).digest('hex')).toBe(E.script.sha256);
    const windows = CI.jobs.filter((j) => ci.some((r) => r.output.includes(`job ${j.id} `))).map((j) => j.expectedTarget);
    expect([...new Set([...cells.map((c) => c.target), ...windows])].sort()).toEqual(NATIVE_TARGETS.map((t) => t.key).sort());
    for (const c of cells) expect([c.target, c.binary, c.pkg]).toEqual([c.target, prebuilt[c.target].sha256.slice(0, 12), E.package.sha256.slice(0, 12)]);
    for (const c of cells) expect(c.adapters).toEqual(c.bash ? ['claude', 'codex', 'omp'] : ['codex', 'omp']);
    expect(CI.packedConsumer.method).toMatch(/npm pack .*npm install .*ukit install into a fresh project/);
  });

  it('V5-16:324 V5-16:373 the oldest supported, the middle and the newest Node, and both C libraries, gave the same result', () => {
    const lowest = Number(/\d+/.exec(readJson(path.join(REPO, 'package.json')).engines.node)[0]);
    const majors = cells.filter((c) => c.target === 'darwin-arm64').map((c) => Number(c.node.split('.')[0]));
    expect(majors.sort()).toEqual([lowest, 22, 24]);
    for (const arch of ['arm64', 'x64']) for (const libc of ['gnu', 'musl']) expect(cells.some((c) => c.target === `linux-${arch}-${libc}`)).toBe(true);
    // the one capability that changes behaviour: without bash the Claude hook does not run, the index still does
    expect(cells.filter((c) => c.target === 'linux-arm64-musl').map((c) => [c.bash, c.adapters.includes('claude')])).toEqual([[false, false], [true, true]]);
  });

  it('V5-16:375 V5-16:387 V5-16:372 the task record keeps command, owner, status and what was live or injected, and binds the npm-selected binary', () => {
    for (const r of E.runs) expect([r.status, r.exitCode, Boolean(r.producer.session), Number.isNaN(Date.parse(r.at)), r.how.startsWith('live')]).toEqual(['passed', 0, true, false, true]);
    // now the same through the packed UKit of this checkout, on this host
    const root = project(base, 'task', { 'package.json': '{"name":"task"}', '.gitignore': '.claude/\n.codex/\n.agents/\n.omp/\n.ukit/\n' }, prefix); commitAll(root);
    const m = (...a) => { const r = ukit(prefix, root, ['mission', ...a]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
    expect(m('capture', 'Check the packed UKit on this platform.').code).toBe(0);
    // The recorded script (its hash is part of the record) builds a 30-file project, which is now below the native size. The copy run
    // here differs only in the project: 260 files of 5 KB, so that the shipped rule picks native without an override.
    const text = fs.readFileSync(path.join(REPO, SCRIPT), 'utf8'); const large = text.replace('i < 30;', 'i < 260;').replace('= f0;\\n`);', "= f0;\\n/* ${'plain words about nothing\\n'.repeat(200)} */\\n`);");
    expect(large.length - text.length).toBeGreaterThan(50); const script = write(base, 'cell.mjs', large);
    const cell = (want, dir) => `"${process.execPath}" "${script}" "${tgz}" ${want} "${path.join(base, dir)}"`;
    // a target npm did not select here establishes nothing for this requirement, and it stays open
    const other = NATIVE_TARGETS.find((t) => t.key !== key).key;
    expect(m('verify', 'all', 'test', cell(other, 'c1'), '--run').code).toBe(1);
    expect(closeCheck({ mission: (_, a) => m(...a) }, root).verdict).toBe('not-closable');
    const good = m('verify', 'all', 'test', cell(key, 'c2'), '--run'); expect(good.code, good.out).toBe(0);
    expect(closeCheck({ mission: (_, a) => m(...a) }, root).verdict).toBe('closable');
    const runs = events(root, 'verify.run').map((e) => e.data);
    expect(runs.map((r) => [r.status, r.observed.exitCode, r.command, Boolean(r.producer.session)])).toEqual([['failed', 1, cell(other, 'c1').slice(0, 400), true], ['passed', 0, cell(key, 'c2').slice(0, 400), true]]); // the journal keeps the first 400 characters
    expect(runs[0].observed.output).toContain(`FAIL ${key} `);
    const line = LINE.exec(runs[1].observed.output.split('\n').at(-1).split(' | ').at(-1));
    expect([line?.[1], line?.[2], line?.[4]]).toEqual([key, process.versions.node, prebuilt[key].sha256.slice(0, 12)]);
  }, 400_000);

  it('V5-16:436 the written coverage names exactly the platforms and Node versions that ran, and what did not', () => {
    const doc = fs.readFileSync(path.join(REPO, 'docs/release/v5-16-native-boundary.md'), 'utf8').split('## What native support was checked on')[1];
    const rows = Object.fromEntries([...doc.matchAll(/^\| ((?:darwin|linux|win32)\S+) \| ([^|]+) \| ([^|]+) \|$/gm)].map((x) => [x[1], [x[2], x[3]]]));
    const want = Object.fromEntries(NATIVE_TARGETS.map(({ key: k }) => [k, [...new Set(cells.filter((c) => c.target === k).map((c) => c.node))].sort().join(', ') || '22']));
    expect(Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, v[0]]))).toEqual(want);
    for (const [k, [, how]] of Object.entries(rows)) { const c = cells.find((x) => x.target === k); expect([k, how.includes('emulated'), how.includes('CI')]).toEqual([k, Boolean(c?.how.includes('emulated')), !c]); }
    for (const part of ['Mode:', 'Configuration:', 'Policy:', 'Not covered:']) expect(doc).toContain(`- ${part}`);
    expect(doc).toContain(E.candidateCommit.slice(0, 8));
  });

  it('V5-16:373 the installed doctor names a missing bash and nothing else changes', () => {
    const root = project(base, 'doctor', { 'package.json': '{"name":"d"}' }, prefix); const bin = path.join(base, 'nobash'); fs.mkdirSync(bin);
    const doctor = (PATH) => { const r = ukit(prefix, root, ['doctor'], { PATH }); return { code: r.status, lines: r.stdout.split('\n').filter((l) => /bash on PATH/.test(l)) }; };
    const without = doctor(bin); fs.writeFileSync(path.join(bin, 'bash'), ''); const withIt = doctor(bin);
    expect([without.lines.length, withIt.lines.length, without.code]).toEqual([1, 0, withIt.code]);
    expect(without.lines[0]).toMatch(/shell hooks .* cannot run; install bash/);
  }, 120_000);
});
