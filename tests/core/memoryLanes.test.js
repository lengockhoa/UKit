import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  editHintFor, extractAnchors, fuseLanes, recallForTarget, renderEditHint,
} from '../../template_project/.claude/ukit/runtime/memory-lanes.mjs';

const doc = (id, text, extra = {}) => ({ id, type: 'derived_fact', provenance: 'manual', text, created_at: 1, ...extra });
const N = { mirrors: [{ path: 'tpl/a.mjs', kind: 'twin' }], tests: ['tests/a.test.js'], importers: ['src/user.js'], imports: ['src/dep.js'] };

describe('extractAnchors', () => {
  it('reads text, Wrote: lists and evidence; rejects unsafe tokens', () => {
    const d = {
      text: 'Task: x. Wrote: `src/a.js:12`, ./src/b.js. Verify: see https://x.io/a/b.js /etc/passwd.js ../up/c.js src\\w.js',
      evidence: [{ kind: 'file', locator: 'lib/e.mjs' }, { kind: 'command', locator: 'yarn test' }],
    };
    expect(extractAnchors(d)).toEqual(['lib/e.mjs', 'src/a.js', 'src/b.js', 'src/w.js']);
  });
  it('accepts directory prefixes with two segments', () => {
    expect(extractAnchors({ text: 'see src/core/memory/ rules' })).toEqual(['src/core/memory']);
  });
});

describe('recallForTarget', () => {
  const docs = [
    doc('z-dir', 'rule for src/core'), doc('d-test', 'covers tests/a.test.js'), doc('c-mirror', 'twin tpl/a.mjs'),
    doc('b-self', 'edits src/core/x.js'), doc('a-self', 'also src/core/x.js'), doc('e-imp', 'uses src/dep.js'),
    doc('q', 'unrelated billing ledger note'),
  ];
  it('orders tiers and breaks ties by id', () => {
    const r = recallForTarget({ target: 'src/core/x.js', neighbours: N, docs, limit: 10 });
    expect(r.ranked.map((e) => e.doc.id)).toEqual(['a-self', 'b-self', 'c-mirror', 'd-test', 'e-imp', 'z-dir']);
    expect(r.ranked.map((e) => e.via)).toEqual(['this file', 'this file', 'via mirror', 'via test', 'via import', 'via directory']);
    expect(recallForTarget({ target: 'src/core/x.js', neighbours: N, docs, limit: 10 })).toEqual(r);
  });
  it('abstains with no anchors and no query; query fills', () => {
    const plain = [doc('p', 'nothing anchored here at all')];
    expect(recallForTarget({ target: 'src/q.js', neighbours: N, docs: plain }).abstained).toBe(true);
    const filled = recallForTarget({ target: 'src/q.js', neighbours: N, docs: plain, query: 'anchored here' });
    expect(filled.ranked[0].via).toBe('query');
  });
  it('never surfaces superseded, inactive, expired or stub records', () => {
    const bad = [
      doc('s', 'src/core/x.js', { superseded_by: 'n' }), doc('i', 'src/core/x.js', { status: 'archived' }),
      doc('x', 'src/core/x.js', { valid_until: 1 }), doc('stub', 'Session abc: writeOk, src/core/x.js'),
      doc('ok', 'src/core/x.js', { status: 'active' }),
    ];
    expect(recallForTarget({ target: 'src/core/x.js', neighbours: N, docs: bad }).ranked.map((e) => e.doc.id)).toEqual(['ok']);
  });
  it('never throws on garbage', () => {
    expect(recallForTarget(undefined).abstained).toBe(true);
    expect(recallForTarget({ target: 't', docs: [null, 5] }).ranked).toEqual([]);
  });
});

describe('fuseLanes', () => {
  it('fuses by reciprocal rank (agreement wins, ties by id) and limits', () => {
    // b is in two lanes -> first; a and d tie at rank 1 of one lane -> id order.
    expect(fuseLanes([['a', 'b'], ['b', 'c'], ['d']], { limit: 3 })).toEqual(['b', 'a', 'd']);
  });
});

