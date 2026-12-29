import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { diffInventory } from '../../src/core/techIntel/evidence.js';
import { leanRecon } from '../../src/core/techIntel/lean.js';
import { runTechIntel } from '../../src/core/techIntel/run.js';

const made = [];
afterEach(async () => { for (const d of made.splice(0)) await fs.rm(d, { recursive: true, force: true }); });

async function world() {
  const tmp = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-cmp-')));
  made.push(tmp);
  const proj = path.join(tmp, 'proj');
  const home = path.join(tmp, 'home');
  await fs.mkdir(home, { recursive: true });
  const put = async (rel, content) => {
    await fs.mkdir(path.dirname(path.join(proj, rel)), { recursive: true });
    await fs.writeFile(path.join(proj, rel), content);
  };
  return { proj, home, put };
}

const recon = (real, kind) => leanRecon({ real, kind, trustedDirs: [] });

describe('techIntel compare', () => {
  it('does not report a present file as removed in a listing over 500 files', async () => {
    const { proj, put } = await world();
    for (const dir of ['one', 'two']) {
      for (let i = 0; i < 510; i += 1) await put(`${dir}/m${String(i).padStart(4, '0')}.txt`, 'x');
    }
    await put('two/a.txt', 'new');
    const diff = diffInventory(await recon(path.join(proj, 'one'), 'directory'), await recon(path.join(proj, 'two'), 'directory'));
    expect(diff.added).toEqual(['file:a.txt']);
    expect(diff.removed).toEqual([]);
  });

  it('draws no file absence from a capped listing', () => {
    const a = { inventory: { files: ['keep', 'last'] } };
    const b = { inventory: { files: ['keep', 'new'], capped: ['file'] } };
    expect(diffInventory(a, b)).toMatchObject({ added: ['file:new'], removed: [] });
    expect(diffInventory(b, a)).toMatchObject({ added: [], removed: ['file:new'] });
  });

  it('keeps every dependency and export of a large package in the diff', async () => {
    const { proj, put } = await world();
    const pkg = (names) => JSON.stringify({ name: 'x', main: 'index.js', dependencies: Object.fromEntries(names.map((n) => [n, '1'])) });
    const code = (names) => `module.exports = { ${names.join(', ')} };`;
    const names = Array.from({ length: 260 }, (_, i) => `n${String(i).padStart(3, '0')}`);
    for (const [dir, list] of [['one', names], ['two', ['a_new', ...names]]]) {
      await put(`${dir}/package.json`, pkg(list));
      await put(`${dir}/index.js`, code(list));
    }
    const diff = diffInventory(await recon(path.join(proj, 'one'), 'directory'), await recon(path.join(proj, 'two'), 'directory'));
    expect(diff.added).toEqual(['dep:a_new@1', 'export:a_new']);
    expect(diff.removed).toEqual([]);
  });

  it('keeps the limitations of the second target', async () => {
    const { proj, home, put } = await world();
    await put('dist/index.js', 'exports.a=1');
    await put('dist/package.json', '{"name":"x","dependencies":{"left":"1"}}');
    await put('dist2/index.js', 'exports.a=1');
    await put('dist2/package.json', '{broken');
    const r = await runTechIntel({ projectRoot: proj, homeDir: home, op: 'compare', targets: ['dist', 'dist2'], gap: 'g', config: { timeoutMs: 8000 } });
    expect(r.status).toBe('completed');
    expect(r.envelope.limitations).toContain('compare target: package.json unreadable or invalid JSON');
  });

  it('does not call a symlink entry of an asar unsafe', async () => {
    const { proj, put } = await world();
    const json = JSON.stringify({ files: { 'index.js': { size: 1, offset: '0' }, '.bin': { files: { tool: { link: 'index.js' } } } } });
    const length = Buffer.byteLength(json);
    const pad = (4 - (length % 4)) % 4;
    const head = Buffer.alloc(16);
    head.writeUInt32LE(4, 0);
    head.writeUInt32LE(length + pad + 8, 4);
    head.writeUInt32LE(length + pad + 4, 8);
    head.writeUInt32LE(length, 12);
    await put('app.asar', Buffer.concat([head, Buffer.from(json), Buffer.alloc(pad), Buffer.from('1')]));
    const r = await recon(path.join(proj, 'app.asar'), 'file');
    expect(r.targetType).toBe('asar');
    expect(r.unknowns).toEqual([]);
  });

  it('runs recon on the project root, whose storage the run itself writes into', async () => {
    const { proj, home, put } = await world();
    await put('index.js', 'exports.a = 1\n');
    const run = () => runTechIntel({ projectRoot: proj, homeDir: home, op: 'recon', target: '.', gap: 'g', forceStatic: true, config: { timeoutMs: 8000 } });
    const first = await run();
    const second = await run();
    expect([first.status, second.status, second.cacheHit]).toEqual(['completed', 'completed', true]);
    expect(first.envelope.sections.find((s) => s.name === 'files').lines).toEqual(['1 files, 1 JS', 'index.js (14)']);
  });
});

describe('techIntel compare with a part that was not read', () => {
  it('holds back only the files under a folder deeper than the depth limit', async () => {
    const { proj, put } = await world();
    const deep = Array.from({ length: 17 }, (_, i) => `d${i}`).join('/');
    await put('one/gone.js', '');
    await put(`one/${deep}/hidden.js`, '');
    await put('two/fresh.js', '');
    await put(`two/${deep}/hidden.js`, '');
    const two = await recon(path.join(proj, 'two'), 'directory');
    const diff = diffInventory(await recon(path.join(proj, 'one'), 'directory'), two);
    expect(diff.added).toEqual(['file:fresh.js']);
    expect(diff.removed).toEqual(['file:gone.js']);
    expect(two.unknowns.join(' ')).toContain('deeper than 14 levels');
  });

  it('keeps comparing the files outside an unread path', () => {
    const a = { inventory: { files: ['lock/x', 'lockfile', 'gone'] } };
    const b = { inventory: { files: [], unread: ['lock'] } };
    expect(diffInventory(a, b).removed.sort()).toEqual(['file:gone', 'file:lockfile']);
  });

  it('reads the export names of a module.exports object longer than 4000 characters', async () => {
    const { proj, put } = await world();
    const names = Array.from({ length: 600 }, (_, i) => `exported${i}`);
    for (const d of ['one', 'two']) await put(`${d}/package.json`, '{"name":"x","main":"index.js"}');
    await put('one/index.js', `module.exports = { ${[...names, 'gone'].join(', ')} };`);
    await put('two/index.js', `module.exports = { ${names.join(', ')} };`);
    const diff = diffInventory(await recon(path.join(proj, 'one'), 'directory'), await recon(path.join(proj, 'two'), 'directory'));
    expect(diff.removed).toEqual(['export:gone']);
  });

  it('says why when an export object has no end', async () => {
    const { proj, put } = await world();
    await put('one/package.json', '{"name":"x","main":"index.js"}');
    await put('one/index.js', 'module.exports = { a,');
    const result = await recon(path.join(proj, 'one'), 'directory');
    expect(result.inventory.capped).toContain('export');
    expect(result.unknowns.join(' ')).toContain('no end');
  });

  it('reads the target again under --force', async () => {
    const { proj, home, put } = await world();
    await put('a.js', 'x');
    const run = (force) => runTechIntel({ projectRoot: proj, homeDir: home, op: 'recon', target: '.', gap: 'g', forceStatic: true, force, config: { timeoutMs: 8000 } });
    const results = [await run(false), await run(false), await run(true)];
    expect(results.map((r) => r.cacheHit)).toEqual([false, true, false]);
  });
});
