// Batch 22 lane 4: UVE sees uncommitted (staged + unstaged) and untracked files, and its evidence identity is the
// working-tree content, not the Git commit: an uncommitted edit at the same HEAD invalidates reuse.
// Category: integration (real git in a tmp fixture repo, torn down). 2 cases.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  gitChangedFiles, buildPlan as buildPlanRaw, buildGraph, createHasher, sharedInputs, evidenceKey, writeEvidence, projectId, UVE_SCHEMA,
} from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject, universeOf, BASIC, withNative } from '../../helpers/uveFixture.mjs';

const buildPlan = withNative(buildPlanRaw);
const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });

function gitProject() {
  const p = makeProject({ ...BASIC, '.gitignore': '.ukit\nignored.log\n' });
  projects.push(p);
  const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8' });
  g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'x');
  g('add', '-A'); g('commit', '-qm', 'base');
  return { p, g, head: () => g('rev-parse', 'HEAD').stdout.trim() };
}

describe('UVE working-tree state beyond the commit (b22 l4)', () => {
  // UVE-P2 L304
  it('the changed set includes staged, unstaged and untracked files and omits clean and ignored ones', () => {
    const { p, g, head } = gitProject();
    const base = head();
    expect(gitChangedFiles(p.root).files).toEqual([]); // counterfactual: a clean tree reports nothing
    p.write('src/mid.js', "import { leaf } from './leaf.js';\nexport const mid = leaf + 2;\n"); g('add', 'src/mid.js'); // staged
    p.write('src/leaf.js', 'export const leaf = 5;\n'); // unstaged
    p.write('src/fresh.js', 'export const fresh = 1;\n'); // untracked
    p.write('ignored.log', 'noise\n'); // ignored
    const r = gitChangedFiles(p.root);
    expect(r).toMatchObject({ ok: true, base: 'HEAD', head: base });
    expect(r.files).toEqual(['src/fresh.js', 'src/leaf.js', 'src/mid.js']);
    expect(r.files).not.toContain('src/other.js');
    expect(r.files).not.toContain('ignored.log');
  });

  // UVE-P2 L305
  it('an uncommitted edit at the same HEAD and same changed-file list invalidates cached evidence', () => {
    const { p, head } = gitProject();
    const base = head();
    p.write('src/leaf.js', 'export const leaf = 2;\n'); // uncommitted state E1
    const plan = () => buildPlan({ root: p.root, universe: universeOf(p.root), changed: gitChangedFiles(p.root).files, index: p.index(), lastEnv: null });
    const h = createHasher(p.root);
    const key = evidenceKey('tests/b.test.js', buildGraph(p.root, p.index()), h, sharedInputs(p.root, h, {}));
    writeEvidence(p.root, { schema: UVE_SCHEMA, key, testFile: 'tests/b.test.js', result: 'pass', durationMs: 1, candidate: 'c', createdAt: new Date().toISOString(),
      receipt: { runId: 'r1', exitCode: 0, resultCount: 1, projectId: projectId(p.root), partial: false } });
    const before = plan();
    expect(before.files['tests/b.test.js'].status).toBe('cached'); // counterfactual: evidence for E1 is reused on E1
    p.write('src/leaf.js', 'export const leaf = 3;\n'); // uncommitted state E2: same commit, same changed paths
    expect(head()).toBe(base);
    expect(gitChangedFiles(p.root).files).toEqual(['src/leaf.js']);
    const after = plan();
    expect(after.files['tests/b.test.js'].status).toBe('required');
    expect(before.files['tests/b.test.js'].key).toBe(key);
    expect(after.files['tests/b.test.js'].key).toMatch(/^[0-9a-f]{64}$/);
    expect(after.files['tests/b.test.js'].key).not.toBe(key);
  });
});
