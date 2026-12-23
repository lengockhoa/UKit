// The candidate a run verifies: candidate.json written by the shipped runner (test-batches.mjs run / run --changed).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { project, texts } from './l1-kit.js';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const HEX = /^[0-9a-f]{32}$/;
const SECRET = ['s3cr3t', 'value', 'never', 'stored'].join('-');

describe('UVE candidate identity (shipped runner)', () => {
  let p; let clean; let cleanBody; let dirty; let dirtyBody; let head;
  beforeAll(async () => {
    p = await project({
      'src/v.js': 'export const v = 1;\n', 'src/w.js': 'export const w = 1;\n',
      'tests/a.test.js': "import fs from 'node:fs';\nimport { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nit('a', () => { if (process.env.L1_FREEZE) { const d = process.env.UKIT_TEST_TMPDIR.replace(/[\\\\/]batch-\\d+[\\\\/]tmp$/, ''); fs.writeFileSync(process.env.L1_FREEZE, fs.readFileSync(d + '/candidate.json')); } expect(v).toBe(1); });\n",
      'tests/fixtures/data.json': '{"a":1}\n',
      'package-lock.json': '{"lockfileVersion":3}\n', 'Cargo.toml': '[package]\nname="x"\nversion="0.0.0"\n', 'pyproject.toml': '[project]\nname="x"\n',
      'src/api.generated.js': 'export const g = 1;\n',
    });
    p.config({ framework: 'vitest', envContract: ['L1_API_TOKEN', 'L1_MODE'], candidateInputs: ['build-out/schema.json'] });
    fs.writeFileSync(path.join(p.root, '.gitignore'), 'node_modules\n.cache\n.ukit\nbuild-out\ngenerated\n'); p.git('add', '-A'); p.git('commit', '-qm', 'ignore');
    p.write('build-out/schema.json', '{"v":1}'); p.write('generated/client.js', 'export {};\n');
    head = p.git('rev-parse', 'HEAD').stdout.trim();
    const env = { L1_API_TOKEN: SECRET, L1_MODE: 'fast', L1_FREEZE: path.join(p.home, 'frozen.json') };
    cleanBody = (await p.json(['run'], env)).body; clean = p.candidate(cleanBody);
    p.write('src/v.js', 'export const v = 1; // staged\n'); p.git('add', 'src/v.js'); p.write('src/v.js', 'export const v = 1; // staged then edited\n');
    p.write('src/w.js', 'export const w = 1; // unstaged\n'); p.write('src/new.js', 'export const n = 1;\n');
    dirtyBody = (await p.json(['run'], env)).body; dirty = p.candidate(dirtyBody);
  }, 60_000);
  afterAll(() => p?.cleanup());

  it('UVE:081 the candidate is one immutable manifest of source and environment, stored read-only beside the run', () => {
    const file = path.join(p.runDir(cleanBody), 'candidate.json');
    expect(cleanBody.verdict).toBe('PASS');
    expect(clean.candidateId).toMatch(HEX);
    expect(cleanBody.candidate.id).toBe(clean.candidateId);
    expect(Object.keys(clean)).toEqual(expect.arrayContaining(['source', 'inputs', 'discovery', 'generated', 'toolchain', 'env']));
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o222).toBe(0);
  });
  it('UVE:082 a committed revision is recorded by its exact commit and tree', () => {
    expect(clean.source).toMatchObject({ origin: 'commit', commit: head, tree: p.git('rev-parse', 'HEAD^{tree}').stdout.trim(), dirty: [] });
    expect(cleanBody.candidate).toMatchObject({ commit: head, origin: 'commit' });
  });
  it('UVE:083 staged, unstaged and untracked changes are part of an active development candidate, with the content verified', () => {
    const by = Object.fromEntries(dirty.source.dirty.map((d) => [d.path, d]));
    expect(by['src/v.js']).toMatchObject({ staged: true, unstaged: true, untracked: false, sha256: sha('export const v = 1; // staged then edited\n') });
    expect(by['src/w.js']).toMatchObject({ staged: false, unstaged: true, sha256: sha('export const w = 1; // unstaged\n') });
    expect(by['src/new.js']).toMatchObject({ staged: false, unstaged: false, untracked: true, sha256: sha('export const n = 1;\n') });
    expect(Object.keys(by).sort()).toEqual(['src/new.js', 'src/v.js', 'src/w.js']);
  });
  it('UVE:084 a changed tree on the same commit is never presented as that commit', () => {
    expect(dirty.source.commit).toBe(clean.source.commit);
    expect(dirty.source.origin).toBe('working-tree');
    expect(dirtyBody.candidate.origin).toBe('working-tree');
    expect(dirty.source.dirty.length).toBeGreaterThan(0);
    expect(dirtyBody.candidate.id).not.toBe(cleanBody.candidate.id);
  });
  it('UVE:088 generated code and generated configuration inputs are captured, git-ignored ones included', () => {
    expect(clean.generated['src/api.generated.js'].sha256).toBe(sha('export const g = 1;\n'));
    expect(clean.generated['generated/client.js'].sha256).toBe(sha('export {};\n'));
    expect(clean.generated['build-out/schema.json'].sha256).toBe(sha('{"v":1}'));
    expect(clean.generated['.ukit/storage/test-batches.json'].state).toBe('file');
  });
  it('UVE:090 environment contracts are recorded without any plaintext secret value', () => {
    expect(clean.env.L1_API_TOKEN).toEqual({ present: true, secret: true });
    expect(clean.env.L1_MODE.digest).toMatch(/^[0-9a-f]{16}$/);
    expect(clean.env).toHaveProperty('NODE_ENV');
    const leaked = texts(path.join(p.root, '.ukit')).filter(([, t]) => t.includes(SECRET)).map(([f]) => f);
    expect(leaked).toEqual([]);
  });
  it('UVE:322 source and environment identity is frozen before the first candidate test runs', () => {
    // Written by the test process itself while the last run was executing.
    const seen = JSON.parse(fs.readFileSync(path.join(p.home, 'frozen.json'), 'utf8'));
    expect(seen).toEqual(dirty);
    expect(seen.source.dirty.length).toBe(3);
    expect(seen.env.L1_MODE.present).toBe(true);
  });
});

