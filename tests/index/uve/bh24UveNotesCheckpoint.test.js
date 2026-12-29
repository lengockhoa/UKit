// @test-size small
// The environment note of a test says what the checkpoint was verified under, so the two only change together.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { buildPlan, commitVerified, recordEvidence } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { buildIndex, makeProject, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const made = [];
afterEach(() => { for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

const E = 'tests/e.test.js'; const F = 'tests/f.test.js';
const source = (n) => `export const a = ${n};\n`;
function project() {
  const p = makeProject({ '.gitignore': '.env\n', '.env': 'X=0\n', 'src/a.js': source(0), 'src/other.js': 'export const other = 1;\n', [E]: "import '../src/a.js';\n", [F]: '// standalone\n' });
  made.push(p.root);
  execFileSync('git', ['-C', p.root, 'init', '-q']);
  return p;
}
const plan = (p, { universe = [E, F], backend = 'native' } = {}) => buildPlan({ root: p.root, universe, changed: ['src/other.js'], index: buildIndex(p.root), lastEnv: null, impact: nativeProvesAll(universe, { backend, request: {} }) });
const status = (p) => plan(p).files[E].status;
const stored = async () => ({ persisted: true });
const commit = (p, planned, ran, store = stored, runner = {}) => commitVerified(p.root, planned, ran, ran, { runner, index: buildIndex(p.root), nativeImpactImpl: store });
// The first state is verified: its checkpoint and its notes.
const verified = async () => { const p = project(); expect((await commit(p, plan(p), [E, F])).committed).toBe(true); expect(status(p)).toBe('unaffected'); return p; };
const pass = (p, planned) => recordEvidence(p.root, planned, { runId: 'r1', fileResults: { [E]: { count: 1, failed: 0, passed: 1, skipped: 0, batchComplete: true, batchExit: 0, collectionError: false, durationMs: 1 } } }, [E], { index: buildIndex(p.root) });

describe('UVE environment notes and the checkpoint', () => {
  it.each([
    ['a run in which another test failed', (p) => plan(p)],
    ['a full run', () => null],
    ['a run without the native program', (p) => plan(p, { backend: 'js' })],
  ])('runs a test again when only %s passed it under the present environment', async (_, planned) => {
    const p = await verified();
    p.write('src/a.js', source(1)); p.write('.env', 'X=1\n');
    expect(pass(p, planned(p)).written).toBe(1);
    p.write('src/a.js', source(0)); // the checkpoint's source again, which never ran under X=1
    expect(status(p)).toBe('required');
  });

  it('notes the new environment once the checkpoint is committed', async () => {
    const p = await verified();
    p.write('.env', 'X=1\n');
    expect((await commit(p, plan(p), [E, F])).committed).toBe(true);
    expect(status(p)).toBe('unaffected');
  });

  it('leaves no note when the checkpoint is not committed', async () => {
    const p = await verified();
    expect((await commit(p, plan(p), [E, F], async () => { throw new Error('stopped'); })).committed).toBe(false);
    expect(status(p)).toBe('required');
  });

  it.each([
    ['a filtered run', {}],
    ['a run of another framework', { name: 'other', version: '1' }],
  ])('keeps the note of a test %s does not cover while its inputs are unchanged', async (_, runner) => {
    const p = await verified();
    expect((await commit(p, plan(p, { universe: [F] }), [F], stored, runner)).committed).toBe(true);
    expect(status(p)).toBe('unaffected');
  });

  it('drops the note of a test the run does not cover once its source moved', async () => {
    const p = await verified();
    p.write('src/a.js', source(1));
    expect((await commit(p, plan(p, { universe: [F] }), [F])).committed).toBe(true);
    expect(status(p)).toBe('required');
  });

  it('refuses a checkpoint planned before another run committed one', async () => {
    const p = await verified();
    const early = plan(p);
    p.write('.env', 'X=1\n');
    expect((await commit(p, plan(p), [E, F])).committed).toBe(true);
    expect(await commit(p, early, [F])).toMatchObject({ committed: false, reason: 'another run moved the verified state' });
  });
});
