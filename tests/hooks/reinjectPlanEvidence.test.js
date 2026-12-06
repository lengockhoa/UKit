import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const HOOK = path.resolve(process.cwd(), 'template_project/.claude/hooks/reinject-context.sh');
let tmpDir;
beforeEach(async () => { tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-reinject-plan-')); });
afterEach(async () => { await fs.rm(tmpDir, { recursive: true, force: true }); });

async function run(routeSummary) {
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({
    ts: Date.now(),
    routingContext: { taskType: 'non-trivial', executionMode: 'shared-edit', promptText: 'x', lastExplicitUserPromptText: 'x' },
    routeSummary: { line: 'task=non-trivial', executionMode: 'shared-edit', ...routeSummary },
  }));
  return execFileSync(HOOK, [], { cwd: tmpDir, input: '', env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir }, encoding: 'utf8' });
}

describe('reinject-context completion debt (M1)', () => {
  it('derives debt from the plan when planVersion is present', async () => {
    const out = await run({
      executionContract: { planVersion: 1, completionEvidence: ['write-evidence'], completionRule: 'r' },
      completionState: { missingEvidence: ['stale-entry'] },
    });
    expect(out).toContain('Completion debt: write-evidence');
    expect(out).not.toContain('stale-entry');
  });
  it('pre-M1 state without planVersion keeps the stored completionState list', async () => {
    const out = await run({
      executionContract: { completionEvidence: ['write-evidence'], completionRule: 'r' },
      completionState: { missingEvidence: ['legacy-a', 'legacy-b'] },
    });
    expect(out).toContain('Completion debt: legacy-a, legacy-b');
  });
});

describe('hook-persisted plan feeds reinject (no fallback)', () => {
  it('a hook-written state with planVersion takes the plan path', async () => {
    const root = path.resolve(process.cwd(), 'template_project/.claude/ukit');
    await fs.cp(root, path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.claude', 'skills', 'debugging-toolkit'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.claude', 'skills', 'debugging-toolkit', 'SKILL.md'), '# debugging-toolkit\n');
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'package.json'), '{"name":"x"}\n');
    await fs.rm(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), { force: true });
    execFileSync(path.resolve(process.cwd(), 'template_project/.claude/hooks/skill-router.sh'), [], {
      cwd: tmpDir, input: JSON.stringify({ prompt: 'Fix this writeFileAtomic EACCES bug in src/a.js' }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, HOME: tmpDir }, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    const file = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const state = JSON.parse(await fs.readFile(file, 'utf8'));
    expect(state.routeSummary.executionContract.planVersion).toBe(1);
    state.routeSummary.completionState = { missingEvidence: ['stale-entry'] };
    await fs.writeFile(file, JSON.stringify({ ...state, ts: Date.now() }));
    const out = execFileSync(HOOK, [], { cwd: tmpDir, input: '', env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir }, encoding: 'utf8' });
    expect(out).toContain('Completion debt:');
    expect(out).not.toContain('stale-entry');
  });
});
