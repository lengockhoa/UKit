import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { runTopicCommand } from '../../src/core/memory/topicCommand.js';
import { buildTopicPage, findTopicFor, fingerprintDir, listModuleFiles, loadTopicDocs, refreshTopics, TOPIC_PAGE_MAX_BYTES, topicRel } from '../../src/core/memory/topicPages.js';

let root;
const put = async (rel, text) => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), text);
};
const page = () => fs.readFile(path.join(root, topicRel('src/billing')), 'utf8');

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'topiccmd-'));
  await put('src/billing/invoice.js', '// invoice.js - builds invoices.\nexport function buildInvoice() {}\n');
  await put('src/billing/tax.js', 'export function computeTax() {}\n');
  await put('docs/MEMORY.md', '- Rounding happens in src/billing/tax.js and nowhere else in the codebase today.\n');
  await put('.cache/index/edit-graph.json', JSON.stringify({ files: { 'src/billing/invoice.js': { t: ['tests/b.test.js'], i: ['src/app.js'] } } }));
  await put('.cache/index/symbols.json', JSON.stringify({ items: [
    { name: 'buildInvoice', filePath: 'src/billing/invoice.js', signature: 'export function buildInvoice()' },
  ] }));
});
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe('runTopicCommand', () => {
  it('build writes the page with the memory note that names the module; list reports current', async () => {
    const res = await runTopicCommand(root, ['build', 'src/billing']);
    expect(res).toMatchObject({ ok: true });
    expect(res.output).toContain('topic built: docs/memory/topics/src-billing.md (2 files');
    expect(await page()).toContain('[docs/MEMORY.md:1] Rounding happens in src/billing/tax.js');
    expect((await runTopicCommand(root, ['list'])).output).toMatch(/src\/billing\s+current/);
    expect(JSON.parse((await runTopicCommand(root, ['list', '--json'])).output)[0]).toMatchObject({ dir: 'src/billing', stale: false, filled: false });
  });

  it('list says so when there are no pages', async () => {
    expect((await runTopicCommand(root, ['list'])).output).toContain('no topic pages');
  });

  it('show labels a stale page and a missing directory, and omits the label when current', async () => {
    await runTopicCommand(root, ['build', 'src/billing']);
    expect((await runTopicCommand(root, ['show', 'src/billing'])).output).not.toContain('STALE');
    await put('src/billing/tax.js', 'export function computeTax() { return 1; }\n');
    const stale = await runTopicCommand(root, ['show', 'src/billing']);
    expect(stale.ok).toBe(true);
    expect(stale.output).toMatch(/^\[UKit\] STALE: the directory changed/);
    expect((await runTopicCommand(root, ['list'])).output).toContain('STALE');
    await fs.rm(path.join(root, 'src/billing'), { recursive: true });
    const gone = await runTopicCommand(root, ['show', 'src/billing']);
    expect(gone.output).toMatch(/STALE: the described directory no longer exists/);
    expect((await runTopicCommand(root, ['list'])).output).toContain('MISSING-DIR');
  });

  it('show without a page, or with no argument, is a failure with a usable message', async () => {
    expect(await runTopicCommand(root, ['show', 'src/billing'])).toMatchObject({ ok: false });
    expect((await runTopicCommand(root, ['show'])).output).toContain('Usage');
    expect((await runTopicCommand(root, [])).ok).toBe(false);
  });

  it('a rebuild keeps the agent block and refreshes the fingerprint', async () => {
    await runTopicCommand(root, ['build', 'src/billing']);
    const abs = path.join(root, topicRel('src/billing'));
    await fs.writeFile(abs, (await page()).replace(/(agent-start -->\n)[^\n]*/, '$1Discounts apply before tax (src/billing/tax.js).'));
    await put('src/billing/tax.js', 'export function computeTax() { return 2; }\n');
    expect((await runTopicCommand(root, ['list'])).output).toContain('STALE');
    await runTopicCommand(root, ['build', 'src/billing']);
    expect(await page()).toContain('Discounts apply before tax (src/billing/tax.js).');
    const listed = (await runTopicCommand(root, ['list'])).output;
    expect(listed).toContain('current');
    expect(listed).toContain('agent-notes');
  });

  it('build rejects unsafe and missing directories without writing', async () => {
    const bad = await runTopicCommand(root, ['build', '../outside', '/abs', 'src/nothing']);
    expect(bad.ok).toBe(false);
    expect(bad.output.match(/rejected|not built/g)).toHaveLength(3);
    await expect(fs.stat(path.join(root, 'docs/memory/topics'))).rejects.toThrow();
    expect((await runTopicCommand(root, ['build'])).output).toContain('Usage');
  });

  it('check: clean page passes, stale is a warning, a planted secret fails with ok=false', async () => {
    await runTopicCommand(root, ['build', 'src/billing']);
    expect(await runTopicCommand(root, ['check'])).toMatchObject({ ok: true });
    await put('src/billing/tax.js', 'export {};\n');
    const warned = await runTopicCommand(root, ['check']);
    expect(warned.ok).toBe(true);
    expect(warned.output).toContain('topic-stale');
    const abs = path.join(root, topicRel('src/billing'));
    const key = ['sk', 'ant', 'api03', 'A'.repeat(40)].join('-');
    await fs.writeFile(abs, (await page()).replace(/(agent-start -->\n)[^\n]*/, `$1${key}`));
    const failed = await runTopicCommand(root, ['check', '--json']);
    expect(failed.ok).toBe(false);
    expect(JSON.parse(failed.output).violations.map((v) => v.code)).toContain('secret-detected');
  });

  it('unknown action prints usage', async () => {
    expect(await runTopicCommand(root, ['frobnicate'])).toMatchObject({ ok: false });
  });
});

