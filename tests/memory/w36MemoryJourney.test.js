// V5-17 wave-3 (N=6): one coherent journey through the ordinary `ukit memory` command entry
// (runMemory): seed, supersede, task-scoped recall, explain diagnosis, forget, purge.
// Temp dirs and temp HOME only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { runMemory } from '../../src/cli/commands/memory.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { addRecord, loadRecords } from '../../src/core/memory/storeV2.js';

let base; let home; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w36j-')); home = path.join(base, 'home'); fs.mkdirSync(home); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

function project() {
  const name = `journey${n++}`;
  const dir = path.join(base, name);
  fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name }));
  fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify({
    version: '1.4.0',
    agent: 'claude-code',
    memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 400, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
    tokenPipeline: { inputCompression: false, outputCompression: false, promptCache: false },
  }));
  return dir;
}
async function cli(root, argv) {
  const lines = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => lines.push(a.join(' ')));
  try { await runMemory({ projectRoot: root, homeDir: home, argv }); } finally { vi.restoreAllMocks(); }
  return lines.join('\n');
}
async function add(root, text, extra = {}) {
  const { projectId } = await resolveProjectIdentity(root, { homeDir: home });
  return addRecord(root, { type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId, ...extra }, { homeDir: home });
}

describe('V5-17 memory journey through the ukit memory command', () => {
  // V5-17 #441 #422 #423 #248 #302
  it('supersede, task scope, forget and purge in one flow return exactly the expected identities at each step', async () => {
    const root = project();
    const rule = await add(root, 'omega releases require a signed changelog');
    const oldTask = await add(root, 'omega release checklist step three is pending', { scope: 'task', meta: { taskId: 'T-1' } });
    const otherTask = await add(root, 'omega release checklist for the hotfix task', { scope: 'task', meta: { taskId: 'T-2' } });
    const newTask = await add(root, 'omega release checklist step three is done', { scope: 'task', meta: { taskId: 'T-1' }, supersedes: [oldTask.id] });
    const noise = await add(root, 'omega release banner color is teal');

    const ids = (out) => [...out.matchAll(/mem_[0-9a-f]{12}/g)].map((m) => m[0]);
    const step1 = ids(await cli(root, ['search', '--task', 'T-1', 'omega release checklist changelog banner']));
    expect(step1.sort()).toEqual([rule.id, newTask.id, noise.id].sort());

    await cli(root, ['forget', noise.id]);
    const step2 = ids(await cli(root, ['search', '--task', 'T-1', 'omega release checklist changelog banner']));
    expect(step2.sort()).toEqual([rule.id, newTask.id].sort());

    await cli(root, ['purge', newTask.id]);
    const step3 = ids(await cli(root, ['search', '--task', 'T-2', 'omega release checklist changelog banner']));
    expect(step3.sort()).toEqual([rule.id, otherTask.id].sort());

    const stored = Object.fromEntries((await loadRecords(root, { homeDir: home })).map((r) => [r.id, r.status]));
    expect(stored).toEqual({ [rule.id]: 'active', [oldTask.id]: 'archived', [otherTask.id]: 'active', [noise.id]: 'archived' });
  });

  // V5-17 #404 #407 #408
  it('recall --explain traces a wrong task hit to its source and names the supersession reason', async () => {
    const root = project();
    const cited = await add(root, 'pi cache keys include the locale', {
      scope: 'task', meta: { taskId: 'T-4' },
      evidence: [{ kind: 'file', locator: 'src/cache.js', observed_at: 1, trust_tier: 'verified' }],
    });
    const old = await add(root, 'pi cache keys omit the locale');
    await add(root, 'pi cache keys always include tenant', { supersedes: [old.id] });

    const unscoped = await cli(root, ['recall', '--explain', 'pi cache keys locale tenant']);
    expect(unscoped).toContain(`${cited.id} type=project_rule scope=task`);
    expect(unscoped).toContain('source=file:src/cache.js');
    expect(unscoped).toMatch(new RegExp(`superseded ${old.id} -> mem_[0-9a-f]{12} reason=superseded`));

    const scoped = JSON.parse(await cli(root, ['recall', '--explain', '--json', '--task', 'T-5', 'pi cache keys locale tenant']));
    expect(scoped.hits.map((h) => h.id)).not.toContain(cited.id);
    expect(scoped.excluded.byReason['task-mismatch']).toBe(1);
  });

  // V5-17 #222 #207
  it('the plain recall command injects the governing rule and labels an unendorsed note', async () => {
    const root = project();
    await add(root, 'rho api errors use problem json');
    await add(root, 'rho api errors could use plain text', { trustTier: 'legacy-unverified' });
    const out = await cli(root, ['recall', 'rho api errors json text']);
    expect(out).toContain('## Previous Context');
    expect(out).toMatch(/rho api errors use problem json(\n|$)/);
    expect(out).toContain('rho api errors could use plain text (legacy-unverified)');
  });
});
