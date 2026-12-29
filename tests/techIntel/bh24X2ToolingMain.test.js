import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { diffInventory } from '../../src/core/techIntel/evidence.js';
import { leanRecon } from '../../src/core/techIntel/lean.js';

const made = [];
afterEach(async () => { for (const d of made.splice(0)) await fs.rm(d, { recursive: true, force: true }); });

async function recon(files) {
  const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-main-')));
  made.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), content);
  }
  return leanRecon({ real: dir, kind: 'directory', trustedDirs: [] });
}

const cjs = (names) => `module.exports = { ${names} };`;
const esm = (names) => `const keep = 1, gone = 2;\nexport { ${names} };`;

describe('main file of a package', () => {
  it.each([
    ['no main', {}, 'index.js', cjs],
    ['main "./"', { main: './' }, 'index.js', cjs],
    ['a folder main', { main: './lib' }, 'lib/index.js', cjs],
    ['a main without extension', { main: 'lib/api' }, 'lib/api.js', cjs],
    ['an exports string', { exports: './dist/api.js' }, 'dist/api.js', cjs],
    ['exports conditions', { exports: { '.': { types: './t.d.ts', require: './dist/c.cjs' } } }, 'dist/c.cjs', cjs],
    ['an export list', { main: 'index.mjs' }, 'index.mjs', esm],
  ])('reports a removed export with %s', async (_label, pkg, file, source) => {
    const json = JSON.stringify({ name: 'p', ...pkg });
    const before = await recon({ 'package.json': json, [file]: source('keep, gone') });
    const after = await recon({ 'package.json': json, [file]: source('keep') });
    expect(diffInventory(before, after).removed).toEqual(['export:gone']);
  });

  it.each([
    ['a re-export', { 'package.json': '{}', 'index.js': "module.exports = require('./impl');" }, 're-exports'],
    ['a main that is not there', { 'package.json': '{"main":"dist/x.js"}', 'a.js': '' }, 'main file not found'],
  ])('says the names are unread for %s', async (_label, files, note) => {
    const result = await recon(files);
    expect(result.inventory.capped).toContain('export');
    expect(result.unknowns.join(' ')).toContain(note);
  });

  it.each([
    ['a TypeScript source beside it', { '.': { source: './src/index.ts', default: './index.js' } }],
    ['a versioned types condition', { '.': { 'types@>=4.2': './i.d.ts', default: './index.js' } }],
    ['a style condition', { '.': { style: './i.css', default: './index.js' } }],
    ['an unshipped development build', { '.': { development: './dev.js', default: './index.js' } }],
    ['a fallback array', { '.': ['./other.js', './index.js'] }],
    ['only subpaths', { './sub': './index.js' }],
    ['only a pattern', { './*': './*' }],
    ['nothing', {}],
    ['false', false],
  ])('reports a removed export when exports has %s', async (_label, exports) => {
    const json = JSON.stringify({ name: 'p', main: './index.js', exports });
    const files = (names) => ({ 'package.json': json, 'index.js': cjs(names), 'src/index.ts': 'export const z = 1;', 'i.d.ts': '', 'i.css': '' });
    const before = await recon(files('keep, gone'));
    const after = await recon(files('keep'));
    expect(diffInventory(before, after).removed).toContain('export:gone');
  });

  it.each([
    ['exports without "." and no main', { 'package.json': '{"exports":{"./sub":"./a.js"}}', 'a.js': '' }, 'no "." entry'],
    ['exports that reach no JavaScript', { 'package.json': '{"exports":{".":"./i.css"}}', 'i.css': '' }, 'main file not found'],
  ])('is never silent about %s', async (_label, files, note) => {
    const result = await recon(files);
    expect(result.inventory.capped).toContain('export');
    expect(result.unknowns.join(' ')).toContain(note);
  });

  it.each([
    ['a line comment', "// old: module.exports = require('./impl')"],
    ['a doc comment', "/**\n * module.exports = require('./impl')\n */"],
    ['a block comment', "/* export * from './impl' */"],
    ['a line comment after a brace and a division', "const r = {} / 2; // module.exports = require('./impl')"],
  ])('is not fooled by a re-export inside %s', async (_label, comment) => {
    const files = (names) => ({ 'package.json': '{}', 'index.js': `${comment}\n${cjs(names)}` });
    const before = await recon(files('keep, gone'));
    const after = await recon(files('keep'));
    expect(diffInventory(before, after).removed).toEqual(['export:gone']);
  });

  it.each([
    ['a glob string', "const g = 'src/**/*.js'; module.exports = require('./impl');"],
    ['a string with slashes', "const s = ' // '; module.exports = require('./impl');"],
    ['a template literal', 'const t = `/*`; module.exports = require("./impl");'],
    ['a regex', "const r = /\\/*$/; module.exports = require('./impl');"],
  ])('reads a re-export after %s as code', async (_label, source) => {
    const result = await recon({ 'package.json': '{}', 'index.js': source, 'impl.js': '' });
    expect(result.inventory.capped).toContain('export');
  });
});
