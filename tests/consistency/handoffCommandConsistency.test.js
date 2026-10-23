import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Command-consistency contract tests for /ukit:handoff-implement and /ukit:handoff-review.
// These are CONTRACT tests: they pin the agreed wording so that unscoped staging
// (`git add -A`), unconditional worktree deletion, and local-failure -> blocked
// mappings cannot silently return. Active `.claude` mirrors must equal the template.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const IMPL = 'template_project/.claude/commands/ukit/handoff-implement.md';
const REVIEW = 'template_project/.claude/commands/ukit/handoff-review.md';
const IMPL_MIRROR = '.claude/commands/ukit/handoff-implement.md';
const REVIEW_MIRROR = '.claude/commands/ukit/handoff-review.md';

describe('CONTRACT: active .claude command mirrors equal the template commands', () => {
  it('handoff-implement mirror is byte-identical to template', () => {
    expect(read(IMPL_MIRROR)).toBe(read(IMPL));
  });
  it('handoff-review mirror is byte-identical to template', () => {
    expect(read(REVIEW_MIRROR)).toBe(read(REVIEW));
  });
});

// Executable staging lines only: prose such as "Never `git add -A`" is allowed.
const execStagesAll = (t) => t.split('\n').filter((l) => /^\s*(git add -A|.*&& git commit)/.test(l));

describe('CONTRACT: handoff-implement stages only run-owned paths', () => {
  const text = read(IMPL);

  it('no executable unscoped `git add -A` remains (dirty-tree checkpoint, wave checkpoint)', () => {
    expect(execStagesAll(text)).toEqual([]);
  });

  it('dirty-tree checkpoint enumerates run-owned paths and preserves unrelated staged work', () => {
    expect(text).toMatch(/run-owned paths/);
    expect(text).toMatch(/git commit --only -m "handoff: checkpoint before implement" -- <run-owned paths>/);
    expect(text).toMatch(/modified or already-staged owner changes stay exactly as they are/);
  });

  it('wave-boundary checkpoint commits only the wave paths via --only', () => {
    expect(text).toMatch(/git commit --only -m "handoff: wave <N>[^\n]*-- <wave landed paths>/);
  });

  it('worktree removal is receipt-gated, never unconditional "all removed"', () => {
    expect(text).not.toMatch(/All worktrees and branches removed\./);
    expect(text).not.toMatch(/No branches or worktrees remain/);
    expect(text).toMatch(/cleanup-task-worktree\.mjs/);
    expect(text).toMatch(/retained-reason/);
  });

  it('FAIL does not map straight to blocked; bounded local fix/investigate instead', () => {
    expect(text).not.toMatch(/leave it `blocked`, finish every other task/);
    expect(text).not.toMatch(/update INDEX\.md: status → blocked/);
    expect(text).toMatch(/FAIL[^\n]*(fix|investigate|replan)/i);
  });
});

describe('CONTRACT: handoff-review stages only run-owned paths and bounded local failures', () => {
  const text = read(REVIEW);

  it('no executable unscoped `git add -A` remains (fix-round checkpoint, review commit)', () => {
    expect(execStagesAll(text)).toEqual([]);
  });

  it('fix-round checkpoint and review commit use scoped --only paths', () => {
    expect(text).toMatch(/git commit --only -m "handoff: fix round <N>[^\n]*-- <fix-round landed paths>/);
    expect(text).toMatch(/git commit --only -m "handoff: review <goal>" -- <review-owned paths>/);
  });

  it('fix round does not unconditionally delete worktrees', () => {
    expect(text).not.toMatch(/Copy changes back, delete worktrees, then checkpoint/);
    expect(text).toMatch(/cleanup-task-worktree\.mjs/);
    expect(text).toMatch(/receipt-gated/);
  });

  it('Step 4 no longer maps still-failing tasks straight to blocked', () => {
    expect(text).not.toMatch(/still-failing tasks → `blocked`/);
    expect(text).toMatch(/still-failing tasks stay at their last non-approved/);
  });

  it('task still failing after fix rounds is bounded investigate/replan, not a silent blocked', () => {
    expect(text).not.toMatch(/leave it `blocked`, record why/);
    expect(text).toMatch(/requirement conflict that needs the owner/);
  });
});
