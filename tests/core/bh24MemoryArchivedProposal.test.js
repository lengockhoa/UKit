// A mined signature already claimed by an archived AUTO task must not be proposed again,
// whichever spelling of the handoff archive directory the project uses.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { proposeCodeFixTasks } from '../../src/learning/codeProposals.js';

const SIGNATURE = 'yarn build :: exit 124';
let root;

afterEach(async () => {
  if (root) await fs.rm(root, { recursive: true, force: true });
  root = undefined;
});

describe('code proposals and the handoff archive', () => {
  it.each(['ARCHIVE', 'archive'])('treats a signature under %s/ as a duplicate', async (archive) => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24mem-archive-'));
    await fs.mkdir(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
    await fs.writeFile(
      path.join(root, '.ukit', 'storage', 'cache', 'failure-patterns.json'),
      JSON.stringify({ patterns: [{ signature: SIGNATURE, count: 4, sessions: 3, exitCodes: [124], commands: ['yarn build'], files: [] }] }),
    );
    const cycle = path.join(root, 'docs', 'AI_HANDOFF', archive, 'cycle-01');
    await fs.mkdir(cycle, { recursive: true });
    await fs.writeFile(path.join(cycle, 'AUTO-001.md'), `# AUTO-001\n"signature": "${SIGNATURE}"\n`);

    const result = await proposeCodeFixTasks(root, { dryRun: false });

    expect(result.created).toBe(0);
    expect(result.results[0].status).toBe('duplicate');
  });
});
