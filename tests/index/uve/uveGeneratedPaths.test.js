import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan as buildPlanRaw, isGeneratedPath } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, withNative } from '../../helpers/uveFixture.mjs';
const buildPlan = withNative(buildPlanRaw);

const projects = [];
const mk = () => { const p = makeProject(BASIC); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const plan = (p, changed) => buildPlan({ root: p.root, universe: universeOf(p.root), changed, index: p.index(), lastEnv: null });

describe('UKit-generated non-input paths', () => {
  it.each(['docs/memory/topics/a.md', '.cache/index/imports.json', '.ukit/storage/uve/env.json', '.ukit/storage/test-batches/history.json'])('%s is generated', (f) => expect(isGeneratedPath(f)).toBe(true));
  it.each(['.ukit/storage/config.json', 'docs/other.md', 'docs/memory/MEMORY.md', 'src/x.js', 'cache/x'])('%s is NOT generated', (f) => expect(isGeneratedPath(f)).toBe(false));
  it('generated-path change alone selects nothing extra', () => {
    const p = mk(); const pl = plan(p, ['docs/memory/topics/x.md', '.cache/index/meta.json', '.ukit/storage/uve/env.json']);
    expect(pl.forcedAll).toBeNull(); expect(pl.counts).toMatchObject({ required: 0, unaffected: 4 });
    expect(pl.ignoredGenerated).toHaveLength(3);
  });
  it('generated dirt alongside a real change does not widen the selection', () => {
    const p = mk(); p.write('src/other.js', 'export const other = 2;\n');
    const pl = plan(p, ['src/other.js', 'docs/memory/topics/x.md']);
    expect(pl.counts).toMatchObject({ required: 1, unaffected: 3 });
  });
  it('an unknown non-generated path still selects all', () => {
    const p = mk(); const pl = plan(p, ['docs/unknown/random.md']);
    expect(pl.forcedAll[0]).toMatch(/changed-not-in-import-graph/); expect(pl.counts.required).toBe(4);
  });
  it('.ukit/storage/config.json change stays conservative', () => {
    const p = mk(); expect(plan(p, ['.ukit/storage/config.json']).counts.required).toBe(4);
  });
});

describe('index consistency check', () => {
  it('imports.json older than meta (incremental refresh) is accepted; newer or schema skew is rejected', async () => {
    const fs = await import('node:fs'); const path = await import('node:path');
    const { loadIndex } = await import('../../../template_project/.claude/ukit/index/uve.mjs');
    const p = mk(); const d = path.join(p.root, '.cache', 'index'); fs.mkdirSync(d, { recursive: true });
    const w = (n, o) => fs.writeFileSync(path.join(d, `${n}.json`), JSON.stringify(o));
    w('files', { items: [] });
    const at = (ms) => new Date(Date.parse('2026-01-01T00:00:00Z') + ms).toISOString();
    w('meta', { schemaVersion: 13, generatedAt: at(5000) }); w('imports', { schemaVersion: 13, generatedAt: at(0), items: [] });
    expect(loadIndex(p.root).ok).toBe(true);
    w('imports', { schemaVersion: 13, generatedAt: at(9000), items: [] }); expect(loadIndex(p.root).ok).toBe(false);
    w('imports', { schemaVersion: 12, generatedAt: at(0), items: [] }); expect(loadIndex(p.root).ok).toBe(false);
  });
});
