import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { proposeCodeFixTasks } from '../../src/learning/codeProposals.js';
import { engageFreeze, FREEZE_REL } from '../../scripts/release/freeze.mjs';

let root;
const TASKS = path.join('docs', 'AI_HANDOFF', 'tasks');
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-freeze-'));
  const file = path.join(root, '.ukit', 'storage', 'cache', 'failure-patterns.json');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ generatedAt: 'x', patterns: [{
    signature: 'node <arg>', count: 5, sessions: 3,
    commands: ['node scripts/x.mjs timed out after 2000ms'], files: ['scripts/x.mjs'] }] }));
});
afterEach(() => fs.rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
const autoFiles = async () => (await fs.readdir(path.join(root, TASKS)).catch(() => [])).filter((n) => n.startsWith('AUTO-'));

describe('self-improve AUTO tasks vs release freeze', () => {
  it('defers (records, never drops) while a live release freeze is engaged, then writes after thaw', async () => {
    const thaw = engageFreeze(root, { candidate: 'abc' });
    const frozen = await proposeCodeFixTasks(root, { dryRun: false });
    expect(await autoFiles()).toEqual([]);
    expect(frozen.created).toBe(0);
    expect(frozen.deferred).toBe(1);
    expect(frozen.results[0]).toMatchObject({ status: 'skipped', reason: 'release-frozen', written: false });
    const record = JSON.parse(await fs.readFile(path.join(root, '.ukit/storage/cache/deferred-auto-tasks.json'), 'utf8'));
    expect(record.deferred[0].signature).toBe('node <arg>');

    thaw();
    const thawed = await proposeCodeFixTasks(root, { dryRun: false });
    expect(thawed.created).toBe(1);
    expect(await autoFiles()).toEqual(['AUTO-001.md']);
  });

  it('ignores a stale marker whose owner is dead', async () => {
    const file = path.join(root, FREEZE_REL);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ pid: 2 ** 22 + 12345, startedAt: new Date().toISOString() }));
    const res = await proposeCodeFixTasks(root, { dryRun: false });
    expect(res.created).toBe(1);
  });

  it('non-frozen behaviour is unchanged', async () => {
    const res = await proposeCodeFixTasks(root, { dryRun: false });
    expect(res.created).toBe(1);
    expect(res.deferred).toBeUndefined();
  });
});
