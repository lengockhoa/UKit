import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { deriveVerificationPlan } from '../../src/index/verificationPlan.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l2-verify-'));
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('verification commands quote test paths the shell would split or expand', () => {
  it.each([
    ['src/My Components/Button.test.js', "npm test -- 'src/My Components/Button.test.js'"],
    ['app/(auth)/login.test.tsx', "npm test -- 'app/(auth)/login.test.tsx'"],
    ['app/routes/$id.test.tsx', "npm test -- 'app/routes/$id.test.tsx'"],
    ['tests/plain.test.js', 'npm test -- tests/plain.test.js'],
  ])('%s', async (file, expected) => {
    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      uvePlan: null,
      contextResult: { primaryTargets: [], relatedTests: [file] },
    });
    expect(plan.commands[0]).toBe(expected);
  });
});

describe('the npm init placeholder is not a test script', () => {
  it('routes no test command for it', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }),
    );
    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      uvePlan: null,
      taskType: 'non-trivial',
      contextResult: { taskType: 'non-trivial', primaryTargets: ['index.js'], relatedTests: [] },
    });
    expect(plan.commands).toEqual([]);
    expect(plan.fallbackCommands).toEqual([]);
  });
});
