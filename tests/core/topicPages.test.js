import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  buildTopicPage, checkTopics, findTopicFor, fingerprintDir, listTopics, loadTopicDocs,
  readTopicPage, refreshTopics, scrubTopicNotes, topicRel, topicsRecallEnabled, writeTopicPage,
} from '../../src/core/memory/topicPages.js';
import { rankDocs, loadMarkdownDocs } from '../../src/core/memory/recallEngine.js';
import { renderEditHint } from '../../template_project/.claude/ukit/runtime/memory-lanes.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let root;
const put = async (rel, text) => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), text);
};

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'topic-'));
  await put('src/billing/invoice.js', '// invoice.js - builds invoices for a customer.\nexport function buildInvoice() {}\n');
  await put('src/billing/tax.js', 'export function computeTax() {}\n');
  await put('tests/billing.test.js', 'x\n');
  await put('.cache/index/edit-graph.json', JSON.stringify({ files: {
    'src/billing/invoice.js': { m: [], t: ['tests/billing.test.js'], i: ['src/app.js', 'src/billing/tax.js'] },
    'src/billing/tax.js': { m: [{ p: 'dist/tax.js', k: 'declared' }], t: [], i: [] },
  } }));
  await put('.cache/index/symbols.json', JSON.stringify({ items: [
    { name: 'buildInvoice', type: 'function', filePath: 'src/billing/invoice.js', signature: 'export function buildInvoice()' },
    { name: 'computeTax', type: 'function', filePath: 'src/billing/tax.js', signature: 'export function computeTax()' },
  ] }));
});
afterEach(async () => {
  delete process.env.UKIT_MEMORY_TOPICS;
  await fs.rm(root, { recursive: true, force: true });
});

