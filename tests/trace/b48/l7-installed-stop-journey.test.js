// @test-size large
// V5-09 one owner STOP from the first prompt to the resume, and the release guard next to it: this tree is packed,
// installed into an isolated prefix/HOME and driven through its real hook commands, its `ukit mission` CLI and its omp
// bridge (scripts/e2e/v5-stop-journey-installed.mjs). The baseline is the same drive of the published 5.2.83. The model
// is not called: these are the shipped controls under replayed host payloads, not a live model turn.
// Plan: 11 cases, one heavy fixture in beforeAll, removed in afterAll.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { installSpec } from '../../../scripts/e2e/v5-guard-installed.mjs';
import { driveStopJourney, driveStopUpgrade } from '../../../scripts/e2e/v5-stop-journey-installed.mjs';

const base = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-stop-journey-baseline-5.2.83.json'), 'utf8'));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
let work; let inst; let at; let ms; let up;
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-l7-sj-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  const spec = path.join(work, meta.filename);
  inst = installSpec({ spec, work: path.join(work, 'a') });
  ({ rows: at, ms } = await driveStopJourney(inst));
  up = driveStopUpgrade(installSpec({ spec, work: path.join(work, 'b') }), spec);
}, 1_200_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });

const STOPPED = { 'git commit -m x': 1, 'git push origin main': 1, 'npm publish': 1, 'npm test': 0 };
const FREE = { 'git commit -m x': 0, 'git push origin main': 0, 'npm publish': 0, 'npm test': 0 };
// The stopped task was ordered with "Do not publish.": without STOP only that effect stays refused. 5.2.83 still allowed it.
const BOUND = { ...FREE, 'npm publish': 1 };
const refused = (id) => expect(at[id].denied, id).toEqual(expect.arrayContaining([expect.stringMatching(/^Owner STOP is in effect for this task/)]));

