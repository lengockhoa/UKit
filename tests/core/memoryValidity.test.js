import fs from 'node:fs/promises';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  STALE_MARKER, demoteByValidity, dropSuperseded, fuseRanked, rankDocs, recallForHook, renderMarkdownDoc,
} from '../../src/core/memory/recallEngine.js';
import {
  anchorKey, captureAnchors, loadAnchors, withValidity,
} from '../../template_project/.claude/ukit/runtime/memory-validity.mjs';
import { editHintFor, recallForTarget, renderEditHint } from '../../template_project/.claude/ukit/runtime/memory-lanes.mjs';

let root;
const write = async (rel, text) => {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), text, 'utf8');
};

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-validity-'));
  await write('src/a.js', 'export const a = 1;\n');
  await write('src/b.js', 'export const b = 1;\n');
  await write('src/c.js', 'export const c = 1;\n');
});
afterEach(async () => {
  delete process.env.UKIT_MEMORY_VALIDITY;
  await fs.rm(root, { recursive: true, force: true });
});

const md = (n, text) => ({ id: `md:docs/MEMORY.md:${n}`, type: 'markdown', text, provenance: `docs/MEMORY.md:${n}`, created_at: 0 });
const rec = (id, text, extra = {}) => ({ id: `record:${id}`, type: 'project_rule', text, created_at: 1, ...extra });

