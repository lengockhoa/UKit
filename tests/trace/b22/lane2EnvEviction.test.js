// @test-size medium
// Batch 22 lane 2: UVE cache vs runtime/ABI change (env.json written by the product) and evidence eviction. 5 cases, temp fs only.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildPlan, recordEvidence, readEvidence, evidenceDir } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, nativeProvesAll } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const mk = () => { const p = makeProject(BASIC); projects.push(p); return p; };
const ok = { count: 2, passed: 2, failed: 0, batchComplete: true, batchExit: 0, durationMs: 4 };
const plan = (p, changed, extra = {}) => buildPlan({ root: p.root, universe: universeOf(p.root), changed, index: p.index(), impact: nativeProvesAll(universeOf(p.root)), ...extra });
const record = (p, pl, files, opts = {}) => recordEvidence(p.root, pl, { runId: 'run-1', fileResults: Object.fromEntries(files.map((f) => [f, ok])) }, files, { index: p.index(), ...opts });
const envFile = (p) => path.join(p.root, '.ukit', 'storage', 'uve', 'env.json');

// Records passing evidence for a/b (which also persists the real env fingerprint), then edits one fingerprint field of env.json.
function recordedThenEnvEdited(field, value) {
  const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n');
  record(p, plan(p, ['src/leaf.js'], { lastEnv: null }), ['tests/a.test.js', 'tests/b.test.js']);
  const before = plan(p, ['src/leaf.js']); // lastEnv read from the product-written env.json
  const env = JSON.parse(fs.readFileSync(envFile(p), 'utf8'));
  expect(env.schema).toBe(1); // the product writes the fingerprint versioned: { schema, env }
  expect(env.env[field]).toBe({ modules: process.versions.modules, node: process.version.split('.')[0], platform: process.platform }[field]);
  fs.writeFileSync(envFile(p), JSON.stringify({ ...env, env: { ...env.env, [field]: value } }));
  return { before, after: plan(p, ['src/leaf.js']) };
}

describe('runtime / native ABI change invalidates cached evidence', () => {
  it('evidence recorded under another Node native ABI (process.versions.modules) is not reused: every test is required', () => {
    // UVE-P2 L071, UVE-P2 L337
    const { before, after } = recordedThenEnvEdited('modules', '1');
    expect(before.files['tests/a.test.js'].status).toBe('cached'); // counterfactual: same ABI reuses the evidence
    expect(before.files['tests/b.test.js'].status).toBe('cached');
    for (const f of universeOf(projects[0].root)) expect(after.files[f].status).toBe('required');
    expect(JSON.stringify(after.files['tests/a.test.js'].reasons)).toMatch(/environment-changed.*modules/);
  });
  it('evidence recorded under another Node major version is not reused: every test is required', () => {
    // UVE-P2 L338
    const { before, after } = recordedThenEnvEdited('node', 'v0');
    expect(before.counts.cached).toBe(2);
    expect(after.counts.cached).toBe(0);
    expect(after.counts.required).toBe(universeOf(projects[0].root).length);
    expect(JSON.stringify(after.files['tests/b.test.js'].reasons)).toMatch(/environment-changed.*v0/);
  });
  it('evidence recorded on another platform fingerprint is not reused: every test is required', () => {
    // UVE-P2 L336
    const other = process.platform === 'win32' ? 'linux' : 'win32';
    const { before, after } = recordedThenEnvEdited('platform', other);
    expect(before.counts.cached).toBe(2);
    expect(after.counts.cached).toBe(0);
    expect(after.counts.required).toBe(universeOf(projects[0].root).length);
    expect(JSON.stringify(after.files['tests/a.test.js'].reasons)).toContain(other);
  });
});

describe('evidence eviction when the store is over its cap', () => {
  // a, b and c are all affected by the change; a/b recorded first and aged, then a is read (LRU touch), then c is recorded.
  function scenario(max) {
    const p = mk(); p.write('src/leaf.js', 'export const leaf = 2;\n'); p.write('src/other.js', 'export const other = 2;\n');
    const changed = ['src/leaf.js', 'src/other.js'];
    const pl = plan(p, changed, { lastEnv: null });
    for (const f of ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js']) expect(pl.files[f].status).toBe('required');
    expect(record(p, pl, ['tests/a.test.js', 'tests/b.test.js'], { max: 10 }).written).toBe(2);
    const fileOf = (f) => path.join(evidenceDir(p.root), `${pl.files[f].key}.json`);
    fs.utimesSync(fileOf('tests/a.test.js'), new Date(1_000_000), new Date(1_000_000));
    fs.utimesSync(fileOf('tests/b.test.js'), new Date(2_000_000), new Date(2_000_000));
    expect(readEvidence(p.root, pl.files['tests/a.test.js'].key).ok).toBe(true); // reuse refreshes a's recency
    expect(record(p, pl, ['tests/c.test.js'], { max }).written).toBe(1);
    return { p, after: plan(p, changed, { lastEnv: null }), files: fs.readdirSync(evidenceDir(p.root)).filter((n) => n.endsWith('.json')) };
  }
  it('over the cap the least recently used record is evicted and its test becomes required, never falsely cached', () => {
    // UVE-P2 L342
    const { after, files } = scenario(2);
    expect(files.length).toBe(2);
    expect(after.files['tests/b.test.js'].status).toBe('required');
    expect(after.files['tests/a.test.js'].status).toBe('cached');
    expect(after.files['tests/c.test.js'].status).toBe('cached');
  });
  it('under the cap nothing is evicted (counterfactual)', () => {
    // UVE-P2 L342
    const { after, files } = scenario(10);
    expect(files.length).toBe(3);
    for (const f of ['tests/a.test.js', 'tests/b.test.js', 'tests/c.test.js']) expect(after.files[f].status).toBe('cached');
  });
});