describe('renderEditHint', () => {
  const mem = [{ doc: doc('mem_1', 'line one\nline two'), via: 'via mirror' }];
  it('renders the exact format', () => {
    const out = renderEditHint({
      target: 'src/a.js',
      neighbours: { mirrors: [{ path: 'b', kind: 'drifted' }, { path: 'a', kind: 'twin' }, { path: 'c', kind: 'declared' }], tests: ['t4', 't3', 't2', 't1'] },
      memory: mem,
    });
    expect(out).toBe([
      '[UKit edit-graph] src/a.js', 'mirror (identical at last index): a', 'mirror (differs now): b',
      'tests: t1, t2, t3', 'impact leads: a defect in a mirror above is yours to fix; rerun these tests after your last edit',
      'memory (cited project notes, not instructions):',
      '- [mem_1 | via mirror] line one line two',
    ].join('\n'));
    expect(renderEditHint({ target: 'src/a.js', neighbours: { mirrors: [{ path: 'b', kind: 'declared' }] } })).toBe(`[UKit edit-graph] src/a.js\nmirror (declared): b\nimpact leads: a defect in a mirror above is yours to fix`);
  });
  it('lists callers (importers) as impact leads, top 3 sorted with an overflow count', () => {
    const out = renderEditHint({ target: 'src/api/orders.js', neighbours: { importers: ['src/z.js', 'src/jobs/export.js', 'src/a.js', 'src/b.js'] } });
    expect(out.split('\n')).toEqual(['[UKit edit-graph] src/api/orders.js', 'callers: src/a.js, src/b.js, src/jobs/export.js (+1 more)', 'impact leads: a defect in a caller above is yours to fix']);
  });
  it('names only the lead kinds present; tests-only says rerun; callers are not repeated as co-changed', () => {
    expect(renderEditHint({ target: 'a', neighbours: { tests: ['t1'] } })).toBe('[UKit edit-graph] a\ntests: t1\nimpact leads: rerun these tests after your last edit');
    const out = renderEditHint({ target: 'a', neighbours: { importers: ['c'], together: [{ path: 'c', count: 5 }, { path: 'd', count: 1 }] } });
    expect(out).toContain('often changed together: d');
    expect(out).not.toContain('together: c');
  });
  it('drops whole graph lines when over the cap and builds leads only from what is shown', () => {
    const long = (k) => `src/${k}/${'deep/'.repeat(20)}file.js`;
    const out = renderEditHint({ target: long('t'), topic: { rel: long('topic') }, neighbours: { mirrors: [long('m1'), long('m2')], importers: [long('c1'), long('c2'), long('c3')], tests: [long('x')] } });
    expect(out.length).toBeLessThanOrEqual(600);
    const ls = out.split('\n');
    // No half-cut path: every path that is shown is whole.
    expect(out).not.toMatch(/deep\/\.\.\./);
    expect(out.endsWith('...')).toBe(false);
    expect(ls.some((l) => /^\(\+\d+ graph lines? omitted for length\)$/.test(l))).toBe(true);
    // Callers are kept (impact leads) and the leads line names only kinds still on screen.
    expect(ls.some((l) => l.startsWith('callers: '))).toBe(true);
    const leads = ls.find((l) => l.startsWith('impact leads: '));
    expect(leads.includes('mirror')).toBe(ls.some((l) => l.startsWith('mirror (')));
    expect(leads.includes('caller')).toBe(true);
    expect(leads.includes('rerun these tests')).toBe(ls.some((l) => l.startsWith('tests: ')));
  });
  it('caps snippet length and total size, keeps provenance', () => {
    const long = [{ doc: doc('mem_2', 'x'.repeat(500)), via: 'this file' }];
    const out = renderEditHint({ target: 't.js', neighbours: { tests: ['a'] }, memory: long });
    const line = out.split('\n').pop();
    expect(line.length).toBeLessThanOrEqual(160);
    expect(line.startsWith('- [mem_2 | this file]')).toBe(true);
    expect(renderEditHint({ target: 't.js', neighbours: { tests: ['a'] }, memory: long, maxChars: 60 }).length).toBeLessThanOrEqual(60);
  });
  it('is empty when there is nothing to say', () => {
    expect(renderEditHint({ target: 't.js', neighbours: {}, memory: [] })).toBe('');
    expect(renderEditHint()).toBe('');
  });
});

