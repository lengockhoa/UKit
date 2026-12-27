import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runRescue } from '../../src/cli/commands/rescue.js';

let root;
afterEach(async () => {
  process.exitCode = 0;
  if (root) await fs.rm(root, { recursive: true, force: true });
});

describe('ukit rescue extra arguments', () => {
  it.each(['--help', '--dry-run'])('reset-breaker %s leaves the breaker alone', async (flag) => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-l6-rescue-'));
    const { stateFile } = await import('../../template_project/.claude/ukit/runtime/rescue/recovery-state.mjs');
    const file = stateFile(root);
    const body = JSON.stringify({ state: 'HEALTHY', breaker: { fp: { count: 9 } } });
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, body);
    await runRescue({ projectRoot: root, argv: ['reset-breaker', flag], log: () => {} });
    expect(await fs.readFile(file, 'utf8')).toBe(body);
  });
});
