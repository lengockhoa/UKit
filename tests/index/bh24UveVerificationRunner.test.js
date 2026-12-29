import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { deriveVerificationPlan } from '../../src/index/verificationPlan.js';

let root;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh24-uve-plan-'));
  await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('a JavaScript test script is not handed tests of another language', () => {
  it.each(['backend/tests/test_app.py', 'svc/store_test.go', 'src-tauri/tests/api.rs'])('%s', async (file) => {
    const plan = await deriveVerificationPlan({
      rootDir: root,
      uvePlan: null,
      contextResult: { primaryTargets: [], relatedTests: [file] },
    });
    expect(plan.commands).not.toContain(`npm test -- ${file}`);
    expect(plan.notes.join('\n')).toContain(file);
  });
});

describe('a wrapped or env-prefixed JavaScript runner is still JavaScript only', () => {
  it.each(['cross-env CI=1 vitest run', 'NODE_ENV=test jest', 'yarn vitest', 'react-scripts test', 'bun test'])('%s', async (script) => {
    await fs.writeFile(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: script } }));
    const plan = await deriveVerificationPlan({
      rootDir: root,
      uvePlan: null,
      contextResult: { primaryTargets: [], relatedTests: ['backend/tests/test_app.py'] },
    });
    expect(plan.commands.join('\n')).not.toContain('backend/tests/test_app.py');
    expect(plan.notes.join('\n')).toContain('backend/tests/test_app.py');
  });
});
