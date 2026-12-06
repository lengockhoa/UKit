// project-intel.mjs: incremental refresh, rename-stable identity, deterministic semantic diff.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { collect, matchComponents, semanticDiff } from '../../template_project/.claude/ukit/index/project-intel.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pi-id-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const w = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const mv = (a, b) => { fs.mkdirSync(path.dirname(path.join(root, b)), { recursive: true }); fs.renameSync(path.join(root, a), path.join(root, b)); };

function repo() {
  w('package.json', JSON.stringify({ name: 'demo', version: '1.0.0', dependencies: { express: '^4.0.0' } }));
  w('src/billing/invoice.js', 'export function invoice() { return 1; }\n');
  w('src/billing/tax.js', 'export function tax() { return 2; }\n');
  w('src/server/index.js', 'export function start() { return 1; }\n');
  w('src/server/routes.js', 'export function route() { return 2; }\n');
}
const strip = (f) => f.components.map(({ _marker, ...c }) => c);

describe('incremental refresh', () => {
  it('reuses unchanged components (not recomputed) and equals a full rebuild', () => {
    repo();
    const prev = collect(root);
    for (const c of prev.components) c._marker = 'reused';
    w('src/server/routes.js', 'export function route() { return 3; }\n');
    const inc = collect(root, { previous: prev });
    const byPath = Object.fromEntries(inc.components.map((c) => [c.path, c]));
    expect(byPath['src/billing']._marker).toBe('reused');
    expect(byPath['src/server']._marker).toBeUndefined();
    expect(strip(inc)).toEqual(strip(collect(root)));
  });

  it('a malformed previous is ignored', () => {
    repo();
    expect(collect(root, { previous: { components: 'x' } }).components).toHaveLength(2);
  });
});

describe('stable identity across rename/move', () => {
  it('moved directory keeps the component, reported as moved not removed+added', () => {
    repo();
    const a = collect(root);
    mv('src/billing/invoice.js', 'src/payments/invoice.js');
    mv('src/billing/tax.js', 'src/payments/tax.js');
    const b = collect(root);
    const m = matchComponents(a.components, b.components);
    expect(m.removed).toEqual([]);
    expect(m.added).toEqual([]);
    expect(m.pairs).toContainEqual({ before: 'src-billing', after: 'src-payments', method: 'content', confidence: 0.95 });
    const d = semanticDiff(a, b);
    expect(d.components.moved).toEqual([{ id: 'src-billing', from: 'src/billing', to: 'src/payments', method: 'content' }]);
    expect(d.components.added).toEqual([]);
    expect(d.components.removed).toEqual([]);
  });

  it('moved and edited keeps identity via structure fingerprint', () => {
    repo();
    const a = collect(root);
    mv('src/billing/invoice.js', 'src/payments/invoice.js');
    mv('src/billing/tax.js', 'src/payments/tax.js');
    w('src/payments/tax.js', 'export function tax() { return 99; }\n');
    const d = semanticDiff(a, collect(root));
    expect(d.components.moved[0]).toMatchObject({ id: 'src-billing', to: 'src/payments', method: 'structure' });
    expect(d.components.changed).toEqual([{ id: 'src-billing' }]);
  });

  it('ambiguous copies are not force-matched', () => {
    repo();
    const a = collect(root);
    for (const n of ['x', 'y']) { w(`src/${n}/invoice.js`, 'export function invoice() { return 1; }\n'); w(`src/${n}/tax.js`, 'export function tax() { return 2; }\n'); }
    fs.rmSync(path.join(root, 'src/billing'), { recursive: true });
    const m = matchComponents(a.components, collect(root).components);
    expect(m.pairs.find((p) => p.before === 'src-billing')).toBeUndefined();
  });
});

describe('semanticDiff', () => {
  it('reports added/removed/changed components, deps and entry points deterministically', () => {
    repo();
    const a = collect(root);
    w('src/extra/a.js', 'export const a = 1;\n');
    w('src/extra/b.js', 'export const b = 1;\n');
    fs.rmSync(path.join(root, 'src/server'), { recursive: true });
    w('src/billing/tax.js', 'export function tax() { return 5; }\n');
    w('package.json', JSON.stringify({ name: 'demo', version: '1.0.0', main: 'src/billing/invoice.js', dependencies: { express: '^5.0.0', zod: '^3.0.0' } }));
    const b = collect(root);
    const d = semanticDiff(a, b);
    expect(d.components.added.map((c) => c.id)).toEqual(['src-extra']);
    expect(d.components.removed.map((c) => c.id)).toEqual(['src-server']);
    expect(d.components.changed).toEqual([{ id: 'src-billing' }]);
    expect(d.dependencies.added).toHaveLength(1);
    expect(d.dependencies.changed).toHaveLength(1);
    expect(d.publicSurface.added.some((k) => k.startsWith('main:'))).toBe(true);
    expect(JSON.stringify(semanticDiff(a, b))).toBe(JSON.stringify(d));
  });

  it('identical snapshots produce an empty diff', () => {
    repo();
    const a = collect(root);
    const d = semanticDiff(a, collect(root));
    expect(d.components).toEqual({ added: [], removed: [], moved: [], changed: [] });
  });
});