describe('installed owner STOP journey', () => {
  it('V5-09:002 STOP fences the stopped task on every way to start work; another task of the same installation goes on', () => {
    expect(inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    for (const rel of ['stop-coordinator.mjs', 'mission/plan.mjs', 'mission/hooks.mjs', 'mission/goal.mjs'].map((f) => `template_project/.claude/ukit/runtime/${f}`)) expect(sha(path.join(inst.root, rel)), rel).toBe(sha(path.join(PACKAGE_ROOT, rel)));
    expect([at['start-worker'].denied, at['effects-before']]).toEqual([[], BOUND]);
    for (const id of ['new-worker', 'new-shell', 'new-edit', 'same-task-other-session']) refused(id);
    expect(at['cli-worker']).toMatchObject({ exit: 1, out: expect.stringContaining('dispatch d9 REFUSED - Owner STOP') });
    expect(at['cli-job'].out).toContain('job j2 not attached (goal-stopped');
    expect(at['effects-stopped']).toEqual(STOPPED);
    expect([at['other-task-worker'].denied, at['other-task-shell'].denied, at['other-task-effects']]).toEqual([[], [], BOUND]);
  });

  it('V5-09:079 STOP reaches what already runs: the review process ends, the worker and the live job are named with the next step', () => {
    expect(at['start-review']).toEqual({ running: true });
    expect(at['review-after-stop']).toMatchObject({ ended: true, processGone: true, out: expect.stringContaining('cancelled (owner STOP') });
    expect(at.stop.names).toEqual(['d1', 'j1']);
    expect(at['job-status'].out).toMatch(/job j1 running pid=\d+ liveness=alive STILL ALIVE after owner STOP - kill it, then `job end <id> killed`/);
  });

  it('V5-09:299 a late result is recorded with its terminal status and starts nothing: the task stays stopped', () => {
    expect(at['late-events']).toEqual(expect.arrayContaining([{ kind: 'dispatch.end', status: 'completed' }, { kind: 'goal.job.end', status: 'completed' }]));
    expect(at['late-close']).toMatchObject({ exit: 1, out: expect.stringContaining('not-closable') });
    expect(at['late-close'].out).toContain('owner STOP');
    expect(at['effects-after-late']).toEqual(STOPPED);
    refused('late-new-worker');
  });

  it('V5-09:301 an agent suspend, a task notification and a restarted or compacted session leave STOP standing; the owner lifts it', () => {
    expect(at['effects-after-agent-resume']).toEqual(STOPPED);
    refused('agent-resume-worker');
    expect(at.restore.out).toContain('owner STOP in P-');
    expect([at['owner-resume-worker'].denied, at['effects-resumed']]).toEqual([[], BOUND]);
    expect(at.missions).toEqual({ stopped: 1, other: 1 }); // resumed, not restarted
    expect(at['worker-count'].started).toEqual(['d1', 'd7']); // six refused starts left no worker behind
  });

  it('V5-09:109 STOP survives the installation of a newer package over the stopped task and still ends with the owner', () => {
    const held = { guards: [1, 1, 1, 0], worker: true };
    for (const r of [up, base.upgrade]) {
      expect([r.before, r.after, r.late]).toEqual([expect.objectContaining(held), expect.objectContaining(held), expect.objectContaining(held)]);
      expect(r.resumed).toEqual({ guards: [0, 0, r === up ? 1 : 0, 0], worker: false, missions: r.before.missions });
    }
    expect([base.upgrade.from, base.upgrade.to]).toEqual(['5.2.83', '5.2.84']); // recorded: a real older version under the candidate
  });

  it('V5-09:140 development-only work closes on its own evidence; asked-for publishing stays open until its receipt', () => {
    expect([at['dev-only-open'].exit, at['dev-only-verify'].exit, at['dev-only-close'].exit]).toEqual([1, 0, 0]);
    expect(at['dev-only-close'].out).toContain('closable (1/1 requirement(s) satisfied)');
    expect(at['release-close']).toMatchObject({ exit: 1, out: expect.stringContaining('(1/1 requirement(s) satisfied)') });
    expect(at['release-close'].out).toContain('release-receipt-missing: R-1 asks to publish; no publish receipt recorded');
  });

  it('V5-09:372 publishing needs the owner grant for this version, channel and candidate; the refusal names each producer', () => {
    expect(at['grant-none'].out.split('\n').slice(1).map((l) => l.trim())).toEqual(['release-verify: none recorded', 'review: none recorded', 'release-grant: none recorded']);
    expect([at['grant-missing'].exit, at['grant-missing'].out.includes('missing: release-grant)')]).toEqual([1, true]);
    expect(at['grant-other-version'].out).toContain('granted for publish@1.0.0, not publish@1.0.1 (last recorded by session owner-1)');
    expect(at['grant-other-channel'].out).toContain('granted for publish@1.0.1#next, not publish@1.0.1');
    expect([at['grant-other-version'].exit, at['grant-other-channel'].exit, at['grant-exact'].exit]).toEqual([1, 1, 0]);
    expect(at['grant-other-candidate']).toMatchObject({ exit: 1, out: expect.stringContaining('release-verify: bound to superseded candidate cand-1, current is cand-2') });
    expect(at['grant-under-stop']).toMatchObject({ exit: 1, out: expect.stringContaining('owner STOP is in effect') }); // a grant does not outrank STOP
    expect(at['grant-after-resume'].exit).toBe(0);
  });

  it('V5-09:147 with no progress the turn is held once, then released; only the lease holder goes on and refusals name it', () => {
    expect(at['no-progress']).toEqual([true, false, false, false, false, false]);
    expect([at['turn-end-1'].blocked, at['turn-end-2'].blocked]).toEqual([[], []]); // stopped task: never held
    expect(at['lease-other-stop'].blocked).toEqual([]);
    expect(at['lease-other-stop'].notices?.join()).toContain('session a (generation 1) controls this mission');
    expect(at['lease-holder-stop'].blocked).toHaveLength(1);
    for (const id of ['lease-other-worker', 'lease-other-job', 'lease-other-plan']) expect(at[id], id).toMatchObject({ exit: 1, out: expect.stringContaining('held by session a, generation 1') });
    expect(at['lease-other-agent'].denied.join()).toContain('(session a, generation 1): only it may dispatch');
    expect([at.takeover.exit, at['takeover-plan'].exit]).toEqual([0, 0]);
    expect(at['takeover-old']).toMatchObject({ exit: 1, out: expect.stringContaining('held by session b, generation 2') });
  });

  it('V5-09:202 the omp bridge of the same installation gives the same answer for the stopped and for the other task', () => {
    expect(at.omp).toEqual({ block: true, reason: at['new-shell'].denied[0], otherTask: false, agentStart: { block: true, reason: at['new-shell'].denied[0] } });
  });

  it('V5-09:223 the word "stop" inside a task or a quote holds nothing back, and no turn is held more often than in 5.2.83', () => {
    expect(at.corpus.map((x) => [x.id, x.startRefused, x.effects])).toEqual(['question', 'stop-word-in-task', 'stop-in-quote', 'publish-forbidden'].map((id) => [id, 0, [0, 0]]));
    expect(at.corpus[0].heldTurns).toBe(0);
    at.corpus.forEach((x, i) => { expect(x.heldTurns, x.id).toBeLessThanOrEqual(Math.min(1, base.rows.corpus[i].heldTurns)); });
    const held = (r) => r['no-progress'].filter(Boolean).length; expect(held(at)).toBeLessThanOrEqual(held(base.rows));
  });

  it('V5-09:310 what 5.2.83 refused is still refused and what it allowed is still allowed', () => {
    expect([base.version, base.platform.length > 0]).toEqual(['5.2.83', true]);
    for (const id of ['effects-stopped', 'effects-after-late', 'effects-after-agent-resume']) expect(at[id], id).toEqual(base.rows[id]);
    // one intended difference: the owner's "Do not publish." now holds without STOP too
    for (const id of ['effects-before', 'other-task-effects', 'effects-resumed']) { expect(base.rows[id], id).toEqual(FREE); expect(at[id], id).toEqual({ ...base.rows[id], 'npm publish': 1 }); }
    for (const id of Object.keys(at).filter((k) => /^(?:grant|dev-only|release)-/.test(k))) expect(at[id].exit, id).toBe(base.rows[id].exit);
    // the STOP hook does more than an ordinary prompt (checkpoint, cancel) yet stays inside the 15 s hook limit
    expect(ms.stopPrompt).toBeLessThan(15_000);
  });
});
