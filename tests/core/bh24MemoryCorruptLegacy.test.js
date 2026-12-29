import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { proposePatternCandidate, runProjectHygiene } from '../../src/core/memory/store.js';

describe('damaged legacy project memory is never overwritten unseen', () => {
  let root;
  let dir;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-corrupt-'));
    dir = path.join(root, '.ukit', 'storage', 'memory', 'projects');
    await fs.mkdir(dir, { recursive: true });
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const holding = async (needle) => {
    const found = [];
    for (const name of await fs.readdir(dir)) {
      if ((await fs.readFile(path.join(dir, name), 'utf8')).includes(needle)) found.push(name);
    }
    return found;
  };

  it('keeps one copy of a damaged project file before writing a new one', async () => {
    const file = path.join(dir, 'demo.json');
    await fs.writeFile(file, '{"id":"demo","decisions":[{"what":"KEEP-DECISION"}],}');
    await proposePatternCandidate(root, 'demo', { text: 'use yarn' });
    await proposePatternCandidate(root, 'demo', { text: 'use node' });
    expect(await holding('KEEP-DECISION')).toHaveLength(1);
    expect(JSON.parse(await fs.readFile(file, 'utf8')).id).toBe('demo');
  });

  it('keeps one copy of a damaged session archive before adding to it', async () => {
    await fs.writeFile(path.join(dir, 'demo.json'), JSON.stringify({
      id: 'demo', sessions: [{ id: 'old', startedAt: 1000, endedAt: 1000 }],
    }));
    await fs.writeFile(path.join(dir, 'demo.archive.json'), '{"sessions":[{"id":"KEEP-SESSION"}],}');
    await runProjectHygiene(root, 'demo');
    expect(await holding('KEEP-SESSION')).toHaveLength(1);
    expect(await holding('"old"')).toEqual(['demo.archive.json']);
  });

  it('keeps a few copies, the first among them', async () => {
    const file = path.join(dir, 'demo.json');
    for (let i = 0; i < 8; i += 1) {
      await fs.writeFile(file, `{"id":"demo","note":"DAMAGE-${i}",}`);
      await proposePatternCandidate(root, 'demo', { text: 'use yarn' });
      await new Promise((resolve) => setTimeout(resolve, 3));
    }
    expect(await holding('DAMAGE-')).toHaveLength(5);
    expect(await holding('DAMAGE-0')).toHaveLength(1);
    expect(await holding('DAMAGE-7')).toHaveLength(1);
    expect((await fs.readdir(dir)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });
});
