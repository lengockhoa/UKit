// @test-size small
// `ukit self-improve --dry-run` lists the code proposals and writes nothing: no episodes, caches, tuning, evidence or stamp.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runSelfImprove } from '../../src/learning/selfImprove.js';

let root;
let homeDir;

async function snapshot(dir) {
  const out = [];
  const walk = async (d) => {
    for (const entry of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) await walk(full);
      else out.push(`${path.relative(dir, full)}:${(await fs.stat(full)).size}`);
    }
  };
  await walk(dir);
  return out.sort();
}

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-si-dry-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-si-dry-home-'));
  await fs.mkdir(path.join(root, '.ukit', 'storage'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

describe('runSelfImprove dryRun', () => {
  it('runs only the code-proposal listing and leaves the project untouched', async () => {
    const before = await snapshot(root);
    const result = await runSelfImprove(root, { force: true, homeDir, dryRun: true, codeProposalsOpts: { dryRun: true } });
    expect(result.status).toBe('ran');
    const byName = Object.fromEntries(result.steps.map((s) => [s.name, s]));
    for (const name of ['episodes', 'diagnostics', 'vmShadow', 'tuning', 'proposals', 'telemetry']) {
      expect(byName[name]).toMatchObject({ status: 'skipped', reason: 'dry-run' });
    }
    expect(byName.codeProposals.status).not.toBe('skipped');
    expect(await snapshot(root)).toEqual(before);
  });

  it('a normal pass still writes its stamp', async () => {
    await runSelfImprove(root, { force: true, homeDir, codeProposalsOpts: { dryRun: true } });
    const files = await snapshot(root);
    expect(files.some((f) => f.includes('self-improve'))).toBe(true);
  });
});
