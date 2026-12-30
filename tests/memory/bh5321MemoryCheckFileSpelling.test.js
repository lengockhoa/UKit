// Round 21: `ukit memory check --file ./docs/MEMORY.md` (or `docs\MEMORY.md`) compared that raw spelling with the
// source list, matched nothing and reported OK (exit 0) although docs/MEMORY.md broke the core line cap. 2 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runMemoryCheck } from '../../src/core/memory/memoryCheckRun.js';

const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

function project() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5321-memcheck-'));
  roots.push(root);
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
  const lines = Array.from({ length: 160 }, (_, i) => `- note number ${i} about module${i}`);
  fs.writeFileSync(path.join(root, 'docs', 'MEMORY.md'), `${lines.join('\n')}\n`);
  return root;
}

describe('memory check --file spellings', () => {
  it('reports the core violation for ./docs/MEMORY.md and docs\\MEMORY.md as for docs/MEMORY.md', async () => {
    const root = project();
    for (const spelled of ['docs/MEMORY.md', './docs/MEMORY.md', 'docs\\MEMORY.md']) {
      const res = await runMemoryCheck(root, ['--file', spelled]);
      expect([spelled, res.ok, res.output.includes('core-over-lines')]).toEqual([spelled, false, true]);
    }
  });

  it('resolves --file typed from a subfolder against that folder', async () => {
    const root = project();
    const res = await runMemoryCheck(root, ['--file', './MEMORY.md'], { cwd: path.join(root, 'docs') });
    expect(res.ok).toBe(false);
    expect(res.output).toContain('core-over-lines');
  });
});
