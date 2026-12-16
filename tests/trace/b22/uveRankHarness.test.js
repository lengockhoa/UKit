// @test-size medium
// b22 lane 1 (UVE-P2 local test-ranker evaluation harness). 3 cases; spawns the real harness in a temp git repo.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { buildDataset } from '../../../scripts/bench/uve-rank-eval.mjs';

const HARNESS = path.resolve('scripts/bench/uve-rank-eval.mjs');
const dirs = [];
afterAll(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } });
function repo(commits) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'b22-rank-')); dirs.push(d);
  git(d, 'init', '-q', '-b', 'main');
  let n = 0;
  for (const [msg, files] of commits) {
    for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
    n++; git(d, 'add', '-A'); git(d, 'commit', '-q', '-m', msg, '--date', `${1700000000 + n * 1000} +0000`);
  }
  return d;
}
const runHarness = (cwd) => {
  const r = spawnSync(process.execPath, [HARNESS], { cwd, encoding: 'utf8', timeout: 60_000 });
  expect(r.status).toBe(0);
  const dir = path.join(cwd, 'docs/release/uve-evidence');
  return JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => /^rank-eval-.*\.json$/.test(f))), 'utf8'));
};
const BASE = { 'src/a.js': 'export const a = 1;\n', 'src/b.js': 'export const b = 1;\n', 'tests/a.test.js': "import { a } from '../src/a.js';\n", 'tests/b.test.js': "import { b } from '../src/b.js';\n", 'tests/z.test.js': '// none\n' };
const HISTORY = [
  ['init', BASE],
  ['fix: a', { 'src/a.js': 'export const a = 2;\n', 'tests/a.test.js': "import { a } from '../src/a.js';\n// 2\n" }],
  ['feat: docs', { 'README.md': 'x\n' }],
  ['fix: b', { 'src/b.js': 'export const b = 2;\n', 'tests/b.test.js': "import { b } from '../src/b.js';\n// 2\n" }],
  ['fix: a again', { 'src/a.js': 'export const a = 3;\n', 'tests/a.test.js': "import { a } from '../src/a.js';\n// 3\n" }],
];

describe('UVE-P2 local test ranker evaluation harness', () => {
  it('the evaluation harness scores every ranking strategy on fix commits from git history and writes a recommendation', () => {
    // UVE-P2 L100
    const doc = runHarness(repo(HISTORY));
    expect(doc).toMatchObject({ measured: true, commitsScanned: 5, fixCommits: 3, evaluatedCommits: 3 });
    expect(Object.keys(doc.summary)).toEqual(['existing', 'random', 'shortest', 'dependency', 'history', 'combined']);
    for (const v of Object.values(doc.summary)) {
      expect(v.meanAPFD).toBeGreaterThan(0); expect(v.meanAPFD).toBeLessThanOrEqual(1);
      expect(Number.isFinite(v.meanFirstRelevantPercentile)).toBe(true);
    }
    expect(doc.summary.dependency.meanFirstRelevantPercentile).toBeCloseTo(1 / 3);
    expect(typeof doc.recommendation).toBe('string');
    // counterfactual: a history without fix commits evaluates nothing
    const none = runHarness(repo([['init', BASE], ['feat: more', { 'src/a.js': 'export const a = 5;\n' }]]));
    expect(none).toMatchObject({ fixCommits: 0, evaluatedCommits: 0 });
  });

  it('the harness evaluates chronologically: each fix row only sees failure history from earlier fixes', () => {
    // UVE-P2 L116
    const d = repo(HISTORY);
    const doc = runHarness(d);
    const order = git(d, 'log', '--first-parent', '--format=%H', '--reverse').trim().split('\n').map((s) => s.slice(0, 10));
    const fixes = order.filter((_, i) => /^fix/.test(HISTORY[i][0]));
    expect(doc.rows.map((r) => r.sha)).toEqual(fixes);
    expect(doc.rows.map((r) => r.priorFailureFiles)).toEqual([0, 1, 2]);
    // pure builder: history for commit i comes only from commits j<i; reversing the input changes what each row sees
    const commits = [1, 2, 3].map((ts) => ({ sha: `c${ts}`, ts, isFix: true }));
    const label = (c) => [`t${c.ts}.test.js`];
    const ds = buildDataset(commits, label);
    for (const r of ds) for (const t of Object.values(r.failuresBefore).flat()) expect(t).toBeLessThan(r.ts);
    expect(ds[0].failuresBefore).toEqual({});
    expect(buildDataset([...commits].reverse(), label)[0].failuresBefore).toEqual({});
    expect(buildDataset([...commits].reverse(), label)[2].failuresBefore).toEqual({ 't3.test.js': [3], 't2.test.js': [2] });
  });

  it('the ranker and its harness add no heavyweight inference runtime dependency', () => {
    // UVE-P2 L120
    const HEAVY = /^(onnxruntime(-node|-web)?|@tensorflow\/.+|torch|@xenova\/transformers|@huggingface\/transformers|node-llama-cpp|llama.*|@mlc-ai\/.+|ml5|brain\.js)$/;
    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf8'));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies });
    expect(deps.filter((d) => HEAVY.test(d))).toEqual([]);
    const rankSrc = fs.readFileSync(path.resolve('template_project/.claude/ukit/index/uve-rank.mjs'), 'utf8');
    const harnessSrc = fs.readFileSync(HARNESS, 'utf8');
    const bareImports = (s) => [...s.matchAll(/(?:from\s*|import\s*\(\s*|require\(\s*)['"]([^'".][^'"]*)['"]/g)].map((m) => m[1]).filter((x) => !x.startsWith('node:'));
    expect(bareImports(rankSrc)).toEqual([]); expect(bareImports(harnessSrc)).toEqual([]);
    // negative control: the matchers do detect a heavyweight runtime
    expect(['onnxruntime-node', '@tensorflow/tfjs-node', 'node-llama-cpp'].every((d) => HEAVY.test(d))).toBe(true);
    expect(bareImports("import ort from 'onnxruntime-node';")).toEqual(['onnxruntime-node']);
  });
});
