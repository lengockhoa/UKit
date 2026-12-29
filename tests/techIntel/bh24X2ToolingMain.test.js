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
});
