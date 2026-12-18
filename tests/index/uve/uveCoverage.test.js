import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { coverageSeeds, collectCoverage, executedFiles, hashFile } from '../../../template_project/.claude/ukit/index/uve-coverage.mjs';

const dirs = [];
function tmp() { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uvecov-'))); dirs.push(d); return d; }
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const write = (root, rel, s) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), s); };

function mapFor(root, sources) {
  return { version: 1, tests: { 't.test.js': { testHash: hashFile(root, 't.test.js'), sources: Object.fromEntries(sources.map((s) => [s, hashFile(root, s)])) } } };
}

describe('coverageSeeds (pure)', () => {
  it('seeds a test that executed the changed file', () => {
    const r = tmp(); write(r, 't.test.js', 'x'); write(r, 'src/a.js', 'a');
    const m = mapFor(r, ['src/a.js']);
    write(r, 'src/a.js', 'a2'); // the change itself is expected
    const s = coverageSeeds({ root: r, changedFiles: ['src/a.js'], coverageMap: m });
    expect(s.map((x) => x.test)).toEqual(['t.test.js']);
    expect(s[0].reason).toContain('src/a.js');
  });
  it('unrelated change yields no seeds; add-only (no unaffected output)', () => {
    const r = tmp(); write(r, 't.test.js', 'x'); write(r, 'src/a.js', 'a');
    const s = coverageSeeds({ root: r, changedFiles: ['src/other.js'], coverageMap: mapFor(r, ['src/a.js']) });
    expect(s).toEqual([]);
    expect(Object.keys(s)).not.toContain('unaffected');
  });
  it('stale: test edited since the run is ignored', () => {
    const r = tmp(); write(r, 't.test.js', 'x'); write(r, 'src/a.js', 'a');
    const m = mapFor(r, ['src/a.js']); write(r, 't.test.js', 'y');
    expect(coverageSeeds({ root: r, changedFiles: ['src/a.js'], coverageMap: m })).toEqual([]);
  });
  it('stale: unchanged-per-git source that drifted invalidates the entry', () => {
    const r = tmp(); write(r, 't.test.js', 'x'); write(r, 'src/a.js', 'a'); write(r, 'src/b.js', 'b');
    const m = mapFor(r, ['src/a.js', 'src/b.js']); write(r, 'src/b.js', 'b2');
    expect(coverageSeeds({ root: r, changedFiles: ['src/a.js'], coverageMap: m })).toEqual([]);
  });
  it('malformed or missing map is safe (no seeds)', () => {
    const r = tmp();
    expect(coverageSeeds({ root: r, changedFiles: ['a'], coverageMap: null })).toEqual([]);
    expect(coverageSeeds({ root: r, changedFiles: ['a'], coverageMap: { version: 9 } })).toEqual([]);
  });
});

describe('collectCoverage (real NODE_V8_COVERAGE)', () => {
  it('maps a test run to executed source files, ignoring node_modules/node:', () => {
    const r = tmp();
    write(r, 'package.json', '{"type":"module"}');
    write(r, 'src/dyn.js', 'export const d = 1;\n');
    write(r, 'src/unused.js', 'export const u = 1;\n');
    write(r, 'tests/t.test.js', "const m = ['..','src','dyn.js'].join('/');\nawait import('../' + m.slice(3));\n");
    const cov = path.join(r, '.cov');
    const res = spawnSync(process.execPath, ['tests/t.test.js'], { cwd: r, env: { ...process.env, NODE_V8_COVERAGE: cov }, encoding: 'utf8' });
    expect(res.status).toBe(0);
    const ex = executedFiles({ root: r, coverageDir: cov });
    expect(ex).toContain('src/dyn.js');
    expect(ex).not.toContain('src/unused.js');
    const map = collectCoverage({ root: r, runs: [{ testFile: 'tests/t.test.js', coverageDir: cov }] });
    expect(Object.keys(map.tests['tests/t.test.js'].sources)).toEqual(['src/dyn.js']);
    expect(coverageSeeds({ root: r, changedFiles: ['src/dyn.js'], coverageMap: map }).length).toBe(1);
    write(r, 'tests/t.test.js', '// edited\n');
    expect(coverageSeeds({ root: r, changedFiles: ['src/dyn.js'], coverageMap: map })).toEqual([]);
  });
});