describe('refreshTopics (index refresh remedy)', () => {
  it('rebuilds only stale pages, keeps agent block and cited notes, never creates pages', async () => {
    expect(await refreshTopics(root)).toEqual({ rebuilt: [], failed: [] });
    await expect(fs.stat(path.join(root, 'docs/memory/topics'))).rejects.toThrow();
    await runTopicCommand(root, ['build', 'src/billing']);
    expect((await refreshTopics(root)).rebuilt).toEqual([]);
    const abs = path.join(root, topicRel('src/billing'));
    await fs.writeFile(abs, (await page()).replace(/(agent-start -->\n)[^\n]*/, '$1Keep invoices immutable (src/billing/invoice.js).'));
    await put('src/billing/tax.js', 'export function computeTax() { return 3; }\n');
    expect((await refreshTopics(root)).rebuilt).toEqual([topicRel('src/billing')]);
    const text = await page();
    expect(text).toContain('Keep invoices immutable');
    expect(text).toContain('[docs/MEMORY.md:1] Rounding happens in src/billing/tax.js');
    expect((await runTopicCommand(root, ['list'])).output).toContain('current');
  });
});

describe('memory.topics config validation', () => {
  it('accepts booleans and absence; rejects a string on each key and a non-object', () => {
    const cfg = (topics) => { const c = buildDefaultRuntimeConfig(); if (topics === undefined) delete c.memory.topics; else c.memory.topics = topics; return validateRuntimeConfig(c); };
    expect(cfg(undefined).valid).toBe(true);
    expect(cfg({ recall: false, hint: true }).valid).toBe(true);
    expect(buildDefaultRuntimeConfig().memory.topics).toEqual({ recall: true, hint: true });
    expect(cfg({ recall: 'false' }).errors).toContain('memory.topics.recall must be boolean.');
    expect(cfg({ hint: 'no' }).errors).toContain('memory.topics.hint must be boolean.');
    expect(cfg('on').errors).toContain('memory.topics must be an object.');
  });
});