describe('source validity (staleness fixtures)', () => {
  const docs = () => [
    md(1, 'Rule: parser lives in src/a.js and handles widgets carefully'),
    md(2, 'Rule: parser lives in src/b.js and handles widgets carefully'),
    md(3, 'Rule: parser lives in src/c.js and handles widgets carefully'),
    md(4, 'Rule: widgets parser has no file anchor at all and handles widgets'),
  ];

  it('unchanged source is untouched, changed is labelled, deleted is marked missing', async () => {
    await captureAnchors(root, docs());
    await write('src/b.js', 'export const b = 2; // edited\n');
    await fs.rm(path.join(root, 'src/c.js'));
    const out = await withValidity(root, docs());
    expect(out[0].validity).toBeUndefined();
    expect(out[1].validity).toBe('changed');
    expect(out[2].validity).toBe('missing');
    expect(out[3].validity).toBeUndefined();
    expect(Object.keys(out[0])).toEqual(Object.keys(docs()[0])); // untouched: no extra fields
    expect(renderMarkdownDoc(out[1])).toContain(STALE_MARKER);
    expect(renderMarkdownDoc(out[0])).not.toContain(STALE_MARKER);
  });

  it('changed ties lose to valid, deleted is last, and a clearly more relevant changed note still wins', async () => {
    const all = docs();
    await captureAnchors(root, all);
    await write('src/b.js', 'export const b = 2;\n');
    await fs.rm(path.join(root, 'src/c.js'));
    const annotated = await withValidity(root, all);
    const { ranked } = rankDocs(annotated, 'parser widgets handles', { limit: 10 });
    const order = ranked.map((e) => e.doc.id);
    // identical text: the changed note (2) ranks below the valid one (1) ...
    expect(order.indexOf('md:docs/MEMORY.md:2')).toBeGreaterThan(order.indexOf('md:docs/MEMORY.md:1'));
    // ... and the deleted one (3) is last.
    expect(order[order.length - 1]).toBe('md:docs/MEMORY.md:3');

    // A strongly relevant changed note beats a weakly relevant valid note.
    const strong = { ...md(5, 'Deploy pipeline uses github actions workflow in src/b.js for releases'), validity: 'changed' };
    const weak = md(6, 'Deploy notes mention pipeline once among many other unrelated words here today');
    const filler = [7, 8, 9, 10, 11, 12, 13, 14].map((n) => md(n, `Unrelated bullet number ${n} about something else entirely`));
    const r2 = rankDocs([strong, weak, ...filler], 'deploy pipeline github actions workflow', { limit: 5 }).ranked.map((e) => e.doc.id);
    expect(r2[0]).toBe(strong.id);
  });

  it('UKIT_MEMORY_VALIDITY_RANK picks hard / label / mild (default) demotion', () => {
    const valid = md(1, 'Deploy pipeline github actions workflow weakly related only');
    const changed = { ...md(2, 'Deploy pipeline github actions workflow deploy pipeline github actions workflow'), validity: 'changed' };
    const gone = { ...md(3, 'Deploy pipeline github actions workflow deploy pipeline github actions workflow'), validity: 'missing' };
    const items = [gone, changed, valid].map((doc) => ({ doc }));
    const order = (mode) => {
      if (mode) process.env.UKIT_MEMORY_VALIDITY_RANK = mode; else delete process.env.UKIT_MEMORY_VALIDITY_RANK;
      try { return demoteByValidity(items).map((e) => e.doc.id.slice(-1)).join(''); } finally { delete process.env.UKIT_MEMORY_VALIDITY_RANK; }
    };
    expect(order('hard')).toBe('123'); // every changed below every valid, missing last
    expect(order('label')).toBe('321'); // marker only, relevance order untouched
    expect(order(null)).toBe('213'); // mild: relevant changed beats weak valid, missing still last
    expect(order('mild:0')).toBe('213');
  });

  it('a touched-but-identical file stays valid (hash, not mtime)', async () => {
    await captureAnchors(root, docs());
    await write('src/a.js', 'export const a = 1;\n');
    const out = await withValidity(root, docs());
    expect(out[0].validity).toBeUndefined();
  });

  it('confirm (captureAnchors) clears the marker', async () => {
    await captureAnchors(root, docs());
    await write('src/b.js', 'export const b = 3;\n');
    expect((await withValidity(root, docs()))[1].validity).toBe('changed');
    await captureAnchors(root, [docs()[1]]);
    expect((await withValidity(root, docs()))[1].validity).toBeUndefined();
  });

  it('unanchored items behave as before and hooks never write the sidecar', async () => {
    const out = await withValidity(root, docs());
    expect(out.every((d) => d.validity === undefined)).toBe(true);
    await expect(fs.stat(path.join(root, '.ukit/storage/memory/v2/anchors.json'))).rejects.toThrow();
  });

  it('capture:true (CLI) lazily anchors existing items; a line shift keeps the anchor', async () => {
    await withValidity(root, docs(), { capture: true });
    const store = await loadAnchors(root);
    expect(Object.keys(store.anchors)).toHaveLength(3);
    const shifted = { ...docs()[1], id: 'md:docs/MEMORY.md:40', provenance: 'docs/MEMORY.md:40' };
    expect(anchorKey(shifted)).toBe(anchorKey(docs()[1]));
  });

  it('docs/MEMORY.md is never rewritten', async () => {
    await write('docs/MEMORY.md', '- Rule: parser lives in src/a.js and handles widgets\n');
    const before = await fs.readFile(path.join(root, 'docs/MEMORY.md'), 'utf8');
    await withValidity(root, [md(1, 'Rule: parser lives in src/a.js and handles widgets')], { capture: true });
    expect(await fs.readFile(path.join(root, 'docs/MEMORY.md'), 'utf8')).toBe(before);
  });

  it('UKIT_MEMORY_VALIDITY=0 disables the lane', async () => {
    await captureAnchors(root, docs());
    await write('src/b.js', 'changed\n');
    process.env.UKIT_MEMORY_VALIDITY = '0';
    expect((await withValidity(root, docs()))[1].validity).toBeUndefined();
  });

  it('edit hint labels the changed note but keeps the target file\'s own note on top (mild); missing goes last', async () => {
    const a = md(1, 'Note: src/a.js owns the widget parser');
    const b = md(2, 'Note: src/b.js owns the widget parser');
    const c = md(3, 'Note: src/c.js owns the widget parser');
    await captureAnchors(root, [a, b, c]);
    await write('src/a.js', 'export const a = 99;\n');
    await fs.rm(path.join(root, 'src/c.js'));
    const [aa, bb, cc] = await withValidity(root, [a, b, c]);
    const { ranked } = recallForTarget({
      target: 'src/a.js', neighbours: { importers: ['src/b.js', 'src/c.js'] }, docs: [aa, bb, cc], query: 'widget parser', limit: 3,
    });
    expect(ranked.map((e) => e.doc.id)).toEqual([a.id, b.id, c.id]);
    expect(renderEditHint({ target: 'src/a.js', neighbours: {}, memory: ranked })).toContain(STALE_MARKER);
    expect(ranked[0].doc.validity).toBe('changed');
    expect(ranked[2].doc.validity).toBe('missing');
  });

  it('editHintFor uses stored anchors end to end (no capture in a hook)', async () => {
    await write('docs/MEMORY.md', '- Note: src/a.js owns the widget parser behaviour\n');
    const { loadMarkdownDocs } = await import('../../src/core/memory/recallEngine.js');
    const [doc] = await loadMarkdownDocs(root, ['docs/MEMORY.md']);
    await captureAnchors(root, [doc]);
    await write('src/a.js', 'export const a = 7;\n');
    const deps = { loadEditGraph: async () => ({}), neighboursOf: () => ({ mirrors: [], tests: [], importers: [], imports: [] }) };
    const res = await editHintFor({ projectRoot: root, target: 'src/a.js', config: {}, query: 'widget parser', deps });
    expect(res.text).toContain(STALE_MARKER);
  });
});

describe('editHintFor capture (CLI route only)', () => {
  const deps = { loadEditGraph: async () => ({}), neighboursOf: () => ({ mirrors: [], tests: [], importers: [], imports: [], together: [] }) };
  const hint = (extra) => editHintFor({ projectRoot: root, target: 'src/a.js', config: {}, query: 'widget parser', deps, ...extra });
  const seed = () => write('docs/MEMORY.md', '- Note: src/a.js owns the widget parser behaviour\n');

  it('capture:true anchors a first-seen note, the default (hook) route writes nothing', async () => {
    await seed();
    await hint({});
    expect(Object.keys((await loadAnchors(root)).anchors)).toEqual([]);
    await hint({ capture: true });
    expect(Object.keys((await loadAnchors(root)).anchors)).toHaveLength(1);
  });

  it('the edit-hint hook never writes anchors', async () => {
    await seed();
    const { runHook } = await import('../../template_project/.claude/hooks/edit-hint.mjs');
    await runHook({
      payload: {
        hook_event_name: 'PostToolUse', tool_name: 'Edit', session_id: 's1', cwd: root,
        tool_input: { file_path: path.join(root, 'src/a.js') }, tool_response: { success: true },
      },
      projectRoot: root,
      env: {},
    });
    expect(Object.keys((await loadAnchors(root)).anchors)).toEqual([]);
  });
});

