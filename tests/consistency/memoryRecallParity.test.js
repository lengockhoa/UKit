import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Release 3.5.1: the shipped hook-lane mirror must be byte-identical to the
// single-source engine so CLI and hooks rank with the same implementation.
import * as src from '../../src/core/memory/recallEngine.js';
import * as mirror from '../../template_project/.claude/ukit/runtime/memory-recall.mjs';

const SRC_PATH = new URL('../../src/core/memory/recallEngine.js', import.meta.url);
const MIRROR_PATH = new URL('../../template_project/.claude/ukit/runtime/memory-recall.mjs', import.meta.url);

const doc = (id, text, extra = {}) => ({ id, type: 'derived_fact', provenance: 'manual', text, created_at: 1, ...extra });

describe('memory recall engine parity + behaviour', () => {
  it('src is a pure re-export of the node:-builtin-only mirror', async () => {
    const [a, b] = await Promise.all([fs.readFile(SRC_PATH, 'utf8'), fs.readFile(MIRROR_PATH, 'utf8')]);
    const code = a.split('\n').filter((l) => l.trim() && !l.trim().startsWith('//'));
    expect(code).toEqual(["export * from '../../../template_project/.claude/ukit/runtime/memory-recall.mjs';"]);
    const imports = [...b.matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]);
    expect(imports.every((spec) => spec.startsWith('node:'))).toBe(true);
    expect(Object.keys(src).sort()).toEqual(Object.keys(mirror).sort());
    expect(src.RECALL_ENGINE_VERSION).toBe(mirror.RECALL_ENGINE_VERSION);
  });

  it('rankDocs behaves identically for src and mirror', () => {
    const docs = [
      doc('a', 'Use PostgreSQL for the billing ledger because of ACID guarantees'),
      doc('b', 'Run lint before every commit'),
      doc('c', 'Deploy through the staging pipeline first'),
      ...Array.from({ length: 10 }, (_, i) => doc(`f${i}`, `filler note number ${i} about topic${i}`)),
    ];
    const strip = (r) => ({ ...r, ranked: r.ranked.map((e) => ({ id: e.doc.id, score: e.score, matched: e.matched })) });
    expect(strip(mirror.rankDocs(docs, 'postgresql billing ledger'))).toEqual(strip(src.rankDocs(docs, 'postgresql billing ledger')));
    expect(src.rankDocs(docs, 'postgresql billing ledger').ranked[0].doc.id).toBe('a');
  });

  it('returns an explicit empty result and has no created_at term', () => {
    const docs = Array.from({ length: 12 }, (_, i) => doc(`d${i}`, `alpha${i} beta${i} gamma${i}`));
    const none = src.rankDocs(docs, 'completely unrelated question');
    expect(none.ranked).toEqual([]);
    expect(none.abstained).toBe(true);
    const same = [doc('old', 'zebra crossing rule', { created_at: 1 }), doc('new', 'zebra crossing rule', { created_at: 9e12 }),
      ...docs];
    const [first, second] = src.rankDocs(same, 'zebra crossing').ranked;
    expect(first.score).toBe(second.score);
  });

  it('episode template tokens never match', () => {
    const ep = (i) => doc(`e${i}`, `Session ${i}: writeOk, verify=ok, 3 receipts, last command yarn test`, { type: 'episode', provenance: 'exec-ledger' });
    const docs = [...Array.from({ length: 10 }, (_, i) => ep(i)), doc('x', 'unrelated fact about caching')];
    expect(src.rankDocs(docs, 'verify receipts writeOk last command').abstained).toBe(true);
  });

  it('3.5.1 content episodes keep the user words that the legacy template filter drops', () => {
    const content = doc('new', 'Task: fix session expiry command. Wrote: src/auth/session.js. Verify: ok via yarn vitest run tests/auth', { type: 'episode', provenance: 'exec-ledger' });
    const filler = Array.from({ length: 10 }, (_, i) => doc(`f${i}`, `unrelated fact number ${i} about caching layers`));
    const hit = src.rankDocs([content, ...filler], 'session expiry command');
    expect(hit.ranked.map((entry) => entry.doc.id)).toEqual(['new']);
    // The field labels are in every episode and must not count as content.
    expect(src.docTokens(content)).not.toContain('wrote');
    expect(src.docTokens(content)).not.toContain('task');
  });

  it('word forms meet on one stem, so a singular query finds a plural bullet', () => {
    const pairs = [['rule', 'rules'], ['file', 'files'], ['release', 'releases'], ['update', 'updated'],
      ['call', 'called'], ['add', 'adding'], ['cache', 'caching'], ['verify', 'verified'], ['policy', 'policies'],
      ['write', 'written'], ['writer', 'written'], ['status', 'statuses'], ['plane', 'planes']];
    for (const [one, other] of pairs) {
      expect(src.tokenize(one), `${one}/${other}`).toEqual(src.tokenize(other));
    }
    expect(src.tokenize('plane')).not.toEqual(src.tokenize('plan'));
    expect(src.tokenize('mode')).not.toEqual(src.tokenize('model'));
    const filler = Array.from({ length: 10 }, (_, i) => doc(`f${i}`, `unrelated fact number ${i} about caching layers`));
    const target = doc('md', 'Release rules: every bump ships with publish', { type: 'markdown' });
    expect(src.rankDocs([target, ...filler], 'release rule').ranked.map((e) => e.doc.id)).toEqual(['md']);
  });

  it('skips the ukit-learned block (those rules are already records) and strips HTML comments', () => {
    const md = [
      '- durable decision outside the block  <!-- note:abc123 -->',
      '<!-- ukit-learned:start -->',
      '## ukit-learned',
      '- [project_rule] promoted rule that is already a record  <!-- mem:mem_aaaaaaaaaaaa -->',
      '<!-- ukit-learned:end -->',
      '- another durable decision after the block',
    ].join('\n');
    const docs = src.parseMarkdownBullets(md, 'docs/MEMORY.md');
    expect(docs.map((d) => d.line)).toEqual([1, 6]);
    expect(docs[0].text).toBe('durable decision outside the block');
  });

  it('parses markdown bullets with path:line provenance, skipping fenced code', () => {
    const md = '# T\n- first bullet with enough text\n  continued here\n```\n- fenced bullet ignored text\n```\n* second bullet is long enough\n- tiny\n';
    const docs = src.parseMarkdownBullets(md, 'docs/MEMORY.md');
    expect(docs.map((d) => d.provenance)).toEqual(['docs/MEMORY.md:2', 'docs/MEMORY.md:7']);
    expect(docs[0].text).toContain('continued here');
    expect(src.renderMarkdownDoc(docs[0])).toMatch(/^\[docs\/MEMORY\.md:2\] /);
  });

  it('normalizes memory.sources (default, traversal, non-md)', () => {
    expect(src.normalizeMemorySources({})).toEqual(['docs/MEMORY.md', 'docs/memory/*.md']);
    expect(src.normalizeMemorySources({ memory: { sources: ['a.md', '../x.md', '/abs.md', 'n.txt', 'a.md', 'b/c.md'] } }))
      .toEqual(['a.md', 'b/c.md']);
  });

  it('loads markdown with size+mtime cache and tolerates a missing file', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'recall-md-'));
    src.resetMarkdownCacheForTests();
    expect(await src.loadMarkdownDocs(root, ['docs/MEMORY.md'])).toEqual([]);
    await fs.mkdir(path.join(root, 'docs'));
    const file = path.join(root, 'docs', 'MEMORY.md');
    await fs.writeFile(file, '- cached bullet for the cache test\n');
    const first = await src.loadMarkdownDocs(root, ['docs/MEMORY.md']);
    const second = await src.loadMarkdownDocs(root, ['docs/MEMORY.md']);
    expect(first).toHaveLength(1);
    expect(second[0]).toBe(first[0]);
    await fs.writeFile(file, '- cached bullet for the cache test\n- another changed bullet appears\n');
    expect(await src.loadMarkdownDocs(root, ['docs/MEMORY.md'])).toHaveLength(2);
  });
});
