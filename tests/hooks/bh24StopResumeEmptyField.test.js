import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { bindHandoffRun } from '../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUN_ID = `handoff-${'b'.repeat(64)}`;
let sandbox;

beforeEach(async () => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-resume-'));
  await bindHandoffRun({ projectRoot: sandbox, runId: RUN_ID, sessionId: 'owned', taskInstanceId: 'task-owned', routeGeneration: 'task-owned' });
  const routeDir = path.join(sandbox, '.ukit/storage/cache/route-state');
  fs.mkdirSync(routeDir, { recursive: true });
  fs.writeFileSync(path.join(routeDir, 'owned.json'), JSON.stringify({ sessionId: 'owned', taskInstanceId: 'task-owned', routeGeneration: 'task-owned', handoffRunId: RUN_ID }));
  fs.cpSync(path.join(ROOT, 'template_project/.claude'), path.join(sandbox, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, 'docs/AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(path.join(sandbox, 'docs/AI_HANDOFF/RUN.md'), [
    `RunId: ${RUN_ID}`, 'Command: handoff-fullstack', 'Goal: ship export', 'Phase: implement', 'Cursor: cycle-01',
    'Next:', 'Acceptance: export works', 'CurrentTask:', 'RetryFingerprint:', 'RetryCount: 0', '',
  ].join('\n'));
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('handoff resume with empty RUN.md fields', () => {
  it('does not read the next line as the value of an empty field', () => {
    const result = spawnSync('bash', [path.join(sandbox, '.claude/hooks/handoff-resume.sh')], {
      input: JSON.stringify({ source: 'compact', cwd: sandbox, session_id: 'owned' }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
      encoding: 'utf8',
      timeout: 20_000,
    });
    expect(result.stdout).toContain('Next:   (not recorded)');
    expect(result.stdout).toContain('Acceptance: export works');
    expect(result.stdout).not.toContain('CurrentTask:');
    expect(result.stdout).not.toContain('RetryFingerprint: RetryCount');
  });
});
