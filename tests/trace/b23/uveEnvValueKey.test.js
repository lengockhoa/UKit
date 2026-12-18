// @test-size small
// Proves allowlisted env VALUES (hashed, never raw) change the evidence key and defeat cached reuse; unrelated vars do not. 2 cases.
import { describe, it, expect, afterEach } from 'vitest';
import { buildPlan, recordEvidence, buildGraph, createHasher, sharedInputs, evidenceKey } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = []; const saved = {};
const setEnv = (k, v) => { if (!(k in saved)) saved[k] = process.env[k]; if (v === undefined) delete process.env[k]; else process.env[k] = v; };
afterEach(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; delete saved[k]; } while (projects.length) projects.pop().cleanup(); });
const mk = () => { const p = makeProject(BASIC); projects.push(p); return p; };
const keyOf = (p) => { const h = createHasher(p.root); return evidenceKey('tests/b.test.js', buildGraph(p.root, p.index()), h, sharedInputs(p.root, h, undefined)); };
const plan = (p) => buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: p.index(), lastEnv: null, impact: nativeProvesAll(universeOf(p.root)) });

describe('env value key (b23)', () => {
  it('env value change of an allowlisted variable changes the key without exposing the raw value; unrelated change does not', () => {
    const p = mk();
    setEnv('NODE_ENV', 'test'); const a = keyOf(p);
    setEnv('NODE_ENV', 'production'); const b = keyOf(p);
    expect(b).not.toBe(a);
    setEnv('NODE_OPTIONS', '--secret-token=hunter2'); const h = createHasher(p.root);
    expect(JSON.stringify(sharedInputs(p.root, h))).not.toContain('hunter2');
    setEnv('NODE_ENV', 'production'); setEnv('NODE_OPTIONS', undefined);
    const c = keyOf(p); setEnv('W23_UNRELATED', 'x'); expect(keyOf(p)).toBe(c);
    setEnv('W23_UNRELATED', 'y'); expect(keyOf(p)).toBe(c);
  });
  it('cached evidence recorded under NODE_ENV=test is not reused after NODE_ENV=production', () => {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
    setEnv('NODE_ENV', 'test');
    const pl = plan(p);
    recordEvidence(p.root, pl, { runId: 'r', fileResults: { 'tests/b.test.js': { count: 2, passed: 2, failed: 0, batchComplete: true, batchExit: 0, durationMs: 4 } } }, ['tests/b.test.js'], { index: p.index() });
    expect(plan(p).files['tests/b.test.js'].status).toBe('cached');
    setEnv('NODE_ENV', 'production');
    expect(plan(p).files['tests/b.test.js'].status).toBe('required');
  });
});
