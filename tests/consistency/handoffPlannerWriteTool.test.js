import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Live roadmap-create run 3 (2026-10-24): the planner's first write was one compound
// `mkdir && cat <<EOF` Bash command; the planning-only guard refused it and the planner stopped
// with no plan files. The planner contract must steer file creation to Write/Edit up front.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const AGENTS = ['.claude', '.omp'].map((d) => path.join(ROOT, 'template_project', d, 'agents', 'handoff-planner.md'));

describe('handoff-planner creates files with Write/Edit, not shell writes', () => {
  it('forbids isolation on the first context dispatch, not only the later planner', () => {
    const text = fs.readFileSync(path.join(ROOT, 'template_project/.claude/commands/ukit/handoff-create.md'), 'utf8');
    const step1 = text.slice(text.indexOf('## Step 1 —'), text.indexOf('## Step 2 —'));
    expect(step1).toContain('omit the `isolation` field entirely');
    expect(step1).toContain('Do not repeat or respawn a refused dispatch');
    expect(text.indexOf('## Planning dispatch contract')).toBeLessThan(text.indexOf('## Step 1 —'));
    expect(text).toContain('all three planning dispatches');
  });
  it.each(AGENTS)('%s names the Write-only rule before the blocked-write rule', (file) => {
    const text = fs.readFileSync(file, 'utf8');
    const rule = text.indexOf('## Create files with Write/Edit only');
    const blocked = text.indexOf('## Blocked write = report');
    expect(rule).toBeGreaterThan(-1);
    expect(rule).toBeLessThan(blocked);
    const body = text.slice(rule, blocked);
    expect(body).toMatch(/`Write` tool/);
    expect(body).toMatch(/heredoc/);
    expect(body).toMatch(/refuses shell writes/);
    expect(body).toMatch(/Plan Review Log/);
    expect(body).toMatch(/WORKLOG/);
    expect(body).toMatch(/no `cd … &&` chains/);
  });

  it.each(['.claude', '.omp'])('%s code-reviewer returns the round block instead of shell-appending it', (d) => {
    const text = fs.readFileSync(path.join(ROOT, 'template_project', d, 'agents', 'code-reviewer.md'), 'utf8');
    expect(text).toMatch(/Produce this block as the final part of your reply/);
    expect(text).toMatch(/must not append it with a shell command/);
    expect(text).toMatch(/one simple read-only command per call/);
    expect(text).toContain('### Output (return `## Reviewer Verdict` to the orchestrator)');
    expect(text).toContain('The orchestrator appends your complete verdict block with `Edit`');
    expect(text).not.toContain('After writing the verdict, update');
  });

  it.each(['handoff-fullstack.md', 'handoff-review.md'])('%s persists read-only reviewer output in the orchestrator', (name) => {
    const text = fs.readFileSync(path.join(ROOT, 'template_project/.claude/commands/ukit', name), 'utf8');
    expect(text).toContain('Reviewers return the complete verdict block');
    expect(text).toContain('orchestrator appends it with `Edit`');
    expect(text).not.toContain('the full verdict is already on disk');
    expect(text).not.toContain('Reviewer agents only read the diff and append a verdict');
    expect(text).toContain('TEST_PLAN_COVERAGE:');
    expect(text).toContain('  result: <actual pass/fail counts or NOT_RUN/N/A with reason>');
  });
});
