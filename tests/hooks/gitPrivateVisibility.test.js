import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyTaskSemantics as classifySrc } from '../../src/core/executionContracts.js';
import { classifyTaskSemantics as classifyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';

// PRIVATE modifier on a Git publication: an AFFIRMATIVE order that the published repository be
// private narrows the git-integrity goal (operationGoal.visibility = 'PRIVATE'). It never invents a
// visibility mutation receipt, and negated, interrogative, quoted, or history mentions never mark it.
const both = (promptText) => [classifySrc({ promptText }), classifyInstalled({ promptText })];

describe('affirmative PRIVATE order narrows the git publication goal', () => {
  it.each([
    ['EN affirmative with push', 'Commit and push the docs; keep the repo private'],
    ['EN explicit make private with push', 'Make the repo private and push main'],
    ['EN create private repo then commit and push', 'Create a private GitHub repo, commit and push the docs'],
    ['EN push to the private repository', 'Push the docs to the private repository'],
    ['VN create private repo then commit and push', 'Tạo repo GitHub private rồi commit và push tài liệu'],
  ])('%s', (_n, prompt) => {
    for (const c of both(prompt)) {
      expect(c.taskKind, prompt).toBe('OPERATIONAL');
      expect(c.operationGoal?.domain, prompt).toBe('git-integrity');
      expect(c.operationGoal?.visibility, prompt).toBe('PRIVATE');
    }
  });
});

describe('guards: negated, interrogative, quoted or history PRIVATE never marks the goal', () => {
  it.each([
    ['negated private', 'Do not make the repo private. Commit and push the docs'],
    ['question about privacy', 'Is the repo private? Commit and push the docs'],
    ['quoted wording', '"make it private" is the wording the owner used; commit and push'],
    ['history mention', 'The repo was private last week. Commit and push the docs'],
  ])('%s', (_n, prompt) => {
    for (const c of both(prompt)) {
      expect(c.operationGoal?.visibility, prompt).toBeUndefined();
    }
  });
});

describe('no visibility mutation goal is invented', () => {
  it('a private order alone (no git order) stays without a git goal', () => {
    for (const c of both('Make the repo private')) {
      expect(c.operationGoal?.domain).not.toBe('git-integrity');
    }
  });
});

// Real-hook parity: the embedded classifier copy inside skill-router.sh must stamp the same
// PRIVATE marker as the canonical + installed copies (affirmative marks, negated does not).
describe('embedded hook classifier stamps the same PRIVATE marker', () => {
  let root;
  const state = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
  const route = (prompt) => spawnSync('bash', [path.join(root, '.claude/hooks/skill-router.sh')], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: path.join(root, '.home-empty'), USERPROFILE: path.join(root, '.home-empty') },
    input: JSON.stringify({ session_id: 'PV', prompt }), encoding: 'utf8', timeout: 60000,
  });
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-private-'));
    fs.cpSync(path.resolve('template_project/.claude'), path.join(root, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(root, '.home-empty'), { recursive: true });
    fs.writeFileSync(path.join(root, 'README.md'), 'x\n');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each([
    ['affirmative marks PRIVATE', 'Commit and push the docs; keep the repo private', 'PRIVATE'],
    ['negated never marks', 'Do not make the repo private. Commit and push the docs', undefined],
  ])('%s', (_n, prompt, expected) => {
    route(prompt);
    expect(state().routeSummary?.executionContract?.operationGoal?.visibility).toBe(expected);
  });
});
