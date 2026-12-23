import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildCodeIndex } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { extractPolyglotImports, resolvePolyglotImports } from '../../template_project/.claude/ukit/index/lib/polyglot-imports.mjs';
import { buildPlan, loadIndex, recordEnvironment } from '../../template_project/.claude/ukit/index/uve.mjs';
import { nativeProvesAll } from '../helpers/uveFixture.mjs';

const FIX = path.resolve('tests/fixtures');
const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

function copyFixture(name) {
  const root = fs.mkdtempSync(path.join(process.env.UKIT_TEST_TMPDIR || os.tmpdir(), 'polyglot-'));
  roots.push(root);
  fs.cpSync(path.join(FIX, name), root, { recursive: true });
  return root;
}
const edgesOf = (root) => JSON.parse(fs.readFileSync(path.join(root, '.cache/index/imports.json'), 'utf8')).items;
function listFiles(root, re, dir = '', out = []) {
  for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (e.name === '.cache' || e.name === '.ukit') continue;
    const rel = dir ? `${dir}/${e.name}` : e.name;
    if (e.isDirectory()) listFiles(root, re, rel, out); else if (re.test(rel)) out.push(rel);
  }
  return out.sort();
}

describe('polyglot import extraction (unit)', () => {
  it('python: import, from-import, relative, submodule candidates', () => {
    const e = extractPolyglotImports('a/b.py', 'import os, x.y as z\nfrom .m import n, o\nfrom ..p import (q,\n r)\n"""\nimport nope\n"""\n');
    const raws = e.map((x) => x.raw);
    expect(raws).toEqual(expect.arrayContaining(['os', 'x.y', '.m', '.m.n', '..p', '..p.q', '..p.r']));
    expect(raws).not.toContain('nope');
  });
  it('rust: mod decl, use crate, brace groups, comments ignored', () => {
    const e = extractPolyglotImports('src/lib.rs', 'mod foo;\npub mod bar;\n// mod ghost;\nuse crate::a::{b, c::d, self};\nuse std::fmt;\n');
    const k = e.map((x) => `${x.kind}:${x.raw}`);
    expect(k).toEqual(expect.arrayContaining(['rs-mod:foo', 'rs-mod:bar', 'rs-use:crate::a::b', 'rs-use:crate::a::c::d', 'rs-use:crate::a', 'rs-use:std::fmt']));
    expect(k).not.toContain('rs-mod:ghost');
  });
  it('resolution: pkg/__init__.py, module.py and uncertain local misses', () => {
    const files = new Set(['pkg/__init__.py', 'pkg/m.py', 'app.py']);
    const edges = [
      ...extractPolyglotImports('app.py', 'import pkg\nfrom pkg.m import z\nimport pkg.gone\nimport requests\n'),
    ];
    const r = resolvePolyglotImports(edges, files);
    const to = r.map((x) => x.to + (x.uncertain ? '!' : ''));
    expect(to).toEqual(expect.arrayContaining(['./pkg/__init__.py', './pkg/m.py', 'requests']));
    expect(r.some((x) => x.uncertain && x.raw === 'pkg.gone')).toBe(true);
    expect(r.every((x) => !(x.raw === 'requests') || !x.uncertain)).toBe(true);
  });
  it('rust: mod foo; resolves foo.rs or foo/mod.rs; missing is uncertain', () => {
    const files = new Set(['src/lib.rs', 'src/foo.rs', 'src/bar/mod.rs']);
    const r = resolvePolyglotImports(extractPolyglotImports('src/lib.rs', 'mod foo;\nmod bar;\nmod nope;\n'), files);
    expect(r.filter((x) => !x.uncertain).map((x) => x.to).sort()).toEqual(['./bar/mod.rs', './foo.rs']);
    expect(r.find((x) => x.raw === 'nope').uncertain).toBe(true);
  });
});

async function planFor(name, change, tests) {
  const root = copyFixture(name);
  await buildCodeIndex({ rootDir: root }); recordEnvironment(root, listFiles(root, tests)); // the passing run the native answer speaks of
  fs.writeFileSync(path.join(root, change.file), fs.readFileSync(path.join(root, change.file), 'utf8') + change.append);
  await buildCodeIndex({ rootDir: root });
  const universeList = listFiles(root, tests);
  const idx = loadIndex(root);
  expect(idx.ok).toBe(true);
  const plan = buildPlan({ root, universe: universeList, changed: [change.file], index: idx, lastEnv: null, impact: nativeProvesAll(universeList) });
  const status = Object.fromEntries(Object.entries(plan.files).map(([k, v]) => [k, v.status]));
  return { root, plan, status, universeList };
}

