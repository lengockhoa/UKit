import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

// Scenario G (+ A/B routing, F rendered parity): a freshly installed consumer project inherits the
// test-engineering policy and its tools. Deterministic install + CLI runs only — no live host session.
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const POLICY = 'Design tests for how they will run';
let root;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-test-policy-'));
  await runInstallPipeline({
    packageVersion: '0.1.0-test',
    dryRun: false,
    pathConfig: {
      projectRoot: root,
      templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
      manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
      installMetaPath: path.join(root, '.claude', 'ukit', '.ukit', 'install.json'),
      backupRoot: path.join(root, '.claude', 'ukit', '.ukit', 'backups'),
    },
  });
}, 120_000);
afterAll(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); });

const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

describe('scenario G — installed consumer inherits the test-engineering standard', () => {
  it('every engine contract carries the design-before-writing rule (Claude Code, Codex, omp)', () => {
    expect(read('CLAUDE.md')).toContain(POLICY);
    expect(read('AGENTS.md')).toContain(POLICY);
    expect(read('.omp/RULES.md')).toMatch(/Before writing tests, plan their execution/);
    for (const f of ['CLAUDE.md', 'AGENTS.md', '.omp/RULES.md']) expect(read(f)).not.toMatch(/npm publish/);
  });

  it('ships the runner, adapters, skill reference, review checks, planner layout and memory seed', () => {
    for (const rel of [
      '.claude/ukit/index/test-batches.mjs',
      '.claude/ukit/index/test-batches-adapters.mjs',
      '.claude/skills/testing-quality/memory-safe-tests.md',
    ]) expect(fs.existsSync(path.join(root, rel)), rel).toBe(true);
    expect(read('.claude/skills/testing-quality/SKILL.md')).toMatch(/--split-oversized/);
    expect(read('.claude/skills/code-review/SKILL.md')).toMatch(/\*\*Sustainability\*\*/);
    expect(read('.claude/agents/handoff-planner.md')).toMatch(/test layout: category per file/);
    expect(read('docs/memory/testing.md')).toMatch(/infrastructure failure, not a test failure/);
    // every seeded pattern names a file that exists, so `ukit memory check` does not warn on a fresh install
    for (const line of read('docs/memory/testing.md').split('\n').filter((l) => l.startsWith('- Pattern:'))) expect(line, line.slice(0, 40)).toMatch(/\.claude\/(?:ukit|skills)\/[\w./-]+\.(?:mjs|md)(?![\w.])/);
  });

  it('scenarios A/B: feature-with-tests and regression prompts route to testing-quality in the installed project', () => {
    for (const prompt of [
      'Implement the invoice export feature and write comprehensive tests',
      'Fix the login redirect bug and add a regression test',
    ]) {
      const res = spawnSync(process.execPath, ['.claude/ukit/index/route-task.mjs', prompt], { cwd: root, encoding: 'utf8', timeout: 120_000 });
      expect(res.stdout, prompt).toMatch(/skills: [^\n]*testing-quality/);
    }
  }, 240_000);

  it('the installed runner works in the consumer project — and never reports PASS without a runnable framework', () => {
    const PY = process.platform === 'win32' ? 'python' : 'python3';
    const base = spawnSync(PY, ['-c', 'import site;print(site.getuserbase())'], { encoding: 'utf8', env: { ...process.env, HOME: os.userInfo().homedir } });
    const env = { ...process.env, ...(base.status === 0 ? { PYTHONUSERBASE: base.stdout.trim() } : {}) };
    const hasPytest = spawnSync(PY, ['-m', 'pytest', '--version'], { encoding: 'utf8', env }).status === 0;
    fs.mkdirSync(path.join(root, 'tests'), { recursive: true });
    fs.writeFileSync(path.join(root, 'tests', 'test_a.py'), 'import pytest\n@pytest.mark.parametrize("i", range(45))\ndef test_a(i):\n    assert i >= 0\n');
    const cli = (args) => {
      const res = spawnSync(process.execPath, ['.claude/ukit/index/test-batches.mjs', ...args, '--framework', 'pytest', '--json'], { cwd: root, encoding: 'utf8', timeout: 120_000, env });
      return { code: res.status, json: JSON.parse(res.stdout || '{}') };
    };
    const plan = cli(['plan']);
    if (!hasPytest) {
      expect(plan.json.verdict).not.toBe('PASS');
      return;
    }
    expect(plan.json).toMatchObject({ files: 1, tests: 45, verdict: 'PLANNED' });
    expect(plan.json.oversized.map((o) => o.file)).toEqual(['tests/test_a.py']);
    const run = cli(['run']);
    expect(run.json.verdict).toBe('PASS');
    expect(run.json.reported).toBe(45);
    expect(run.code).toBe(0);
  });
});
