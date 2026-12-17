// @test-size small
// b29 lane D3 (CG rows, verify-context/impact-context): the integrated impact result only accepts
// dependents that are VERIFIED — a caller counts with proof (an import edge into the changed file)
// while a name-only match is reported as unverifiedImpact instead of pretending caller knowledge,
// and a dependent that no longer exists on disk is dropped before the result is accepted (stale
// guard); the reviewer sees the exact work under review plus the effective master — the declared
// mirror pair maps the changed source to its installed runtime mirror in BOTH directions, so the
// governing source is never hidden behind the mirror. Real index artifacts (the index's own
// persisted state format) in a temp project; no gateway anywhere. 2 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkRoot } from './_d3-helpers.js';
import { resolveImpactContext } from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';

let root;
beforeEach(() => { root = mkRoot('ukit-b29d3-imp-'); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const SOURCE = 'src/index/buildIndex.js';
const MIRROR = 'template_project/.claude/ukit/index/lib/index-core.mjs';
const mk = (rel, content = 'export const x = 1;\n') => {
  fs.mkdirSync(path.join(root, path.dirname(rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), content);
};
// the index's own persisted artifact format: { items: [...] } under .cache/index/.
const artifact = (name, items) => {
  fs.mkdirSync(path.join(root, '.cache', 'index'), { recursive: true });
  fs.writeFileSync(path.join(root, '.cache', 'index', name), JSON.stringify({ items }));
};

describe('b29 D3: impact result accepts only verified dependents and surfaces the governing source', () => {
  it('[V5-07:278] dependents are verified before acceptance — a caller counts only with its import proof, a name-only match is reported unverified, and the reviewer sees the exact changed file together with its effective installed master (declared mirror counterpart)', async () => {
    mk(SOURCE);
    mk(MIRROR);
    mk('src/app.js');
    mk('src/app.test.js');
    mk('src/other.js');
    artifact('calls.json', [
      { filePath: 'src/app.js', symbol: 'callBuild', calls: ['buildIndex'] },
      { filePath: 'src/app.test.js', symbol: 'testBuild', calls: ['buildIndex'] },
      { filePath: 'src/other.js', symbol: 'otherSym', calls: ['buildIndex'] },
    ]);
    // only src/app.js and the test importer carry an import edge into the changed file (the edge
    // resolves relative to the importing file's directory); src/other.js merely mentions the symbol.
    artifact('imports.json', [
      { from: 'src/app.js', to: './index/buildIndex.js' },
      { from: 'src/app.test.js', to: '../src/index/buildIndex.js' },
    ]);
    artifact('files.json', [{ filePath: SOURCE }, { filePath: 'src/app.js' }, { filePath: 'src/other.js' }]);
    artifact('symbols.json', [{ filePath: SOURCE, name: 'buildIndex', type: 'function' }]);
    const impact = await resolveImpactContext({ rootDir: root, changedFiles: [SOURCE], changedSymbols: ['buildIndex'] });
    // verified dependent: the caller with the import edge is accepted, with its exact proof…
    expect(impact.callers).toContainEqual({ filePath: 'src/app.js', symbol: 'callBuild', reason: 'calls buildIndex' });
    expect(impact.importers).toEqual(['src/app.js', 'src/app.test.js']);
    // …while the name-only match is reported as UNVERIFIED impact — never as caller knowledge.
    expect(impact.unverifiedImpact).toEqual(['src/other.js']);
    expect(impact.callers.map((c) => c.filePath)).not.toContain('src/other.js');
    // the test dependent is surfaced so the affected dependents can actually be verified.
    expect(impact.relatedTests).toContain('src/app.test.js');
    // the reviewer sees the exact work under review (the changed file) AND the effective master:
    // the declared mirror pair names the installed runtime mirror that embeds this source's behavior.
    expect(impact.changedFiles).toEqual([SOURCE]);
    expect(impact.mirrorCounterparts).toEqual([
      { filePath: MIRROR, reason: 'installed index-core mirror embeds source index behavior', source: SOURCE },
    ]);
    expect(impact.explanations.mirrorCounterparts).toEqual([`${SOURCE} -> ${MIRROR}`]);
  });

  it('[V5-14:255] effective selection follows the actual governing source: the declared mirror pair resolves in BOTH directions, and a dependent that no longer exists on disk is verified away before the result is accepted', async () => {
    mk(MIRROR);
    mk('src/live.js');
    // src/gone.js is indexed as a dependent but was deleted from the working tree.
    artifact('calls.json', [
      { filePath: 'src/live.js', symbol: 'useCore', calls: ['indexCoreFn'] },
      { filePath: 'src/gone.js', symbol: 'oldCore', calls: ['indexCoreFn'] },
    ]);
    artifact('imports.json', [
      { from: 'src/live.js', to: '../template_project/.claude/ukit/index/lib/index-core.mjs' },
      { from: 'src/gone.js', to: '../template_project/.claude/ukit/index/lib/index-core.mjs' },
    ]);
    artifact('files.json', [{ filePath: MIRROR }, { filePath: 'src/gone.js' }]);
    artifact('symbols.json', [{ filePath: MIRROR, name: 'indexCoreFn', type: 'function' }]);
    // changing the installed MIRROR surfaces the governing SOURCE as the counterpart — the pair is
    // declared once and holds in both directions (the installed mirror is the runtime carrier of
    // several source modules, so every declared pair that names the mirror resolves here), so the
    // selection always names the master.
    const fromMirror = await resolveImpactContext({ rootDir: root, changedFiles: [MIRROR], changedSymbols: ['indexCoreFn'] });
    expect(fromMirror.mirrorCounterparts).toContainEqual({
      filePath: SOURCE, reason: 'installed index-core mirror embeds source index behavior', source: MIRROR,
    });
    expect(fromMirror.mirrorCounterparts).toHaveLength(4);
    expect(fromMirror.explanations.mirrorCounterparts).toContain(`${MIRROR} -> ${SOURCE}`);
    // the dependent that no longer exists is verified against the working tree BEFORE acceptance:
    // it appears in no accepted list (callers/importers/unverified), the live dependent does.
    expect(fromMirror.callers).toEqual([{ filePath: 'src/live.js', symbol: 'useCore', reason: 'calls indexCoreFn' }]);
    expect(fromMirror.importers).toEqual(['src/live.js']);
    expect(fromMirror.unverifiedImpact).toEqual([]);
    expect(JSON.stringify(fromMirror.callers + fromMirror.importers + fromMirror.unverifiedImpact)).not.toContain('src/gone.js');
    // and the reverse direction: changing the source names the installed mirror again.
    mk(SOURCE);
    const fromSource = await resolveImpactContext({ rootDir: root, changedFiles: [SOURCE] });
    expect(fromSource.mirrorCounterparts.map((m) => m.filePath)).toContain(MIRROR);
  });
});