describe('symlink safety', () => {
  const link = async (target, at) => {
    await fs.mkdir(path.dirname(at), { recursive: true });
    try { await fs.symlink(target, at); return true; } catch { return false; }
  };

  it('a symlinked page is never written through (build and refreshTopics) and is not read', async () => {
    const outside = path.join(root, '..', `outside-${path.basename(root)}.txt`);
    try {
      await runTopicCommand(root, ['build', 'src/billing']);
      const abs = path.join(root, topicRel('src/billing'));
      const stale = await fs.readFile(abs, 'utf8');
      await fs.rm(abs);
      await fs.writeFile(outside, stale); // a stale-looking page behind the link
      if (!(await link(outside, abs))) return;
      await put('src/billing/tax.js', 'export function computeTax() { return 9; }\n');
      const before = await fs.readFile(outside, 'utf8');
      const res = await runTopicCommand(root, ['build', 'src/billing']);
      expect(res.ok).toBe(false);
      expect(res.output).toContain('Refusing to write');
      expect(await refreshTopics(root)).toEqual({ rebuilt: [], failed: [] });
      expect(await fs.readFile(outside, 'utf8')).toBe(before);
      expect((await runTopicCommand(root, ['list'])).output).not.toContain('src-billing');
      expect(await loadTopicDocs(root)).toEqual([]);
      expect(await findTopicFor(root, 'src/billing/tax.js')).toBeNull();
    } finally { await fs.rm(outside, { force: true }); }
  });

  it('a symlinked topics directory is refused for build and refresh', async () => {
    const elsewhere = await fs.mkdtemp(path.join(os.tmpdir(), 'topicout-'));
    try {
      if (!(await link(elsewhere, path.join(root, 'docs/memory')))) return;
      const res = await runTopicCommand(root, ['build', 'src/billing']);
      expect(res.ok).toBe(false);
      expect(res.output).toContain('Refusing to write');
      expect(await fs.readdir(elsewhere)).toEqual([]);
      expect((await refreshTopics(root)).rebuilt).toEqual([]);
    } finally { await fs.rm(elsewhere, { recursive: true, force: true }); }
  });

  it('a symlinked module dir is refused and symlinked entries are not followed', async () => {
    const elsewhere = await fs.mkdtemp(path.join(os.tmpdir(), 'topicmod-'));
    try {
      await fs.writeFile(path.join(elsewhere, 'leak.js'), '// leaked header\nexport const leak = 1;\n');
      if (!(await link(elsewhere, path.join(root, 'src/linked')))) return;
      const res = await runTopicCommand(root, ['build', 'src/linked']);
      expect(res.ok).toBe(false);
      expect(res.output).toContain('symlink');
      expect((await fingerprintDir(root, 'src/linked')).exists).toBe(false);
      await link(elsewhere, path.join(root, 'src/billing/inner'));
      await link(path.join(elsewhere, 'leak.js'), path.join(root, 'src/billing/leaklink.js'));
      const { files } = await listModuleFiles(root, 'src/billing');
      expect(files).toEqual(['src/billing/invoice.js', 'src/billing/tax.js']);
    } finally { await fs.rm(elsewhere, { recursive: true, force: true }); }
  });

  it('findTopicFor reads only the header of a normal page', async () => {
    await runTopicCommand(root, ['build', 'src/billing']);
    expect(await findTopicFor(root, 'src/billing/tax.js')).toMatchObject({ dir: 'src/billing', stale: false });
    expect(await findTopicFor(root, 'src/billing/tax.js', { checkStale: false })).toMatchObject({ dir: 'src/billing', stale: null });
  });
});

describe('page size trim', () => {
  it('a module with many files and many notes still builds under the byte cap, and keeps the agent block and header', async () => {
    for (let i = 0; i < 60; i += 1) {
      await put(`src/big/mod${i}.js`, `// module ${i} does a long-winded thing with many words ${'lorem ipsum dolor '.repeat(8)}\nexport function fn${i}A() {}\nexport function fn${i}B() {}\nexport function fn${i}C() {}\n`);
    }
    const symbols = [];
    const files = {};
    for (let i = 0; i < 60; i += 1) {
      for (const k of ['A', 'B', 'C']) symbols.push({ name: `fn${i}${k}`, filePath: `src/big/mod${i}.js`, signature: `export function fn${i}${k}()` });
      files[`src/big/mod${i}.js`] = { t: [`tests/big/mod${i}.test.js`], i: [`src/app${i}.js`, `src/other${i}.js`] };
    }
    await put('.cache/index/symbols.json', JSON.stringify({ items: symbols }));
    await put('.cache/index/edit-graph.json', JSON.stringify({ files }));
    const notes = Array.from({ length: 30 }, (_, i) => ({ ref: `docs/MEMORY.md:${i + 1}`, text: `Note ${i} about src/big/mod${i}.js ${'detail '.repeat(40)}` }));
    const built = await buildTopicPage({ root, dir: 'src/big', notes, now: 0 });
    expect(built.bytes).toBeLessThanOrEqual(TOPIC_PAGE_MAX_BYTES);
    expect(built.text).toMatch(/<!-- ukit-topic dir=src\/big fingerprint=[0-9a-f]{40} files=60 -->/);
    expect(built.text).toContain('<!-- ukit-topic:agent-end -->');
    expect(built.text).toContain('## Evidence');
  });
});
