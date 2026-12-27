import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runTechIntel } from '../../src/core/techIntel/run.js';

const roots = [];
afterEach(() => {
  while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true });
});
const tmp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l10-intel-'));
  roots.push(dir);
  return dir;
};

describe('a partial recon does not answer the same question again', () => {
  it('re-runs after a deadline', async () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, 'dist'));
    for (let i = 0; i < 300; i += 1) fs.writeFileSync(path.join(root, 'dist', `m${i}.js`), `export const x${i} = 1;\n`.repeat(2000));
    const base = { projectRoot: root, homeDir: tmp(), target: 'dist', question: 'which exports?', gap: 'exports unknown' };
    const first = await runTechIntel({ ...base, config: { timeoutMs: 1 } });
    expect(first.envelope.partial).toBe(true);
    const retry = await runTechIntel({ ...base, config: { timeoutMs: 20_000 } });
    expect(retry.status).toBe('completed');
  });
});
