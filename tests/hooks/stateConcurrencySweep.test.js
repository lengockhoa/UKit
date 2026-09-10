import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const VERIFICATION_GUARD_HOOK = path.join(PROJECT_ROOT, 'templates', '.claude', 'hooks', 'verification-guard.sh');

function runHookAsync(scriptPath, { cwd, env, input }) {
  return new Promise((resolve, reject) => {
    const child = execFile(scriptPath, [], { cwd, env }, (error) => (error ? reject(error) : resolve()));
    child.stdin?.end(input);
  });
}

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-state-sweep-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
    JSON.stringify(
      {
        fingerprint: 'sweep-0',
        routeSummary: {
          policyMode: 'auto-run-targeted-then-fallback',
          primaryCommands: ['yarn test tests/a.test.js', 'yarn test tests/b.test.js'],
          fallbackCommands: ['yarn test'],
          preferredOrder: ['yarn test tests/a.test.js', 'yarn test tests/b.test.js', 'yarn test'],
        },
      },
      null,
      2,
    ) + '\n',
    'utf8',
  );
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('verification-progress concurrency (locked merge)', () => {
  it('keeps every concurrently recorded attempt', async () => {
    const commands = [
      'yarn test tests/a.test.js',
      'yarn test tests/b.test.js',
      'yarn test tests/a.test.js',
    ];

    await Promise.all(
      commands.map((command) =>
        runHookAsync(VERIFICATION_GUARD_HOOK, {
          cwd: tmpDir,
          env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
          input: JSON.stringify({ tool_input: { command } }),
        }),
      ),
    );

    const progress = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'), 'utf8'),
    );
    expect(progress.attemptedCommands).toContain('yarn test tests/a.test.js');
    expect(progress.attemptedCommands).toContain('yarn test tests/b.test.js');

    await expect(
      fs.access(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json.lock')),
    ).rejects.toThrow();
  });
});
