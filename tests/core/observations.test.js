import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { createRecord, validateRecord } from '../../src/core/memory/records.js';
import {
  validateObservation, validateObservationEvidence, proposeObservations, contentEpisodes, loadEpisodeIdsFor, isBookkeeping, isLivingStatusDoc,
} from '../../src/core/memory/observations.js';
import { withValidity, STALE_MARKER } from '../../template_project/.claude/ukit/runtime/memory-validity.mjs';

let root;
const v2 = () => path.join(root, '.ukit', 'storage', 'memory', 'v2');
let clock = 1_000;
const ep = (files, verify = 'ok') => createRecord({
  type: 'episode', scope: 'session', createdBy: 'episode-hook', confidence: 0.6,
  text: `Task: t${clock}. Wrote: ${files.join(', ')}. Verify: ${verify}`,
  evidence: files.map((f) => ({ kind: 'file', locator: f, observed_at: 1, fingerprint: null, trust_tier: 'verified' })),
  meta: { verify },
});
const stamp = (r) => ({ ...r, created_at: (clock += 10) });
// Built raw (not via createRecord, which now refuses an invalid observation).
const obs = (episodes) => ({
  id: `mem_${Math.random().toString(16).slice(2, 14).padEnd(12, '0')}`,
  type: 'observation', scope: 'repo', text: 'Editing a usually needs b.', provenance: null,
  source_fingerprint: null, confidence: 1, created_by: 'agent', created_at: 1, valid_until: null,
  status: 'active', project_id: null, schema_version: 2, evidence: [], revision: 1,
  supersedes: [], superseded_by: null, trust_tier: 'verified', reason: 'manual',
  meta: { evidence: { episodes: [...episodes], count: new Set(episodes).size } },
});
async function seed(records, archived = []) {
  await fs.mkdir(v2(), { recursive: true });
  await fs.writeFile(path.join(v2(), 'records.json'), JSON.stringify({ schemaVersion: 2, generation: 1, tombstones: [], records }));
  if (archived.length) await fs.writeFile(path.join(v2(), 'episodes-archive.json'), JSON.stringify({ version: 1, records: archived }));
}

beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-obs-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

describe('validateObservation', () => {
  const a = ep(['src/a.js']); const b = ep(['src/b.js']);
  const known = async () => new Set([a.id, b.id]);

  it('accepts >= 2 distinct existing episodes; non-observations pass', async () => {
    expect((await validateObservation(obs([a.id, b.id]), { loadEpisodeIds: known })).ok).toBe(true);
    expect((await validateObservation({ type: 'derived_fact' }, {})).ok).toBe(true);
  });
  it('rejects fewer than 2 distinct ids, bad count, missing evidence', async () => {
    expect((await validateObservation(obs([a.id]), { loadEpisodeIds: known })).ok).toBe(false);
    expect((await validateObservation(obs([a.id, a.id]), { loadEpisodeIds: known })).ok).toBe(false);
    const badCount = obs([a.id, b.id]); badCount.meta.evidence.count = 5;
    expect((await validateObservation(badCount, { loadEpisodeIds: known })).ok).toBe(false);
    const none = { ...obs([a.id, b.id]), meta: {} };
    expect((await validateObservation(none, { loadEpisodeIds: known })).ok).toBe(false);
    expect(validateRecord(none).ok).toBe(false);
  });
  it('rejects ids missing from store and archive; fails closed without a loader', async () => {
    const ghost = ep(['src/g.js']);
    const res = await validateObservation(obs([a.id, ghost.id]), { loadEpisodeIds: known });
    expect(res.ok).toBe(false);
    expect(res.errors.join()).toContain(ghost.id);
    expect((await validateObservation(obs([a.id, b.id]), {})).ok).toBe(false);
    expect((await validateObservation(obs([a.id, b.id]), { loadEpisodeIds: async () => { throw new Error('x'); } })).ok).toBe(false);
  });
  it('validateObservationEvidence binds the lookup to the project store', async () => {
    await seed([a], [b]);
    expect(await validateObservationEvidence(obs([a.id, b.id]), { projectRoot: root })).toEqual({ ok: true });
    const bad = await validateObservationEvidence(obs([a.id, ep(['x/y.js']).id]), { projectRoot: root });
    expect(bad.ok).toBe(false);
    expect(typeof bad.reason).toBe('string');
  });
  it('loadEpisodeIdsFor sees live and archived episodes', async () => {
    await seed([a], [b]);
    expect([...(await loadEpisodeIdsFor(root))].sort()).toEqual([a.id, b.id].sort());
  });
});