describe('polyglot index + UVE plan (integration)', () => {
  it('python fixture: imports.json edges resolve to .py / __init__.py and externals/uncertain stay marked', async () => {
    const root = copyFixture('polyglot-py');
    await buildCodeIndex({ rootDir: root });
    const items = edgesOf(root);
    const has = (from, to) => items.some((e) => e.from === from && e.to === to && !e.uncertain);
    expect(has('pkg/core.py', './util.py')).toBe(true);
    expect(has('pkg/helpers/__init__.py', '../util.py')).toBe(true);
    expect(has('tests/test_core.py', '../pkg/core.py')).toBe(true);
    expect(has('tests/test_core.py', '../pkg/helpers/__init__.py')).toBe(true);
    expect(has('tests/test_util.py', '../pkg/util.py')).toBe(true);
    expect(items.some((e) => e.from === 'tests/test_core.py' && e.raw === 'missing_local_pkg_x' && !e.uncertain)).toBe(true);
    expect(items.some((e) => e.from === 'tests/test_core.py' && e.to === 'json' && e.kind === 'py-import')).toBe(true);
  });
  it('python: seeded change selects dependents, not everything (0 false negatives)', async () => {
    const { status } = await planFor('polyglot-py', { file: 'pkg/util.py', append: 'VALUE2 = 2\n' }, /^tests\/test_.*\.py$/);
    expect(status['tests/test_core.py']).toBe('required');
    expect(status['tests/test_util.py']).toBe('required');
    expect(status['tests/test_other.py']).toBe('unaffected');
    expect(Object.values(status).filter((s) => s === 'required').length).toBeLessThan(Object.keys(status).length);
  });
  it('python: an unresolvable local import is uncertain and forces its file required', async () => {
    const root = copyFixture('polyglot-py');
    fs.appendFileSync(path.join(root, 'tests/test_other.py'), 'from pkg import vanished_mod\nimport pkg.vanished_mod\n');
    await buildCodeIndex({ rootDir: root });
    const items = edgesOf(root);
    expect(items.some((e) => e.from === 'tests/test_other.py' && e.uncertain === true && e.raw === 'pkg.vanished_mod')).toBe(true);
    recordEnvironment(root, listFiles(root, /^tests\/test_.*\.py$/));
    fs.appendFileSync(path.join(root, 'other.py'), 'X = 1\n');
    await buildCodeIndex({ rootDir: root });
    const uni = listFiles(root, /^tests\/test_.*\.py$/);
    const plan = buildPlan({ root, universe: uni, changed: ['other.py'], index: loadIndex(root), lastEnv: null, impact: nativeProvesAll(uni) });
    expect(plan.files['tests/test_other.py'].status).toBe('required');
    expect(plan.files['tests/test_util.py'].status).toBe('unaffected');
  });
  it('rust fixture: mod / use crate / workspace-crate edges resolve to files', async () => {
    const root = copyFixture('polyglot-rs');
    await buildCodeIndex({ rootDir: root });
    const items = edgesOf(root);
    const has = (from, to) => items.some((e) => e.from === from && e.to === to && !e.uncertain);
    expect(has('crates/alpha/src/lib.rs', './inner.rs')).toBe(true);
    expect(has('crates/beta/src/lib.rs', './deep.rs')).toBe(true);
    expect(has('crates/gamma/src/lib.rs', './local.rs')).toBe(true);
    expect(has('crates/alpha/tests/alpha_it.rs', '../src/inner.rs')).toBe(true);
    expect(has('crates/gamma/src/lib.rs', '../../alpha/src/inner.rs')).toBe(true);
  });
  it('rust: seeded change in one crate selects its dependents, not the independent crate (0 false negatives)', async () => {
    const { status } = await planFor('polyglot-rs', { file: 'crates/alpha/src/inner.rs', append: 'pub fn f2() {}\n' }, /^crates\/[^/]+\/tests\/.*\.rs$/);
    expect(status['crates/alpha/tests/alpha_it.rs']).toBe('required');
    expect(status['crates/gamma/tests/gamma_it.rs']).toBe('required');
    expect(status['crates/beta/tests/beta_it.rs']).toBe('unaffected');
  });
});
