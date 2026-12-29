import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildCodeIndex, extractSymbols, fusionHashVectorize, importTargetResolver, triageBug,
} from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { hashVectorize } from '../../src/core/codeintel/vectorProvider.js';

const repo = fileURLToPath(new URL('../../', import.meta.url));
let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-x3-changed-'));
  write('package.json', '{"name":"x","scripts":{"test":"vitest"}}');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

function write(file, text) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}
function node(script, ...args) {
  const run = spawnSync(process.execPath, [path.join(repo, script), '--root', root, ...args], {
    cwd: root, encoding: 'utf8', timeout: 30000, env: { ...process.env, HOME: root, USERPROFILE: root },
  });
  expect(run.status, run.stderr).toBe(0);
  return run.stdout;
}
const symbols = () => fs.readFileSync(path.join(root, '.cache/index/symbols.json'), 'utf8');

describe('a comma in a file name given to --changed', () => {
  it.each(['template_project/.claude/ukit/index/refresh-index.mjs', 'scripts/index/refresh-index.mjs'])('%s', (script) => {
    write('src/plain.js', 'export function plainOne() { return 1; }\n');
    write('src/a,b.js', 'export function commaOne() { return 1; }\n');
    write('src/x,y.js', 'export function goneOne() { return 1; }\n');
    node(script, '--force');
    expect(symbols()).toContain('goneOne');
    write('src/plain.js', 'export function plainTwo() { return 1; }\n');
    write('src/a,b.js', 'export function commaTwo() { return 1; }\n');
    fs.rmSync(path.join(root, 'src/x,y.js'));
    node(script, '--changed', 'src/plain.js,src/a,b.js, src/x,y.js');
    const after = symbols();
    expect(after).toContain('plainTwo');
    expect(after).toContain('commaTwo');
    expect(after).not.toContain('goneOne');
  });

  it('impact-context names who imports the file', () => {
    write('src/a,b.js', 'export function commaOne() { return 1; }\n');
    write('src/uses.js', "import { commaOne } from './a,b.js';\nexport function use() { return commaOne(); }\n");
    node('template_project/.claude/ukit/index/refresh-index.mjs', '--force');
    expect(node('template_project/.claude/ukit/index/impact-context.mjs', '--changed', 'src/a,b.js')).toContain('Importers: src/uses.js');
  });
});

describe('triage picks a test of the file in the error', () => {
  const cart = "import { cart } from '../src/Cart.js';\nit('x', () => cart());\n";
  it.each([
    ['a test that imports it', { 'tests/checkoutFlow.test.js': cart }, 'tests/checkoutFlow.test.js'],
    ['its own test first', { 'tests/checkoutFlow.test.js': cart, 'tests/Cart.test.js': cart }, 'tests/Cart.test.js'],
    ['a source file that imports it is no test', { 'src/page.js': "import { cart } from './Cart.js';\nexport function page() { return cart(); }\n" }, 'tests/total.test.js'],
    ['no test touches it', {}, 'tests/total.test.js'],
  ])('%s', async (_name, files, want) => {
    write('src/Cart.js', 'export function cart() { return null.x; }\n');
    write('src/total.js', 'export function total() { return 1; }\n');
    write('tests/total.test.js', "import { total } from '../src/total.js';\nit('x', () => total());\n");
    for (const [file, text] of Object.entries(files)) write(file, text);
    await buildCodeIndex({ rootDir: root });
    const { recommendedTestCommand } = await triageBug({ rootDir: root, signature: 'TypeError in cart at src/Cart.js:1:35 total' });
    expect(recommendedTestCommand.split(' ').at(-1)).toBe(want);
  });
});

describe('tsconfig aliases', () => {
  const resolver = (files, imports) => {
    for (const file of files) if (!fs.existsSync(path.join(root, file))) write(file, '');
    return importTargetResolver({ rootDir: root, imports, fileSet: new Set(files) });
  };

  it('apply to JavaScript and TypeScript importers only', async () => {
    write('tsconfig.json', '{"compilerOptions":{"baseUrl":"src"}}');
    const resolve = await resolver(['tsconfig.json', 'src/json.ts', 'src/config.ts', 'src/app.ts', 'src/App.vue', 'scripts/run.py', 'cmd/main.go'], [
      { from: 'src/app.ts', to: 'config' }, { from: 'scripts/run.py', to: 'json' },
    ]);
    expect(resolve('src/app.ts', 'config')).toBe('src/config.ts');
    expect(resolve('src/App.vue', 'config')).toBe('src/config.ts');
    expect(resolve('scripts/run.py', 'json')).toBeNull();
    expect(resolve('cmd/main.go', 'config')).toBeNull();
  });

  it('`@/x` is the file of the nearest package', async () => {
    const resolve = await resolver(['src/api.ts', 'src/only.ts', 'src/main.ts', 'web/tsconfig.json', 'web/src/api.ts', 'web/src/page.ts'], [
      { from: 'src/main.ts', to: '@/api' }, { from: 'web/src/page.ts', to: '@/api' },
    ]);
    expect(resolve('web/src/page.ts', '@/api')).toBe('web/src/api.ts');
    expect(resolve('src/main.ts', '@/api')).toBe('src/api.ts');
  });

  it('a rule in tsconfig wins over the nearest package', async () => {
    write('tsconfig.json', '{"compilerOptions":{"baseUrl":".","paths":{"@/*":["shared/*"]}}}');
    const resolve = await resolver(['tsconfig.json', 'shared/api.ts', 'web/package.json', 'web/src/api.ts', 'web/src/page.ts'], [{ from: 'web/src/page.ts', to: '@/api' }]);
    expect(resolve('web/src/page.ts', '@/api')).toBe('shared/api.ts');
  });
});

describe('Go type groups', () => {
  const names = (src) => extractSymbols('a.go', src).map((s) => s.name);
  it.each([
    ['on one line', 'package x\ntype ( A int; B int )\nfunc F() {}\n', ['A', 'B', 'F']],
    ['a bracket in a struct tag', 'package x\ntype (\n\tA struct {\n\t\tN string `re:"(["`\n\t}\n\tB int\n)\n\nfunc F() {}\ntype C struct{}\n', ['A', 'B', 'C', 'F']],
    ['a group that is never closed', 'package x\ntype (\n\tA int\nfunc F() {}\n', ['A', 'F']],
  ])('%s', (_name, src, want) => expect(names(src).sort()).toEqual(want));
});

it('both copies of the text vector give the same numbers', () => {
  for (const text of ['total price', 'tính tổng đơn hàng', 'tính tổng'.normalize('NFD'), 'snake_case $x', '']) {
    expect(fusionHashVectorize(text)).toEqual(hashVectorize(text));
  }
});
