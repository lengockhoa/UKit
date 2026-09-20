import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { proposeFromPatterns } from '../../src/learning/patternProposals.js';
import { proposePatternCandidate } from '../../src/core/memory/store.js';

let tmpDir;

const ARTIFACT = path.join('.ukit', 'storage', 'cache', 'failure-patterns.json');

function patternsArtifact(patterns) {
  return {
    generatedAt: '2026-09-20T00:00:00.000Z',
    ledgersScanned: 5,
    ledgersWithFailures: 2,
    patterns,
  };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-patprop-'));
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({
    name: 'demo-project',
    packageManager: 'npm@10.0.0',
  }, null, 2));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({
    version: '1.4.0',
    agent: 'claude-code',
    memory: { enabled: true },
  }, null, 2));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeArtifact(patterns) {
  await fs.writeFile(path.join(tmpDir, ARTIFACT), JSON.stringify(patternsArtifact(patterns), null, 2));
}

describe('proposeFromPatterns', () => {
  it('turns an eligible pattern (count>=3, sessions>=2) into a proposed candidate with templated text', async () => {
    await writeArtifact([
      { signature: 'yarn test', count: 4, sessions: 3, commands: ['yarn test'], files: ['src/a.js'] },
    ]);

    const result = await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: true });

    expect(result.error).toBeUndefined();
    expect(result.patternsScanned).toBe(1);
    expect(result.eligible).toBe(1);
    expect(result.proposed).toHaveLength(1);
    expect(result.proposed[0].status).toBe('proposed');
    expect(result.proposed[0].signature).toBe('yarn test');
    expect(result.proposed[0].text).toBe(
      'Verification pattern "yarn test" failed 4× across 3 sessions — check src/a.js before retrying.',
    );
  });

  it('skips patterns below the count or sessions threshold', async () => {
    await writeArtifact([
      { signature: 'yarn test', count: 2, sessions: 2, commands: [], files: [] },
      { signature: 'yarn lint', count: 5, sessions: 1, commands: [], files: [] },
    ]);

    const result = await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: true });

    expect(result.eligible).toBe(0);
    expect(result.proposed.every((p) => p.status === 'skipped')).toBe(true);
    expect(result.proposed).toHaveLength(2);
  });

  it('marks duplicates when an existing pending record shares normalized text or meta.signature', async () => {
    await writeArtifact([
      { signature: 'yarn test', count: 4, sessions: 3, commands: ['yarn test'], files: ['src/a.js'] },
    ]);
    const text = 'Verification pattern "yarn test" failed 4× across 3 sessions — check src/a.js before retrying.';
    await proposePatternCandidate(tmpDir, 'demo-project', { text, signature: 'yarn test' });

    const result = await proposeFromPatterns(tmpDir, 'demo-project', { dryRun: false });

    expect(result.proposed).toHaveLength(1);
    expect(result.proposed[0].status).toBe('duplicate');
  });

  it('returns eligible:0 and empty proposed without throwing when artifact and ledgers are missing', async () => {
    const emptyRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-patprop-empty-'));
    try {
      const result = await proposeFromPatterns(emptyRoot, 'demo-project', { dryRun: true });
      expect(result.error).toBeUndefined();
      expect(result.patternsScanned).toBe(0);
      expect(result.eligible).toBe(0);
      expect(result.proposed).toEqual([]);
    } finally {
      await fs.rm(emptyRoot, { recursive: true, force: true });
    }
  });
});
