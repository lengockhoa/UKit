import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  loadMarkdownDocs, normalizeMemorySources, parseMarkdownBullets, recallForHook,
} from '../../src/core/memory/recallEngine.js';
import {
  buildTopicPage, topicRel, topicSlug, validTopicDir, writeTopicPage, listTopics, readTopicPage,
} from '../../src/core/memory/topicPages.js';
import { getContextInjection, search } from '../../src/core/memory/retrieval.js';

let root;
let home;
const put = async (rel, text) => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), text);
};

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r9-mem-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r9-home-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

describe('normalizeMemorySources: one spelling per file', () => {
  it.each(['./docs/MEMORY.md', 'docs//MEMORY.md', 'docs/./MEMORY.md', '././docs/MEMORY.md'])(
    'collapses %s onto docs/MEMORY.md',
    (alt) => {
      expect(normalizeMemorySources({ memory: { sources: ['docs/MEMORY.md', alt] } })).toEqual(['docs/MEMORY.md']);
    },
  );

  it('normalizes a ./ glob source so the directory expands', async () => {
    expect(normalizeMemorySources({ memory: { sources: ['./docs/memory/*.md'] } })).toEqual(['docs/memory/*.md']);
  });

  it('does not load or recall the same bullet twice when a source is spelled two ways', async () => {
    await put('docs/MEMORY.md', '# M\n- Deploy uses blue green rollout for postgres migrations\n');
    const config = { memory: { sources: ['docs/MEMORY.md', './docs/MEMORY.md'] } };
    const docs = await loadMarkdownDocs(root, normalizeMemorySources(config));
    expect(docs).toHaveLength(1);
    const res = await recallForHook({ projectRoot: root, query: 'postgres blue green rollout', config, limit: 5 });
    expect(res.ranked).toHaveLength(1);
  });
});

describe('parseMarkdownBullets: HTML comments and BOM', () => {
  it('skips bullets inside a multi-line HTML comment', () => {
    const md = '# M\n<!--\n- retired note about the postgres pool\n- another retired note here\n-->\n- live note about redis cache\n';
    expect(parseMarkdownBullets(md, 'a.md').map((d) => d.text)).toEqual(['live note about redis cache']);
  });

  it('skips a comment that opens and closes on different lines after a bullet', () => {
    const md = '- live note about redis cache <!-- todo\n- hidden note about postgres pool -->\n- another live note here\n';
    const texts = parseMarkdownBullets(md, 'a.md').map((d) => d.text);
    expect(texts).toContain('another live note here');
    expect(texts.join(' ')).not.toContain('hidden note');
  });

  it('does not lose the first bullet of a file saved with a UTF-8 BOM', () => {
    const md = '﻿- first note about the postgres pool\n- second note about redis cache\n';
    expect(parseMarkdownBullets(md, 'a.md').map((d) => d.text)).toEqual([
      'first note about the postgres pool', 'second note about redis cache',
    ]);
  });

  it('does not lose a leading heading of a BOM file', () => {
    const md = '﻿# Heading\n- first note about the postgres pool\n';
    expect(parseMarkdownBullets(md, 'a.md')[0]).toMatchObject({ heading: 'Heading' });
  });
});

describe('topicPages: one spelling per module path', () => {
  it.each(['src/./billing', 'src//billing', 'src/billing/.'])(
    'treats %s as src/billing (same slug and rel)',
    (alt) => {
      expect(topicSlug(alt)).toBe('src-billing');
      expect(topicRel(alt)).toBe(topicRel('src/billing'));
    },
  );

  it('rejects "." as a topic directory (it would fingerprint the whole repo and its own pages)', () => {
    expect(validTopicDir('.')).toBe(false);
    expect(validTopicDir('./')).toBe(false);
  });

  it('building src/./billing writes the same page as src/billing and lists one topic', async () => {
    await put('src/billing/a.js', '// a\nexport const a = 1;\n');
    await writeTopicPage(root, 'src/billing', []);
    await writeTopicPage(root, 'src/./billing', []);
    const topics = await listTopics(root);
    expect(topics).toHaveLength(1);
    expect(topics[0]).toMatchObject({ dir: 'src/billing', stale: false });
  });

  it('only cites notes that name a path INSIDE the module', async () => {
    await put('src/billing/a.js', '// a\nexport const a = 1;\n');
    const notes = [
      { ref: 'n-in', text: 'src/billing/a.js rounds totals' },
      { ref: 'n-nested', text: 'tests/src/billing/a.test.js is flaky' },
      { ref: 'n-prefix', text: 'xsrc/billing/q.js is old' },
      { ref: 'n-quoted', text: 'see (src/billing/a.js) for rounding' },
    ];
    const page = await buildTopicPage({ root, dir: 'src/billing', notes });
    expect(page.text).toContain('[n-in]');
    expect(page.text).toContain('[n-quoted]');
    expect(page.text).not.toContain('[n-nested]');
    expect(page.text).not.toContain('[n-prefix]');
  });
});

describe('retrieval: prompt cache and legacy lane', () => {
  it('does not serve a stale cached block after a markdown bullet is edited in place', async () => {
    await put('docs/MEMORY.md', '# M\n- Deploy uses blue green rollout for postgres migrations\n');
    const opts = { projectRoot: root, homeDir: home, promptCache: true, inputCompression: false };
    const first = await getContextInjection('postgres rollout migrations', 'x', opts);
    expect(first).toContain('blue green');
    await put('docs/MEMORY.md', '# M\n- Deploy uses canary rollout for postgres migrations now\n');
    const second = await getContextInjection('postgres rollout migrations', 'x', opts);
    expect(second).toContain('canary');
    expect(second).not.toContain('blue green');
  });

  it('legacy lane: a repeated query word does not multiply the score', async () => {
    const dir = path.join(root, '.ukit', 'storage', 'memory', 'projects');
    await fs.mkdir(dir, { recursive: true });
    await fs.mkdir(path.join(root, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
    await fs.writeFile(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ memoryV2: { autoMigrate: false } }));
    await fs.writeFile(path.join(dir, 'p1.json'), JSON.stringify({
      id: 'p1', name: 'P1', decisions: [{ id: 'd', what: 'Use zebra storage', why: 'fast', when: 1 }], updatedAt: 1,
    }));
    await fs.writeFile(path.join(dir, 'p2.json'), JSON.stringify({
      id: 'p2', name: 'P2', decisions: [{ id: 'd', what: 'Use yak storage', why: 'fast', when: 1 }], updatedAt: 1,
    }));
    const same = await search('zebra yak', 'all', 5, { projectRoot: root, homeDir: home });
    const repeated = await search('zebra zebra zebra yak', 'all', 5, { projectRoot: root, homeDir: home });
    expect(repeated.map((r) => r.id)).toEqual(same.map((r) => r.id));
    expect(repeated[0].relevanceScore).toBe(same[0].relevanceScore);
  });
});