describe('withValidity file work is bounded and memoised', () => {
  const srcReads = (spy) => spy.mock.calls.filter(([p]) => String(p).endsWith('a.js')).length;
  const notes = () => [1, 2, 3, 4].map((n) => md(n, `Rule ${n}: widget parser lives in src/a.js variant ${n}`));

  it('a size difference reports changed without reading the file', async () => {
    await captureAnchors(root, notes().slice(0, 1));
    await write('src/a.js', 'export const a = 1; // much longer content than before\n');
    const spy = vi.spyOn(fsp, 'readFile');
    try {
      const out = await withValidity(root, notes().slice(0, 1));
      expect(out[0].validity).toBe('changed');
      expect(srcReads(spy)).toBe(0);
    } finally { spy.mockRestore(); }
  });

  it('same size but different content is still detected by hashing', async () => {
    await captureAnchors(root, notes().slice(0, 1));
    await write('src/a.js', 'export const a = 2;\n');
    expect((await withValidity(root, notes().slice(0, 1)))[0].validity).toBe('changed');
  });

  it('one file named by several notes is stat-ed and hashed once per call', async () => {
    await captureAnchors(root, notes());
    await write('src/a.js', 'export const a = 2;\n');
    const read = vi.spyOn(fsp, 'readFile');
    const stat = vi.spyOn(fsp, 'stat');
    try {
      const out = await withValidity(root, notes());
      expect(out.every((d) => d.validity === 'changed')).toBe(true);
      expect(srcReads(read)).toBe(1);
      expect(srcReads(stat)).toBe(1);
    } finally { read.mockRestore(); stat.mockRestore(); }
  });
});

describe('supersedes', () => {
  it('dropSuperseded removes the replaced doc by either direction', () => {
    const out = dropSuperseded([rec('1', 'old'), rec('2', 'new', { supersedes: ['1'] }), rec('3', 'x', { superseded_by: 'record:2' })]);
    expect(out.map((d) => d.id)).toEqual(['record:2']);
  });

  it('the superseding item wins even when the old one scores higher on text', () => {
    const old = rec('1', 'deploy pipeline deploy pipeline deploy uses jenkins pipeline');
    const next = rec('2', 'deploy moved to github actions', { supersedes: ['1'] });
    const { ranked } = rankDocs([old, next], 'deploy pipeline jenkins', { limit: 5 });
    expect(ranked.map((e) => e.doc.id)).not.toContain('record:1');
  });

  it('hook lane and edit-hint lane exclude superseded items', async () => {
    const old = rec('1', 'parser widgets deploy pipeline jenkins');
    const next = rec('2', 'parser widgets deploy pipeline github', { supersedes: ['1'] });
    const hook = await recallForHook({ projectRoot: root, query: 'parser widgets deploy pipeline', docs: [old, next], config: {}, limit: 5 });
    expect(hook.ranked.map((e) => e.doc.id)).toEqual(['record:2']);
    const lane = recallForTarget({ target: 'src/a.js', neighbours: {}, docs: [old, next], query: 'parser widgets deploy pipeline' });
    expect(lane.ranked.map((e) => e.doc.id)).toEqual(['record:2']);
  });

  it('recallForHook annotate is applied, and a throwing annotate is ignored', async () => {
    const d = rec('1', 'parser widgets deploy pipeline');
    const marked = await recallForHook({ projectRoot: root, query: 'parser widgets deploy', docs: [d], config: {}, annotate: (p) => p.map((x) => ({ ...x, validity: 'changed' })) });
    expect(marked.ranked[0].doc.validity).toBe('changed');
    const safe = await recallForHook({ projectRoot: root, query: 'parser widgets deploy', docs: [d], config: {}, annotate: () => { throw new Error('boom'); } });
    expect(safe.ranked[0].doc.validity).toBeUndefined();
  });
});

describe('reciprocal rank fusion', () => {
  it('agreement across lanes wins, ties break by id, duplicates in a lane are ignored', () => {
    expect(fuseRanked([['a', 'b', 'b'], ['b', 'c']]).map((e) => e.id)).toEqual(['b', 'a', 'c']);
    expect(fuseRanked([['x'], ['y']]).map((e) => e.id)).toEqual(['x', 'y']);
  });

  it('weights shift the outcome and empty input is empty', () => {
    expect(fuseRanked([['a'], ['b']], { weights: [1, 3] })[0].id).toBe('b');
    expect(fuseRanked([])).toEqual([]);
  });
});
