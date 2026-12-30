import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { runIntel } from '../../src/cli/commands/intel.js';

// A wrong evidence id sends users to `ukit intel runs` to find the right one; the
// text listing used to show only run ids, so the evidence id was nowhere to be seen.
let tmpDir;
beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh5315-intel-'));
  await fs.writeFile(path.join(tmpDir, 'package.json'), '{"name":"demo"}');
  await fs.mkdir(path.join(tmpDir, 'src'));
  await fs.writeFile(path.join(tmpDir, 'src', 'a.js'), 'export const a = 1;\n');
});
afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function intel(argv) {
  const writes = [];
  const stdout = vi.spyOn(process.stdout, 'write').mockImplementation((s) => { writes.push(String(s)); return true; });
  const stderr = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  try {
    await runIntel({ projectRoot: tmpDir, argv, homeDir: tmpDir });
  } finally {
    stdout.mockRestore();
    stderr.mockRestore();
  }
  return writes.join('');
}

describe('intel runs text listing', () => {
  it('shows the evidence id of a completed run', async () => {
    const recon = JSON.parse(await intel(['recon', 'src/a.js', '--json']));
    expect(recon.evidenceId).toMatch(/^ev_/);
    const listing = await intel(['runs']);
    expect(listing).toContain(`evidence=${recon.evidenceId}`);
  });

  it('still prints (no runs) when nothing ran', async () => {
    expect(await intel(['runs'])).toContain('(no runs)');
  });
});