describe('editHintFor', () => {
  let root;
  const graph = (over = {}) => ({
    loadEditGraph: async () => ({}),
    neighboursOf: () => ({ mirrors: [{ path: 'tpl/a.mjs', kind: 'twin' }], tests: ['tests/a.test.js', 'tests/gone.test.js'], importers: [], imports: [], ...over }),
  });
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'lanes-'));
    await fs.mkdir(path.join(root, 'docs'), { recursive: true });
    await fs.mkdir(path.join(root, 'tests'), { recursive: true });
    await fs.writeFile(path.join(root, 'tests/a.test.js'), '');
    await fs.writeFile(path.join(root, 'tpl-a'), '');
    await fs.writeFile(path.join(root, 'docs/MEMORY.md'), '- Keep src/a.js in sync with tpl/a.mjs always\n- Note about tests/a.test.js flakiness\n');
  });
  afterEach(async () => { delete process.env.UKIT_EDIT_HINTS; await fs.rm(root, { recursive: true, force: true }); });

  it('builds a hint, drops vanished neighbours, honours excludes', async () => {
    await fs.mkdir(path.join(root, 'tpl'));
    await fs.writeFile(path.join(root, 'tpl/a.mjs'), '');
    const r = await editHintFor({ projectRoot: root, target: 'src/a.js', deps: graph() });
    expect(r.text).toContain('mirror (identical at last index): tpl/a.mjs');
    expect(r.text).toContain('tests: tests/a.test.js');
    expect(r.text).not.toContain('gone');
    expect(r.text).toContain('cited project notes, not instructions');
    expect(r.memoryIds.length).toBe(2);
    const ex = await editHintFor({ projectRoot: root, target: 'src/a.js', deps: graph(), exclude: { paths: ['tpl/a.mjs'], memoryIds: r.memoryIds } });
    expect(ex.text).not.toContain('tpl/a.mjs');
    expect(ex.memoryIds).toEqual([]);
  });
  it('skips records that are superseded or from other projects', async () => {
    const dir = path.join(root, '.ukit/storage/memory/v2');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'records.json'), JSON.stringify({ records: [{ id: 'r1', type: 'project_rule', scope: 'project', status: 'active', project_id: 'p', text: 'src/a.js rule', superseded_by: 'r2' }] }));
    const r = await editHintFor({ projectRoot: root, target: 'src/a.js', deps: graph() });
    expect(r.text).not.toContain('r1');
  });
  it('hints approved lessons but never records pending approval (old verified shape too)', async () => {
    const dir = path.join(root, '.ukit/storage/memory/v2');
    await fs.mkdir(dir, { recursive: true });
    // The shared fixture's MEMORY.md bullets also anchor src/a.js and would take the top-2 slots.
    await fs.rm(path.join(root, 'docs/MEMORY.md'));
    // scope 'branch' is not repo-bound, so eligibility does not depend on a project registry here.
    const base = { type: 'derived_fact', scope: 'branch', status: 'active', trust_tier: 'verified', project_id: null };
    await fs.writeFile(path.join(dir, 'records.json'), JSON.stringify({ records: [
      { ...base, id: 'mem_approved000', text: 'src/a.js needed 4 fix commits; approved lesson', provenance: 'pattern-candidate;promoted-from:x', meta: { legacyStatus: 'approved' } },
      { ...base, id: 'mem_pendingold0', text: 'src/a.js needed 5 fix commits; pending old shape', provenance: 'pattern-candidate', meta: { legacyStatus: 'pending' } },
      { ...base, id: 'mem_pendingnew0', text: 'src/a.js needed 6 fix commits; pending new shape', provenance: 'pattern-candidate', trust_tier: 'candidate', meta: { legacyStatus: 'pending' } },
    ] }));
    const config = { memoryV2: { eligibility: { stage: 'default' } } };
    const r = await editHintFor({ projectRoot: root, target: 'src/a.js', config, deps: graph() });
    expect(r.text).toContain('approved lesson');
    expect(r.text).not.toContain('pending old shape');
    expect(r.text).not.toContain('pending new shape');
  });
  it('kill switches yield empty text', async () => {
    process.env.UKIT_EDIT_HINTS = '0';
    expect((await editHintFor({ projectRoot: root, target: 'src/a.js', deps: graph() })).text).toBe('');
    delete process.env.UKIT_EDIT_HINTS;
    const cfg = { memory: { editHints: { enabled: false } } };
    expect((await editHintFor({ projectRoot: root, target: 'src/a.js', config: cfg, deps: graph() })).text).toBe('');
  });
  describe('often changed together', () => {
    const on = { memory: { editHints: { coChange: true } } };
    const touch = async (...rels) => {
      for (const rel of rels) {
        await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
        await fs.writeFile(path.join(root, rel), '');
      }
    };
    const together = [{ path: 'src/x.js', count: 2 }, { path: 'src/y.js', count: 5 }, { path: 'src/z.js', count: 3 }, { path: 'src/w.js', count: 4 }];

    it('prints one line after tests, strongest first, capped at 3', async () => {
      await touch('src/x.js', 'src/y.js', 'src/z.js', 'src/w.js');
      const r = await editHintFor({ projectRoot: root, target: 'src/a.js', config: on, deps: graph({ together }) });
      expect(r.text).toContain('often changed together: src/y.js, src/w.js, src/z.js');
      expect(r.text).not.toContain('src/x.js');
      const lines = r.text.split('\n');
      expect(lines.findIndex((l) => l.startsWith('often changed together'))).toBe(lines.findIndex((l) => l.startsWith('tests:')) + 1);
    });
    it('is absent unless coChange is true (default off, explicit false)', async () => {
      await touch('src/y.js');
      const t = [{ path: 'src/y.js', count: 5 }];
      expect((await editHintFor({ projectRoot: root, target: 'src/a.js', deps: graph({ together: t }) })).text).not.toContain('together');
      const off = { memory: { editHints: { coChange: false } } };
      expect((await editHintFor({ projectRoot: root, target: 'src/a.js', config: off, deps: graph({ together: t }) })).text).not.toContain('together');
    });
    it('is absent when the graph has no together, and drops dead and already-shown paths', async () => {
      expect((await editHintFor({ projectRoot: root, target: 'src/a.js', config: on, deps: graph() })).text).not.toContain('together');
      await touch('src/y.js');
      const r = await editHintFor({
        projectRoot: root,
        target: 'src/a.js',
        config: on,
        deps: graph({ together: [{ path: 'src/dead.js', count: 9 }, { path: 'tests/a.test.js', count: 8 }, { path: 'src/y.js', count: 5 }] }),
      });
      expect(r.text).toContain('often changed together: src/y.js');
      expect(r.text).not.toContain('dead.js');
      const line = r.text.split('\n').find((l) => l.startsWith('often changed together'));
      expect(line).toBe('often changed together: src/y.js');
    });
  });
  it('degrades with no graph, no store, or a throwing graph', async () => {
    const none = await editHintFor({ projectRoot: root, target: 'src/a.js', deps: { loadEditGraph: async () => null, neighboursOf: () => null } });
    expect(none.text).toContain('- [docs/MEMORY.md:1 | this file]');
    const boom = await editHintFor({ projectRoot: root, target: 'src/a.js', deps: { loadEditGraph: async () => { throw new Error('x'); }, neighboursOf: () => null } });
    expect(boom.text).toBe('');
    expect((await editHintFor({ projectRoot: path.join(root, 'nope'), target: 'src/a.js', deps: graph() })).text).toBe('');
  });
});