describe('UVE candidate fingerprints per input', () => {
  let p; let base; const ids = {};
  const T = "import { it, expect } from 'vitest';\nit('a', () => expect(1).toBe(1));\n";
  const run = async (env) => { const { body } = await p.json(['run'], env); return { body, c: p.candidate(body) }; };
  beforeAll(async () => {
    p = await project({ 'tests/a.test.js': T, 'tests/fixtures/d.json': '1\n', 'yarn.lock': '# lock\n', 'pyproject.toml': '[project]\nname="x"\n', 'Cargo.toml': '[package]\nname="x"\nversion="0.0.0"\n' }, { index: false });
    p.config({ framework: 'vitest' });
    base = await run(); ids.again = await run();
    const variant = async (name, rel, text) => { const old = fs.readFileSync(path.join(p.root, rel), 'utf8'); p.write(rel, text); ids[name] = await run(); p.write(rel, old); };
    await variant('lock', 'yarn.lock', '# lock 2\n');
    await variant('manifest', 'package.json', '{"name":"uve-fx","type":"module","version":"2.0.0"}\n');
    await variant('config', 'vitest.config.js', 'export default { test: {} };\n');
    await variant('fixture', 'tests/fixtures/d.json', '2\n');
    if (process.platform !== 'win32') {
      const bin = path.join(p.home, 'bin'); fs.mkdirSync(bin);
      for (const [n, v] of [['rustc', 'rustc 9.9.9 (l1)'], ['python3', 'Python 9.9.9']]) fs.writeFileSync(path.join(bin, n), `#!/bin/sh\necho "${v}"\n`, { mode: 0o755 });
      ids.tool = await run({ PATH: `${bin}${path.delimiter}${process.env.PATH}` });
    }
    ids.end = await run();
  }, 90_000);
  afterAll(() => p?.cleanup());

  it('UVE:085 the fingerprint is stable for unchanged inputs and moves with each relevant one', () => {
    expect(ids.again.body.candidate.id).toBe(base.body.candidate.id);
    expect(ids.end.body.candidate.id).toBe(base.body.candidate.id);
    const moved = ['lock', 'manifest', 'config', 'fixture'].map((k) => ids[k].body.candidate.id);
    expect(new Set([base.body.candidate.id, ...moved]).size).toBe(5);
  });
  it('UVE:086 lockfiles and package manifests are named inputs of the candidate', () => {
    expect(Object.keys(base.c.inputs).sort()).toEqual(['Cargo.toml', 'package.json', 'pyproject.toml', 'yarn.lock']);
    expect(ids.lock.c.inputs['yarn.lock'].sha256).toBe(sha('# lock 2\n'));
    expect(ids.lock.c.inputs['yarn.lock'].sha256).not.toBe(base.c.inputs['yarn.lock'].sha256);
    expect(ids.manifest.c.inputs['package.json'].sha256).not.toBe(base.c.inputs['package.json'].sha256);
  });
  it.skipIf(process.platform === 'win32')('UVE:087 compiler, interpreter and test runner versions are captured and change the candidate', () => {
    const vitest = JSON.parse(fs.readFileSync(path.join(p.root, 'node_modules/vitest/package.json'), 'utf8')).version;
    expect(base.c.toolchain).toMatchObject({ node: process.versions.node, runner: { name: 'vitest', version: vitest } });
    expect(base.c.toolchain.python).toBe(execFileSync('python3', ['--version'], { encoding: 'utf8' }).trim());
    expect(ids.tool.c.toolchain).toMatchObject({ rustc: 'rustc 9.9.9 (l1)', python: 'Python 9.9.9' });
    expect(ids.tool.body.candidate.id).not.toBe(base.body.candidate.id);
  });
  it('UVE:089 test discovery configuration and fixture metadata are captured', () => {
    expect(base.c.discovery.config['vitest.config.js'].sha256).toBe(sha('export default {};\n'));
    expect(ids.config.c.discovery.config['vitest.config.js'].sha256).toBe(sha('export default { test: {} };\n'));
    expect(base.c.discovery.fixtureFiles).toBe(1);
    expect(ids.fixture.c.discovery.fixtures).not.toBe(base.c.discovery.fixtures);
  });
});
