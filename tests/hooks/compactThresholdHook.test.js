import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const COMPACT_THRESHOLD_SCRIPT = path.join(
  PROJECT_ROOT,
  'templates',
  '.claude',
  'ukit',
  'runtime',
  'compact-threshold.mjs',
);

let tmpDir;

function runPromptMode(cwd, { promptText = 'test prompt', tokenThreshold } = {}) {
  const payload = JSON.stringify({ prompt: promptText });
  return execFileSync('node', [COMPACT_THRESHOLD_SCRIPT, 'prompt'], {
    cwd,
    input: payload,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: cwd,
    },
    encoding: 'utf8',
  });
}

async function seedConfig(cwd, config) {
  const configPath = path.join(cwd, '.ukit', 'storage', 'config.json');
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(config), 'utf8');
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-compact-threshold-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('compact-threshold hook prompt mode', () => {
  it('stays silent while context pressure is still in the monitor phase', async () => {
    await seedConfig(tmpDir, { compact: { tokenThreshold: 999_999 } });
    const output = runPromptMode(tmpDir, { promptText: 'small unrelated prompt' });
    expect(output).not.toContain('Context pressure');
  });

  it('surfaces a context-pressure warning to the model once the phase reaches soft/hard', async () => {
    await seedConfig(tmpDir, { compact: { tokenThreshold: 10 } });
    const output = runPromptMode(tmpDir, { promptText: 'push the session over threshold' });
    expect(output).toMatch(/\[ukit-skill-router\] Context pressure: (soft|hard)/);
    expect(output).toContain('/compact');
  });
});
