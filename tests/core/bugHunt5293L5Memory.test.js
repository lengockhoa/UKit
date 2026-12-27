import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runMemory } from '../../src/cli/commands/memory.js';
import { buildEpisode } from '../../src/core/memory/episodes.js';
import { checkMemorySources } from '../../src/core/memory/memoryCheck.js';
import * as engine from '../../src/core/memory/recallEngine.js';
import { loadRecords } from '../../src/core/memory/storeV2.js';
import { redactWritePayload } from '../../src/core/memory/writeGuard.js';

let root;
let home;
let savedHome;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'l5-mem-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'l5-mem-home-'));
  savedHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  await fs.mkdir(path.join(root, '.ukit', 'storage'), { recursive: true });
  await fs.mkdir(path.join(root, 'docs', 'memory'), { recursive: true });
});
afterEach(async () => {
  for (const [key, value] of Object.entries(savedHome)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

const run = (argv) => runMemory({ projectRoot: root, homeDir: home, argv });

describe('lane 5 memory', () => {
  it('promote keeps user notes after an orphan start marker', async () => {
    const md = path.join(root, 'docs', 'MEMORY.md');
    await fs.writeFile(md, '# Memory\n\n<!-- ukit-learned:start -->\n## ukit-learned\n\n## My notes\n- never deploy on Friday\n');
    await run(['promote']);
    await run(['promote']);
    await expect(fs.readFile(md, 'utf8')).resolves.toContain('never deploy on Friday');
  });

  it('approve after reject leaves a live record', async () => {
    await run(['propose', '--text', 'Always run the migration dry run first']);
    const [proposed] = await loadRecords(root, { homeDir: home });
    await run(['reject', proposed.meta.id]);
    await run(['approve', proposed.meta.id]);
    const [after] = await loadRecords(root, { homeDir: home });
    expect(after.status).toBe('active');
  });

  it('redacts an episode before cutting it, so no token fragment is stored', () => {
    // Synthetic value, assembled at runtime.
    const fake = ['gh', 'p_', 'Ab1'.repeat(12)].join('');
    const ledger = {
      taskPrompt: `${'x'.repeat(214)} ${fake}`,
      writeSucceeded: true,
      receipts: [{ kind: 'write', success: true, file: 'a.js' }],
    };
    const built = buildEpisode(ledger, { projectRoot: root });
    const stored = redactWritePayload({ text: built.text }).payload.text;
    expect(stored).not.toContain(fake.slice(0, 16));
  });

  it('does not count the CR of CRLF files against the line caps', async () => {
    await fs.writeFile(path.join(root, 'docs', 'MEMORY.md'), `# Memory\r\n- ${'a'.repeat(398)}\r\n`);
    await fs.writeFile(path.join(root, 'docs', 'memory', 'x.md'), `# X\r\n- ${'b'.repeat(1498)}\r\n`);
    const result = await checkMemorySources(root, { sources: ['docs/MEMORY.md', 'docs/memory/x.md'], engine });
    expect(result.violations.filter((violation) => /too-long/.test(violation.code))).toEqual([]);
  });
});