describe('topic pages', () => {
  it('builds a deterministic skeleton with fingerprint, evidence and entry/test edges', async () => {
    const notes = [{ ref: 'docs/MEMORY.md:3', text: 'Invoices round in src/billing/tax.js, never in the view.' }, { ref: 'docs/MEMORY.md:4', text: 'Unrelated note about src/other/x.js.' }];
    const a = await buildTopicPage({ root, dir: 'src/billing', notes, now: 0 });
    const b = await buildTopicPage({ root, dir: 'src/billing', notes, now: 0 });
    expect(a.text).toBe(b.text);
    expect(a.text).toMatch(/<!-- ukit-topic dir=src\/billing fingerprint=[0-9a-f]{40} files=2 -->/);
    expect(a.text).toContain('exports buildInvoice');
    expect(a.text).toContain('`src/billing/invoice.js` used by `src/app.js`');
    expect(a.text).toContain('mirror: `src/billing/tax.js` -> `dist/tax.js`');
    expect(a.text).toContain('tests/billing.test.js');
    expect(a.text).toContain('[docs/MEMORY.md:3]');
    expect(a.text).not.toContain('src/other/x.js');
    expect(a.text).toContain('<!-- ukit-topic:agent-start -->');
  });

  it('is stale when the directory changes, current after rebuild, missing when removed', async () => {
    await writeTopicPage(root, 'src/billing');
    const rel = topicRel('src/billing');
    expect((await readTopicPage(root, rel)).stale).toBe(false);
    await put('src/billing/tax.js', 'export function computeTax() { return 2; }\n');
    expect((await readTopicPage(root, rel)).stale).toBe(true);
    expect((await listTopics(root))[0]).toMatchObject({ dir: 'src/billing', stale: true });
    await writeTopicPage(root, 'src/billing');
    expect((await readTopicPage(root, rel)).stale).toBe(false);
    await fs.rm(path.join(root, 'src/billing/invoice.js'));
    await fs.rm(path.join(root, 'src/billing/tax.js'));
    await fs.rmdir(path.join(root, 'src/billing'));
    expect(await readTopicPage(root, rel)).toMatchObject({ stale: true, missing: true });
  });

  it('V5-17: a forgotten record is scrubbed from the page and never carried forward by a rebuild', async () => {
    const notes = [
      { ref: 'record:mem_gone', text: 'src/billing/invoice.js uses the walrus secret rounding' },
      { ref: 'record:mem_keep', text: 'src/billing/tax.js rounds half-even' },
    ];
    await writeTopicPage(root, 'src/billing', notes);
    const rel = topicRel('src/billing');
    expect(await fs.readFile(path.join(root, rel), 'utf8')).toContain('[record:mem_gone]');
    const res = await scrubTopicNotes(root, ['mem_gone']);
    expect(res).toEqual({ scrubbed: [rel], failed: [] });
    let text = await fs.readFile(path.join(root, rel), 'utf8');
    expect(text).not.toContain('walrus');
    expect(text).not.toContain('mem_gone');
    expect(text).toContain('[record:mem_keep]');
    // index-refresh rebuild (no note source) carries only the surviving note
    await put('src/billing/new.js', 'export const x = 1;\n');
    await refreshTopics(root);
    text = await fs.readFile(path.join(root, rel), 'utf8');
    expect(text).not.toContain('walrus');
    expect(text).toContain('[record:mem_keep]');
    // scrubbing the last note leaves the placeholder; a second scrub is a no-op
    await scrubTopicNotes(root, ['mem_keep']);
    text = await fs.readFile(path.join(root, rel), 'utf8');
    expect(text).toContain('- No memory note names a path in this module.');
    expect(text).not.toMatch(/- notes: /);
    expect((await scrubTopicNotes(root, ['mem_keep'])).scrubbed).toEqual([]);
  });

  it('5.0.3: the evidence notes line never ends in a cut ref (whole refs only under the line cap)', async () => {
    const notes = Array.from({ length: 12 }, (_, i) => ({ ref: `record:mem_${String(i).padStart(2, '0')}_${'x'.repeat(40)}`, text: `src/billing/tax.js note ${i}` }));
    const { text } = await buildTopicPage({ root, dir: 'src/billing', notes, now: 0 });
    const line = text.split('\n').find((l) => l.startsWith('- notes: '));
    expect(line.length).toBeLessThanOrEqual(400);
    for (const ref of line.slice('- notes: '.length).split(', ')) expect(notes.map((n) => n.ref)).toContain(ref);
  });

  it('keeps the agent notes across a rebuild', async () => {
    await writeTopicPage(root, 'src/billing');
    const abs = path.join(root, topicRel('src/billing'));
    const text = (await fs.readFile(abs, 'utf8')).replace(/(agent-start -->\n)[^\n]*/, '$1Tax is applied after discounts (src/billing/tax.js).');
    await fs.writeFile(abs, text);
    await put('src/billing/tax.js', 'export function computeTax() { return 3; }\n');
    await writeTopicPage(root, 'src/billing');
    expect((await readTopicPage(root, topicRel('src/billing'))).agentText).toBe('Tax is applied after discounts (src/billing/tax.js).');
  });

  it('fingerprint ignores mtime-only changes', async () => {
    const before = await fingerprintDir(root, 'src/billing');
    const now = new Date();
    await fs.utimes(path.join(root, 'src/billing/tax.js'), now, new Date(now.getTime() + 5000));
    expect((await fingerprintDir(root, 'src/billing')).fingerprint).toBe(before.fingerprint);
  });

  it('rejects an unsafe or missing directory', async () => {
    await expect(buildTopicPage({ root, dir: '../etc' })).rejects.toThrow(/Invalid/);
    await expect(buildTopicPage({ root, dir: 'src/nothing' })).rejects.toThrow(/not found/);
  });

  it('recall docs: a page is retrievable by module words and a stale page is labelled', async () => {
    await writeTopicPage(root, 'src/billing');
    await put('docs/MEMORY.md', '- Alpha unrelated memory bullet about deploys and caches.\n'.repeat(1));
    const md = await loadMarkdownDocs(root, ['docs/MEMORY.md']);
    const docs = await loadTopicDocs(root);
    expect(docs).toHaveLength(1);
    expect(docs[0]).toMatchObject({ kind: 'topic', provenance: 'docs/memory/topics/src-billing.md:1' });
    expect(docs[0].validity).toBeUndefined();
    const res = rankDocs([...md, ...docs], 'where do I build an invoice');
    expect(res.ranked[0]?.doc.id).toBe('topic:src-billing');
    await put('src/billing/invoice.js', 'export function buildInvoice() { return 1; }\n');
    expect((await loadTopicDocs(root))[0].validity).toBe('changed');
  });

  it('findTopicFor reads headers only and finds the deepest page', async () => {
    await writeTopicPage(root, 'src/billing');
    expect(await findTopicFor(root, 'src/billing/deep/x.js', { checkStale: false })).toEqual({ rel: 'docs/memory/topics/src-billing.md', dir: 'src/billing', stale: null });
    expect(await findTopicFor(root, 'src/other/x.js')).toBeNull();
    await put('src/billing/tax.js', 'export {};\n');
    expect((await findTopicFor(root, 'src/billing/tax.js')).stale).toBe(true);
  });

  it('edit hint carries the page pointer only when given', () => {
    const withTopic = renderEditHint({ target: 'src/billing/tax.js', neighbours: { tests: ['tests/billing.test.js'] }, topic: { rel: 'docs/memory/topics/src-billing.md' } });
    expect(withTopic).toContain('module page: docs/memory/topics/src-billing.md');
    expect(renderEditHint({ target: 'src/billing/tax.js', neighbours: { tests: ['t.test.js'] } })).not.toContain('module page');
  });

  it('check: oversize, secret and bad header are violations; stale is a warning', async () => {
    await writeTopicPage(root, 'src/billing');
    expect((await checkTopics(root)).violations).toEqual([]);
    await put('src/billing/tax.js', 'export {};\n');
    expect((await checkTopics(root)).warnings.map((w) => w.code)).toEqual(['topic-stale']);
    await put('docs/memory/topics/big.md', `# Topic: src/billing\n<!-- ukit-topic dir=src/billing fingerprint=none files=0 -->\n${'- x\n'.repeat(4000)}`);
    await put('docs/memory/topics/bad.md', 'no header here\n');
    await put('docs/memory/topics/wide.md', `# Topic\n<!-- ukit-topic dir=src/billing fingerprint=none files=0 -->\n- ${'w'.repeat(500)}\n`);
    const codes = (await checkTopics(root, { scan: (t) => ({ labels: t.includes('SECRETMARK') ? ['x'] : [] }) })).violations.map((v) => `${v.file.split('/').pop()}:${v.code}`);
    expect(codes).toEqual(expect.arrayContaining(['big.md:topic-over-bytes', 'bad.md:topic-bad-header', 'wide.md:topic-line-too-long']));
    await put('docs/memory/topics/sec.md', '# T\n<!-- ukit-topic dir=src/billing fingerprint=none files=0 -->\nSECRETMARK\n');
    expect((await checkTopics(root, { scan: (t) => ({ labels: t.includes('SECRETMARK') ? ['x'] : [] }) })).violations.some((v) => v.code === 'secret-detected')).toBe(true);
  });

  it('the runtime file is the one implementation (src only re-exports it) and imports only node: builtins', async () => {
    const [a, b] = await Promise.all([
      fs.readFile(path.join(REPO, 'src/core/memory/topicPages.js'), 'utf8'),
      fs.readFile(path.join(REPO, 'template_project/.claude/ukit/runtime/memory-topics.mjs'), 'utf8'),
    ]);
    expect(a.replace(/^\/\/.*\n/gm, '')).toBe("export * from '../../../template_project/.claude/ukit/runtime/memory-topics.mjs';\n");
    expect([...b.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]).every((s) => s.startsWith('node:'))).toBe(true);
  });

  it('recall flag: default on, config and env switch it off', () => {
    expect(topicsRecallEnabled({})).toBe(true);
    expect(topicsRecallEnabled({ memory: { topics: { recall: false } } })).toBe(false);
    process.env.UKIT_MEMORY_TOPICS = '0';
    expect(topicsRecallEnabled({})).toBe(false);
    process.env.UKIT_MEMORY_TOPICS = '1';
    expect(topicsRecallEnabled({ memory: { topics: { recall: false } } })).toBe(true);
  });
});

describe('ukit memory topic (CLI)', () => {
  const run = (...args) => spawnSync(process.execPath, [path.join(REPO, 'bin/ukit'), 'memory', 'topic', ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, HOME: root, UKIT_NO_UPDATE_CHECK: '1' },
  });

  it('build, list, show (stale label), check', async () => {
    const built = run('build', 'src/billing');
    expect(built.status).toBe(0);
    expect(built.stdout).toContain('topic built: docs/memory/topics/src-billing.md');
    expect(run('list').stdout).toContain('current');
    await put('src/billing/tax.js', 'export {};\n');
    expect(run('list').stdout).toContain('STALE');
    expect(run('show', 'src/billing').stdout).toContain('STALE: the directory changed');
    const check = run('check');
    expect(check.status).toBe(0);
    expect(check.stdout).toContain('1 stale');
  });

  it('exits 1 for an invalid directory', () => {
    const res = run('build', 'src/missing');
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('topic not built');
  });
});
