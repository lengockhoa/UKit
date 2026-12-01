// Round 2 index/routing bug regressions (each case: input -> wrong -> expected).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { clearIndexArtifactCache } from '../../src/index/queryIndex.js';
import { clearRelatedTestArtifactCache } from '../../src/index/relatedTests.js';
import { triageBug as srcTriage } from '../../src/bug/triageBug.js';
import { isLikelyTestFilePath as srcIsTest, INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { extractHistorySignals as srcExtract } from '../../src/index/sessionHistoryExtractor.js';
import * as core from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { extractHistorySignals as mjsExtract } from '../../template_project/.claude/ukit/index/session-history-extractor.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-round2-'));
  await fs.mkdir(path.join(tmpDir, '.cache', 'index'), { recursive: true });
});
afterEach(async () => {
  clearIndexArtifactCache();
  clearRelatedTestArtifactCache();
  core.clearIndexArtifactCache?.();
  core.clearRelatedTestArtifactCache?.();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function seedIndex() {
  const dir = path.join(tmpDir, '.cache', 'index');
  const w = (n, v) => fs.writeFile(path.join(dir, n), JSON.stringify(v));
  await w('files.json', { schemaVersion: INDEX_SCHEMA_VERSION, items: [{ filePath: 'src/core/traceWriter.js' }] });
  await w('symbols.json', {
    schemaVersion: INDEX_SCHEMA_VERSION,
    items: [{ filePath: 'src/core/traceWriter.js', name: 'traceWriter', type: 'callable', line: 1, signature: 'function traceWriter()' }],
  });
}

describe.each([['src', srcTriage], ['mirror', (a) => core.triageBug(a)]])('triageBug deep-keyword (%s)', (_n, triage) => {
  it('does not treat "trace" as the deep keyword "race"', async () => {
    await seedIndex();
    const r = await triage({ rootDir: tmpDir, signature: 'traceWriter' });
    expect(r.suspectFiles).toContain('src/core/traceWriter.js');
    expect(r.lane).toBe('fast');
  });
  it('still goes deep on a real "race condition"', async () => {
    await seedIndex();
    const r = await triage({ rootDir: tmpDir, signature: 'traceWriter race condition' });
    expect(r.lane).toBe('deep');
  });
});

describe.each([['src', srcExtract], ['mirror', mjsExtract]])('history fixLoopCount (%s)', (_n, extract) => {
  async function run(outcomes) {
    const file = path.join(tmpDir, 't.jsonl');
    await fs.writeFile(file, outcomes.map((outcome) => JSON.stringify({ requestKey: 'k1', outcome })).join('\n') + '\n');
    return extract({ transcriptPath: file, requestKey: 'k1' });
  }
  it.each(['no-errors', 'passed without errors', 'no failures', 'zero errors'])('outcome %s is not a failed round', async (o) => {
    expect((await run([o, o])).fixLoopCount).toBe(0);
  });
  it('real failures still count', async () => {
    expect((await run(['failed', 'error', 'timeout'])).fixLoopCount).toBe(3);
  });
});

// The mirror copy is module-private; its parity is covered by the shared edit + cmp of .claude/.
describe.each([['src', srcIsTest]])('isLikelyTestFilePath windows (%s)', (_n, fn) => {
  it.each(['tests\\unit\\a.js', 'src\\__tests__\\a.js', 'pkg\\spec\\a.rb'])('%s is a test file', (p) => {
    expect(fn(p)).toBe(true);
  });
  it('non-test stays false', () => {
    expect(fn('src\\core\\a.js')).toBe(false);
  });
});

describe('resolve-context.mjs flag parsing', () => {
  const CLI = path.join(repoRoot, 'template_project', '.claude', 'ukit', 'index', 'resolve-context.mjs');
  const run = (args) => spawnSync(process.execPath, [CLI, 'fix b', '--root', tmpDir, ...args], { encoding: 'utf8', cwd: repoRoot, timeout: 30_000 });
  beforeEach(async () => {
    await fs.writeFile(path.join(tmpDir, 'package.json'), '{"name":"x"}');
  });
  it('--type followed by another flag does not swallow it as the task type', () => {
    const out = run(['--type', '--no-outline']).stdout;
    expect(out).not.toMatch(/taskType: --no-outline/);
  });
  it('--target followed by another flag does not become a primary target', () => {
    const out = run(['--target', '--no-outline']).stdout;
    expect(out).not.toMatch(/primaryTargets: --no-outline/);
  });
});
