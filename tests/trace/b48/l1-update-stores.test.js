// @test-size medium
// Lane 1: the verification engine inside the ordinary update. The real install pipeline, run again over a project whose
// verification stores are of this version, of an unknown version or damaged. Cases: 3
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openInstalledProject } from '../b27/_installedProject.js';
import { HISTORY_SCHEMA, checkVerificationStores, readHistory } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { TEST_INDEX_SCHEMA, readTestIndex } from '../../../template_project/.claude/ukit/index/uve-test-index.mjs';
import { readCoverageMap } from '../../../template_project/.claude/ukit/index/uve-coverage.mjs';
import { computeImpact, CHECKPOINT_SCHEMA } from '../../../template_project/.claude/ukit/index/lib/impact.mjs';
import { UVE_SCHEMA, readEvidence } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { InstallJournal } from '../../../src/core/installJournal.js';

let ctx; const KEY = 'a'.repeat(64);
const put = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); };
const at = (...p) => path.join(ctx.proj, '.ukit', 'storage', ...p);
const files = () => ({ environment: at('uve', 'env.json'), history: at('test-batches', 'history.json'), 'test index': at('test-batches', 'test-index-vitest.json'),
  'coverage map': at('uve', 'coverage.json'), 'impact checkpoint': at('uve', 'impact', 'cache', 'checkpoint-p.json'), evidence: at('uve', 'evidence', `${KEY}.json`) });
const statuses = async () => Object.fromEntries((await checkVerificationStores(ctx.proj)).map((s) => [s.store, s.status]));
/** One update through the real pipeline: what it had said and done at the moment it was about to be recorded as complete. */
async function update(version) {
  const seen = {}; const own = InstallJournal.prototype.complete;
  const spy = vi.spyOn(InstallJournal.prototype, 'complete').mockImplementation(async function complete() {
    seen.warned = console.warn.mock.calls.map(String).join('\n'); seen.env = JSON.parse(fs.readFileSync(files().environment, 'utf8'));
    return own.call(this);
  });
  try { await ctx.install(version); } finally { spy.mockRestore(); }
  return seen;
}
beforeAll(async () => { ctx = openInstalledProject('ukit-l1-stores-'); await ctx.install('9.9.0-l1a'); }, 120_000);
afterAll(() => ctx?.close());

describe('verification stores in the ordinary update', () => {
  it('UVE:441 UVE:446 stores of this version pass, and old state is migrated before the update counts as complete', async () => {
    const f = files();
    put(f.environment, { node: 'v1', platform: 'x' }); put(f.history, { files: { 'a.test.js': { ms: 5 } } }); put(f['test index'], { schema: TEST_INDEX_SCHEMA, files: {} });
    put(f['coverage map'], { version: 1, tests: {} }); put(f['impact checkpoint'], { schema: CHECKPOINT_SCHEMA }); put(f.evidence, { schema: UVE_SCHEMA, key: KEY });
    expect((await statuses()).environment).toBe('other-version'); // the unversioned state of an older product
    const seen = await update('9.9.0-l1b');
    expect(seen.env).toMatchObject({ schema: 1, migratedFrom: 0, env: { node: 'v1' } }); // already migrated at completion, not after it
    expect(seen.warned).not.toContain('test verification data');
    expect(Object.values(await statuses())).toEqual(Array(6).fill('current'));
    expect(readHistory(at('test-batches')).files['a.test.js'].ms).toBe(5); // and still used
  }, 120_000);

  it('UVE:446 before completing, the update names every store of another version, and leaves each one as it is', async () => {
    const f = files(); const odd = { ...Object.fromEntries(Object.keys(f).map((k) => [k, { schema: 99, files: { x: {} }, env: {}, key: KEY, result: 'pass' }])), 'coverage map': { version: 99, tests: { x: {} } } };
    for (const [k, file] of Object.entries(f)) put(file, odd[k]);
    const seen = await update('9.9.0-l1c');
    for (const k of Object.keys(f)) expect(seen.warned, k).toContain(`${k} (other-version)`);
    for (const [k, file] of Object.entries(f)) expect(JSON.parse(fs.readFileSync(file, 'utf8')), k).toEqual(odd[k]);
    put(f.history, '{"files":'); expect(await statuses()).toMatchObject({ history: 'unreadable', evidence: 'other-version' });
  }, 120_000);

  it('UVE:446 what the update calls incompatible is what the readers refuse', () => {
    const f = files(); put(f.history, { schema: HISTORY_SCHEMA + 1, files: { x: {} } });
    expect(readHistory(at('test-batches'))).toEqual({ files: {} });
    expect(readTestIndex(at('test-batches'), 'vitest').files).toEqual({});
    expect(readCoverageMap(ctx.proj)).toBeNull();
    expect(readEvidence(ctx.proj, KEY)).toEqual({ ok: false, reason: 'schema-mismatch' });
    const r = computeImpact({ root: ctx.proj, projectId: 'p', stateDir: at('uve', 'impact'), changed: [], edges: [], testsMap: [], files: [], universe: [] });
    expect(JSON.stringify(r)).toContain('schema-incompatible');
  });
});
