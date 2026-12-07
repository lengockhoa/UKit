import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildPlan, recordEvidence, evidenceDir } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC } from '../../helpers/uveFixture.mjs';

const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const okResult = () => ({ count: 1, passed: 1, failed: 0, collectionError: false, batchComplete: true, batchExit: 0, durationMs: 5 });
const count = (p) => { try { return fs.readdirSync(evidenceDir(p.root)).length; } catch { return 0; } };

describe('mid-run invalidation', () => {
  it('file edited between plan and record: no evidence for the tests whose input changed', () => {
    const p = makeProject(BASIC); projects.push(p); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const idx = p.index();
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: idx, lastEnv: null });
    p.write('src/leaf.js', 'export const leaf = 3; // edited mid-run\n');
    const summary = { runId: 'r1', fileResults: { 'tests/a.test.js': okResult(), 'tests/c.test.js': okResult() } };
    const r = recordEvidence(p.root, pl, summary, ['tests/a.test.js', 'tests/c.test.js'], { index: idx });
    expect(r.invalidated).toContain('tests/a.test.js');
    expect(count(p)).toBe(r.written);
    const written = fs.readdirSync(evidenceDir(p.root)).map((f) => JSON.parse(fs.readFileSync(path.join(evidenceDir(p.root), f), 'utf8')).testFile);
    expect(written).not.toContain('tests/a.test.js');
  });
  it('unchanged tree: evidence is written normally', () => {
    const p = makeProject(BASIC); projects.push(p); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const idx = p.index();
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: idx, lastEnv: null });
    const r = recordEvidence(p.root, pl, { runId: 'r2', fileResults: { 'tests/a.test.js': okResult() } }, ['tests/a.test.js'], { index: idx });
    expect(r.written).toBe(1); expect(r.invalidated).toEqual([]);
  });
  it('test file itself edited mid-run is also invalidated', () => {
    const p = makeProject(BASIC); projects.push(p); p.write('src/leaf.js', 'export const leaf = 2;\n');
    const idx = p.index();
    const pl = buildPlan({ root: p.root, universe: universeOf(p.root), changed: ['src/leaf.js'], index: idx, lastEnv: null });
    p.write('tests/a.test.js', "import { leaf } from '../src/leaf.js';\n// edited\n");
    const r = recordEvidence(p.root, pl, { runId: 'r3', fileResults: { 'tests/a.test.js': okResult() } }, ['tests/a.test.js'], { index: idx });
    expect(r.written).toBe(0); expect(r.invalidated).toEqual(['tests/a.test.js']);
  });
});
