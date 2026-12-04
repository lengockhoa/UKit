import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  loadRegistry, classifyPath, matchGlob, suggestCoreCandidates, extractSignatures, countSuppressions, addedSuppressions,
} from '../../template_project/.claude/ukit/security/protect.mjs';
import { makeRepo, rm, wr, REGISTRY } from './_fixture.js';

let root;
afterEach(() => { if (root) rm(root); root = null; });

describe('registry + classify', () => {
  it('loads the registry and classifies by owner globs', () => {
    root = makeRepo();
    const reg = loadRegistry(root);
    expect(reg.protected).toEqual(['src/core/**']);
    expect(classifyPath('src/core/engine.js', reg, { root })).toBe('protected');
    expect(classifyPath('src/pricing/calc.js', reg, { root })).toBe('business-logic');
    expect(classifyPath('src/routes/user.js', reg, { root })).toBe('unprotected');
  });
  it('missing registry => everything uncertain (fail closed for writes)', () => {
    root = makeRepo({ registry: null });
    const reg = loadRegistry(root);
    expect(reg).toBeNull();
    expect(classifyPath('src/routes/user.js', reg, { root })).toBe('uncertain');
  });
  it('unlisted path is uncertain even with a registry', () => {
    root = makeRepo();
    expect(classifyPath('lib/misc.js', loadRegistry(root), { root })).toBe('uncertain');
  });
  it('corrupt or wrong-version registry is treated as missing', () => {
    root = makeRepo();
    wr(root, '.ukit/security/protected-core.json', '{"version":2}');
    expect(loadRegistry(root)).toBeNull();
    wr(root, '.ukit/security/protected-core.json', '{nope');
    expect(loadRegistry(root)).toBeNull();
  });
  it.each([
    ['db/migrations/001.sql'], ['prisma/schema.prisma'], ['package-lock.json'], ['yarn.lock'], ['package.json'],
    ['.github/workflows/ci.yml'], ['.gitleaksignore'], ['.trivyignore'], ['osv-scanner.toml'], ['tests/user.test.js'],
    ['vendor/lib/a.js'], ['src/routes/x.min.js'], ['../outside.js'], ['/etc/passwd'],
  ])('always protected regardless of the unprotected glob: %s', (rel) => {
    root = makeRepo();
    const reg = { ...REGISTRY, unprotected: ['**'] };
    expect(classifyPath(rel, reg, { root })).toBe('protected');
  });
  it('manifests/lockfiles unlock only with an explicit dep op; new test files only when listed', () => {
    root = makeRepo();
    const reg = loadRegistry(root);
    expect(classifyPath('package.json', reg, { root, depOps: [{ name: 'lodash' }] })).toBe('unprotected');
    expect(classifyPath('package.json', { ...reg, protected: [...(reg.protected || []), 'package.json'] }, { root, depOps: [{ name: 'lodash' }] })).toBe('protected');
    expect(classifyPath('tests/new.test.js', reg, { root, createTests: ['tests/new.test.js'] })).toBe('unprotected');
    expect(classifyPath('tests/new.test.js', reg, { root })).toBe('protected');
    expect(classifyPath('tests/user.test.js', reg, { root, createTests: ['tests/user.test.js'] })).toBe('protected');
  });
  it('symlink inside an unprotected dir pointing at a protected file is protected', () => {
    root = makeRepo();
    fs.symlinkSync(path.join(root, 'src/core/engine.js'), path.join(root, 'src/routes/link.js'));
    expect(classifyPath('src/routes/link.js', loadRegistry(root), { root })).toBe('protected');
  });
  it('symlink escaping the root is protected', () => {
    root = makeRepo();
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'sec-out-'));
    fs.symlinkSync(out, path.join(root, 'src/routes/esc'));
    expect(classifyPath('src/routes/esc/a.js', loadRegistry(root), { root })).toBe('protected');
    rm(out);
  });
});

describe('glob', () => {
  it.each([
    ['src/core/**', 'src/core/a/b.js', true], ['src/*.js', 'src/a/b.js', false], ['src/?.js', 'src/a.js', true],
    ['**/*.sql', 'a/b/c.sql', true], ['*.sql', 'x/y.sql', true], ['src/core', 'src/core/a.js', true], ['src/core', 'src/corex/a.js', false],
  ])('%s vs %s', (g, p, exp) => expect(matchGlob(g, p)).toBe(exp));
});

describe('suggestCoreCandidates', () => {
  it('suggests but never writes a registry', () => {
    root = makeRepo({ registry: null });
    wr(root, 'prisma/schema.prisma', 'x'); wr(root, 'src/billing/a.js', 'x');
    const c = suggestCoreCandidates(root);
    const paths = c.map((x) => x.path);
    expect(paths).toContain('src/core'); expect(paths).toContain('prisma/schema.prisma');
    expect(fs.existsSync(path.join(root, '.ukit/security/protected-core.json'))).toBe(false);
  });
});

describe('signatures + suppressions', () => {
  it('js: param change alters the signature set', () => {
    const a = extractSignatures('a.js', 'export function f(a, b) {}\nexport const g = (x) => x;\n');
    const b = extractSignatures('a.js', 'export function f(a) {}\nexport const g = (x) => x;\n');
    expect(a).not.toEqual(b);
    expect(extractSignatures('a.js', 'export function f(a,b){ return 1 }\nexport const g = (x) => 2;')).toEqual(a);
  });
  it('python/php/go/java extraction', () => {
    expect(extractSignatures('a.py', 'def f(a, b=1):\n  pass\nclass K(Base):\n  pass\n')).toEqual(['class K(Base)', 'def f(a,b=1)']);
    expect(extractSignatures('a.php', '<?php class E { public function s($a) {} private function p() {} }')).toContain('function s($a)');
    expect(extractSignatures('a.php', '<?php class E { private function p() {} }').some((s) => s.startsWith('function p'))).toBe(false);
    expect(extractSignatures('a.go', 'func Pay(a int) error {\n}\nfunc hidden() {}\n').length).toBe(1);
    expect(extractSignatures('A.java', 'public class A {\n  public int total(int a) { return a; }\n}\n').length).toBe(2);
  });
  it('detects suppression markers and only reports growth', () => {
    expect(Object.keys(countSuppressions('x // nosemgrep\ny # nosec\nz // gitleaks:allow\n/* NOSONAR */'))).toEqual(
      expect.arrayContaining(['nosemgrep', 'nosec', 'gitleaks:allow', 'NOSONAR']));
    expect(countSuppressions('// eslint-disable-next-line security/detect-eval-with-expression')['eslint-disable-security']).toBe(1);
    expect(addedSuppressions('a // nosemgrep', 'a // nosemgrep')).toEqual([]);
    expect(addedSuppressions('a', 'a // nosemgrep')).toEqual(['nosemgrep']);
  });
});