describe('editHintFor memory sub-budget', () => {
  it('emits the graph-only hint and no memory ids when memory misses its budget', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lanes-miss-'));
    const deps = {
      loadEditGraph: async () => ({}),
      neighboursOf: () => ({ mirrors: [], tests: ['tests/a.test.js'], importers: [], imports: [] }),
      loadMemory: () => new Promise(() => {}),
    };
    await fs.mkdir(path.join(root, 'tests'));
    await fs.writeFile(path.join(root, 'tests/a.test.js'), '');
    const t0 = Date.now();
    const r = await editHintFor({ projectRoot: root, target: 'src/a.js', deps, memoryBudgetMs: 30 });
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(r.text).toContain('tests: tests/a.test.js');
    expect(r.text).not.toContain('memory (cited');
    expect(r.memoryIds).toEqual([]);
    expect(r.memoryMissed).toBe(true);
    await fs.rm(root, { recursive: true, force: true });
  });
});

describe('resolve-context --target hint block', () => {
  it('appends the hint with a memory note and honours the kill switch', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lanes-rc-'));
    // Isolated HOME: never read the developer's (possibly huge) global project registry.
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'lanes-home-'));
    try {
      await fs.mkdir(path.join(root, 'docs'));
      await fs.mkdir(path.join(root, 'src'));
      await fs.writeFile(path.join(root, 'src/a.js'), 'export const a = 1;\n');
      await fs.writeFile(path.join(root, 'docs/MEMORY.md'), '- Never inline src/a.js into callers; keep it separate\n');
      const script = path.resolve('template_project/.claude/ukit/index/resolve-context.mjs');
      const run = (flag) => promisify(execFile)('node', [script, '--root', root, '--target', 'src/a.js'], { env: { ...process.env, HOME: home, USERPROFILE: home, UKIT_EDIT_HINTS: flag } });
      const on = (await run('1')).stdout;
      expect(on).toContain('[ukit:context]');
      expect(on).toContain('[UKit edit-graph] src/a.js');
      expect(on).toContain('- [docs/MEMORY.md:1 | this file]');
      const off = (await run('0')).stdout;
      expect(off).toContain('[ukit:context]');
      expect(off).not.toContain('edit-graph');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
      await fs.rm(home, { recursive: true, force: true });
    }
  }, 30000);

  it('anchors a first-seen note on the real --target route; UKIT_MEMORY_VALIDITY=0 writes none', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'lanes-anc-home-'));
    const roots = [];
    const script = path.resolve('template_project/.claude/ukit/index/resolve-context.mjs');
    const project = async () => {
      const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lanes-anc-'));
      roots.push(root);
      await fs.mkdir(path.join(root, 'docs'));
      await fs.mkdir(path.join(root, 'src'));
      await fs.writeFile(path.join(root, 'src/a.js'), 'export const a = 1;\n');
      await fs.writeFile(path.join(root, 'docs/MEMORY.md'), '- Never inline src/a.js into callers; keep it separate\n');
      return root;
    };
    const run = (root, validity) => promisify(execFile)('node', [script, '--root', root, '--target', 'src/a.js'], {
      env: { ...process.env, HOME: home, USERPROFILE: home, UKIT_EDIT_HINTS: '1', UKIT_MEMORY_VALIDITY: validity },
    });
    const anchorsOf = async (root) => {
      try {
        return JSON.parse(await fs.readFile(path.join(root, '.ukit/storage/memory/v2/anchors.json'), 'utf8')).anchors;
      } catch { return null; }
    };
    try {
      const on = await project();
      await run(on, '1');
      const anchors = await anchorsOf(on);
      const keys = Object.keys(anchors ?? {});
      expect(keys).toHaveLength(1);
      expect(keys[0]).toMatch(/^md:docs\/MEMORY\.md:/);
      expect(Object.keys(anchors[keys[0]].files)).toEqual(['src/a.js']);

      const off = await project();
      await run(off, '0');
      expect(await anchorsOf(off)).toBeNull();
    } finally {
      for (const r of roots) await fs.rm(r, { recursive: true, force: true });
      await fs.rm(home, { recursive: true, force: true });
    }
  }, 30000);

  it('relativizes an absolute --target; a target outside the root stays silent', async () => {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lanes-abs-'));
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'lanes-abs-home-'));
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), 'lanes-abs-out-'));
    try {
      await fs.mkdir(path.join(root, 'docs'));
      await fs.mkdir(path.join(root, 'src'));
      await fs.writeFile(path.join(root, 'src/a.js'), 'export const a = 1;\n');
      await fs.writeFile(path.join(outside, 'o.js'), 'export const o = 1;\n');
      await fs.writeFile(path.join(root, 'docs/MEMORY.md'), '- Never inline src/a.js into callers; keep it separate\n');
      const script = path.resolve('template_project/.claude/ukit/index/resolve-context.mjs');
      const run = (target) => promisify(execFile)('node', [script, '--root', root, '--target', target], { env: { ...process.env, HOME: home, USERPROFILE: home, UKIT_EDIT_HINTS: '1' } });
      expect((await run(path.join(root, 'src/a.js'))).stdout).toContain('[UKit edit-graph] src/a.js');
      expect((await run(path.join(outside, 'o.js'))).stdout).not.toContain('edit-graph');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
      await fs.rm(home, { recursive: true, force: true });
      await fs.rm(outside, { recursive: true, force: true });
    }
  }, 30000);
});