describe('proposeObservations', () => {
  it('finds planted co-write, repeated-fail and mirror follow-up; silent on noise', () => {
    const recs = [];
    for (let i = 0; i < 3; i += 1) recs.push(stamp(ep(['src/index/q.js', 'src/index/c.js'])));
    for (let i = 0; i < 3; i += 1) recs.push(stamp(ep(['src/core/flaky.js'], 'fail')));
    for (let i = 0; i < 3; i += 1) {
      recs.push(stamp(ep(['src/m/x.js'])));
      recs.push(stamp(ep(['template_project/src/m/x.js'])));
    }
    const kinds = proposeObservations(recs).map((c) => `${c.kind}:${c.key}`);
    expect(kinds).toContain('co-write:co-write:src/index/c.js|src/index/q.js');
    expect(kinds).toContain('repeated-fail:repeated-fail:src/core/flaky.js');
    expect(kinds.some((k) => k.startsWith('follow-up:follow-up:src/m/x.js|template_project/src/m/x.js'))).toBe(true);
    const c = proposeObservations(recs).find((x) => x.kind === 'co-write');
    expect(c.evidence.count).toBe(3);
    expect(c.evidence.episodes.length).toBe(3);
  });
  it('stays silent on noise: distinct files, singletons, stubs, below-threshold, ok verifies', () => {
    const recs = [];
    for (let i = 0; i < 12; i += 1) recs.push(stamp(ep([`src/n${i}.js`, `docs/d${i}.md`])));
    recs.push(stamp(ep(['src/p.js', 'src/q.js'])), stamp(ep(['src/p.js', 'src/q.js'])));
    recs.push(stamp(ep(['src/r.js'], 'fail')), stamp(ep(['src/r.js'], 'fail')));
    recs.push(stamp(createRecord({ type: 'episode', scope: 'session', createdBy: 'x', text: 'Session s: writeOk, verify=ok, 1 receipts, last command n/a' })));
    expect(proposeObservations(recs)).toEqual([]);
    expect(contentEpisodes(recs).length).toBe(16);
  });
  it('drops co-write pairs where both files are run bookkeeping, keeps mixed pairs', () => {
    const recs = [];
    for (let i = 0; i < 4; i += 1) {
      recs.push(stamp(ep(['docs/AI_HANDOFF/INDEX.md', 'docs/AI_HANDOFF/tasks/TASK-001.md', 'src/real/a.js'])));
    }
    const keys = proposeObservations(recs).map((c) => c.key);
    expect(keys).not.toContain('co-write:docs/AI_HANDOFF/INDEX.md|docs/AI_HANDOFF/tasks/TASK-001.md');
    // a pair with ONE handoff file is also dropped now (docs/AI_HANDOFF/** is a living-status doc)
    expect(keys).not.toContain('co-write:docs/AI_HANDOFF/INDEX.md|src/real/a.js');
    expect(isBookkeeping('x/RUN.md')).toBe(true);
    expect(isBookkeeping('docs/AI_HANDOFF/anything.json')).toBe(true);
    expect(isBookkeeping('src/RUN.mdx')).toBe(false);
  });
  it('drops co-write pairs with a living-status/log doc on either side', () => {
    const recs = [];
    for (let i = 0; i < 4; i += 1) recs.push(stamp(ep(['docs/STATUS.md', 'CHANGELOG.md', 'src/real/a.js', 'src/real/b.js'])));
    const keys = proposeObservations(recs).map((c) => c.key);
    expect(keys).toEqual(['co-write:src/real/a.js|src/real/b.js']);
    expect(isLivingStatusDoc('docs/WORKLOG.md')).toBe(true);
    expect(isLivingStatusDoc('docs/design/x.md')).toBe(false);
  });
  it('drops pairs that involve a hub file (> 30% of all content episodes)', () => {
    const recs = [];
    // hub.js is in 12 of 14 episodes; a.js+b.js co-occur in 3 of them with the hub, and c.js+d.js in 3 without it
    for (let i = 0; i < 3; i += 1) recs.push(stamp(ep(['src/hub.js', 'src/a.js', 'src/b.js'])));
    for (let i = 0; i < 9; i += 1) recs.push(stamp(ep(['src/hub.js', `src/solo${i}.js`])));
    for (let i = 0; i < 3; i += 1) recs.push(stamp(ep(['src/c.js', 'src/d.js'])));
    const keys = proposeObservations(recs).map((c) => c.key);
    // hub|a and hub|b (3 episodes each, base 3) would qualify without the rule; a|b and c|d do not involve the hub
    expect(keys.sort()).toEqual(['co-write:src/a.js|src/b.js', 'co-write:src/c.js|src/d.js']);
    expect(keys.some((k) => k.includes('hub'))).toBe(false);
  });
  it('repeated-fail counts distinct tasks: restarts of one task are one failure', () => {
    const withText = (text, files, verify) => ({ ...ep(files, verify), text });
    const recs = [];
    // two restarts of TASK-C101-003 (same id, different prompt wording) + one failure of an unrelated task
    recs.push(stamp(withText('Task: Complete assignment thoroughly: Own and finish TASK-C101-003 restart. Wrote: src/x.js', ['src/x.js'], 'fail')));
    recs.push(stamp(withText('Task: Complete assignment thoroughly: Restart TASK-C101-003 implementation. Wrote: src/x.js', ['src/x.js'], 'fail')));
    expect(proposeObservations(recs, { minSupport: 2 }).filter((c) => c.kind === 'repeated-fail')).toEqual([]);
    recs.push(stamp(withText('Task: unrelated parser work. Wrote: src/x.js', ['src/x.js'], 'fail')));
    const [c] = proposeObservations(recs, { minSupport: 2 }).filter((k) => k.kind === 'repeated-fail');
    expect(c.support).toBe(2);
    expect(c.text).toContain('2 of 2 tasks');
    // same prompt after boilerplate strip is also one task
    const same = [
      stamp(withText('Task: [ukit-task task-aaa] fix the flaky parser. Wrote: src/y.js', ['src/y.js'], 'fail')),
      stamp(withText('Task: fix the flaky parser. Wrote: src/y.js', ['src/y.js'], 'fail')),
    ];
    expect(proposeObservations(same, { minSupport: 2 })).toEqual([]);
  });
  it('repeated-fail ignores handoff and living-status files', () => {
    const recs = [];
    for (let i = 0; i < 3; i += 1) recs.push(stamp(ep(['docs/AI_HANDOFF/tasks/TASK-9.md', 'docs/STATUS.md'], 'fail')));
    expect(proposeObservations(recs)).toEqual([]);
  });
  it('skips candidates already written as observations', () => {
    const recs = [];
    for (let i = 0; i < 3; i += 1) recs.push(stamp(ep(['src/a.js', 'src/b.js'])));
    const [first] = proposeObservations(recs);
    expect(proposeObservations(recs, { existingKeys: new Set([first.key]) })).toEqual([]);
  });
});

describe('observation recall validity', () => {
  const doc = (r) => ({ id: `record:${r.id}`, type: r.type, provenance: null, text: r.text, evidence: [] });
  it('labels with the live evidence count and flags an observation whose episodes are all gone', async () => {
    const a = ep(['src/a.js']); const b = ep(['src/b.js']);
    const o = obs([a.id, b.id]);
    await seed([a, o], [b]);
    const [live] = await withValidity(root, [doc(o)]);
    expect(live.text).toContain('seen in 2 episodes');
    expect(live.validity).toBeUndefined();
    await seed([o]);
    await fs.rm(path.join(v2(), 'episodes-archive.json'), { force: true });
    const [gone] = await withValidity(root, [doc(o)]);
    expect(gone.validity).toBe('missing');
    expect(STALE_MARKER).toContain('verify');
  });
});
