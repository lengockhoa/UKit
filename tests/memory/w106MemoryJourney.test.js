// @test-size medium
// Wave 10 (N=6): V5-17 coherent journey (move, copy, supersession, forget, compaction), single-read fan-out and
// access limits across scopes, through the real store, CLI lane and the shipped PreCompact hook.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeSandbox, memIds } from './w92Harness.js';
import { getContextInjection, search } from '../../src/core/memory/retrieval.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { eligible } from '../../src/core/memory/policy.js';

let sb;
afterEach(() => { vi.restoreAllMocks(); sb?.cleanup(); sb = null; });

describe('w106 V5-17 coherent memory journey', () => {
  // V5-17 #422
  it('move, copy, supersession, forget and compaction run as one journey and leave only the current rule', async () => {
    sb = makeSandbox('w106-journey-');
    let root = sb.project('a');
    const old = await sb.add(root, 'quasar deploy gate uses manual approval');
    const doomed = await sb.add(root, 'quasar deploy gate pings the legacy webhook');
    const fresh = await sb.add(root, 'quasar deploy gate uses automated canary checks', { supersedes: [old.id] });
    await sb.cli(root, ['forget', doomed.id]);
    // supported move keeps the stamped identity; a copy made afterwards stays separate
    const stamp = path.join(root, '.ukit', 'storage', 'project-identity.json');
    const { projectId } = JSON.parse(fs.readFileSync(stamp, 'utf8'));
    root = sb.relocate(root, 'moved');
    // the first ordinary use at the new path registers the move; only then is a copy a distinct project
    expect((await resolveProjectIdentity(root, { homeDir: sb.home })).projectId).toBe(projectId);
    const copy = sb.copy(root, 'copied');
    expect(memIds(await sb.cli(root, ['search', 'quasar', 'deploy', 'gate']))).toEqual([fresh.id]);
    expect(memIds(await sb.cli(copy, ['search', 'quasar', 'deploy', 'gate']))).toEqual([]);
    // compaction hook on the moved root carries only the current rule; the copy carries nothing
    const hook = sb.precompact(root, 'quasar deploy gate');
    expect(hook.status).toBe(0);
    expect(hook.previous).toContain('automated canary checks');
    expect(hook.stdout).not.toContain('manual approval');
    expect(hook.stdout).not.toContain('legacy webhook');
    expect(sb.precompact(copy, 'quasar deploy gate').previous).toBe('');
  });
});

describe('w106 V5-17 fan-out reads and access limits', () => {
  // V5-17 #105
  it('one context injection that fans out to search, eligibility and selection reads the record store once', async () => {
    sb = makeSandbox('w106-reads-');
    const root = sb.project('a');
    await sb.add(root, 'nimbus cache rule one for billing');
    await sb.add(root, 'nimbus cache rule two for billing');
    await sb.add(root, 'nimbus cache rule three for billing');
    const { projectId } = await resolveProjectIdentity(root, { homeDir: sb.home, mint: false });
    const spy = vi.spyOn(fs.promises, 'readFile');
    const ctx = await getContextInjection('nimbus cache billing', projectId, { projectRoot: root, homeDir: sb.home, limit: 3 });
    expect(JSON.stringify(ctx)).toContain('nimbus cache rule');
    const recordReads = spy.mock.calls.filter((c) => String(c[0]).endsWith(path.join('memory', 'v2', 'records.json')));
    expect(recordReads).toHaveLength(1);
  });

  // V5-17 #107
  it('a task scoped fact is not served to another task and a user scoped record needs an explicit opt in', async () => {
    sb = makeSandbox('w106-access-');
    const root = sb.project('a');
    const task = await sb.add(root, 'orion migration step two is pending', { scope: 'task', meta: { taskId: 'T-1' } });
    const { projectId } = await resolveProjectIdentity(root, { homeDir: sb.home, mint: false });
    const q = (taskId) => search('orion migration step', 'all', 5, { projectRoot: root, projectId, homeDir: sb.home, now: 1, taskId }).then((h) => h.map((x) => x.id));
    expect(await q('T-1')).toEqual([task.id]);
    expect(await q('T-2')).toEqual([]);
    const rec = { status: 'active', scope: 'user', project_id: null, provenance: 'user', type: 'user_preference' };
    expect(eligible(rec, { projectId, includeUser: false })).toEqual({ ok: false, reason: 'user-scope-not-included' });
    expect(eligible(rec, { projectId, includeUser: true }).ok).toBe(true);
    const foreign = { status: 'active', scope: 'repo', project_id: 'prj_other', type: 'project_rule' };
    expect(eligible(foreign, { projectId, includeUser: false })).toEqual({ ok: false, reason: 'project-mismatch' });
  });
});
