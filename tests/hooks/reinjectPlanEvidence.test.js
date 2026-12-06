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
