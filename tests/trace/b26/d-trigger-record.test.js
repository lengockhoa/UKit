// @test-size medium
// b26 lane D, family 15: one real invocation per row, then the persisted record is read back and its trigger, input
// representation, return value and side effects are each asserted against the actual call. 3 cases.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, setCandidate, recordDecision, decisionValidity, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { dispatchStart, dispatchEnd, stopGoal, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
// A secret-shaped value that must never be persisted verbatim (assembled at runtime so no literal token sits in the source).
const SECRET = `ghp_${'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8'}`;
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
// every byte UKit persisted for the mission (journal, events, side files): the raw secret must appear in none of them
function persistedBytes(c) {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out.push(fs.readFileSync(p, 'utf8')); } };
  walk(path.join(c.projectRoot, '.ukit'));
  return out.join('\n');
}
// every file under the project's .ukit storage, keyed by relative path, to see exactly which files one call touched
function snapshot(c) {
  const out = {};
  const root = path.join(c.projectRoot, '.ukit');
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else out[path.relative(root, p)] = fs.readFileSync(p, 'utf8'); } };
  walk(root);
  return out;
}
const journalLines = (c) => fs.readFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'journal.jsonl'), 'utf8').split('\n').filter(Boolean);

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('family 15: the actual trigger, input representation, return value and side effects are recorded', () => {
  it('[V5-08:152] steering capture records its trigger, a hashed+redacted input, its return value and the side effects on candidate-bound decisions', async () => {
    const c = await setup('s1');
    await send(c, MASTER);
    expect((await setPlan({ ...lib(c), objective: 'reports export', milestones: [{ id: 'A', title: 'export' }] })).ok).toBe(true);
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    expect((await recordDecision({ ...lib(c), id: 'D1', decision: 'comma separator', taskId: 'T-1', reqId: 'R-1' })).ok).toBe(true);
    expect((await recordDecision({ ...lib(c), id: 'D2', decision: 'paged viewer', taskId: 'T-2', reqId: 'R-2' })).ok).toBe(true);
    const linesBefore = journalLines(c).length;
    const steer = `Update the CSV export on the reports page to use semicolons, push with ${SECRET}.`;
    // the one invocation: the host's prompt-submit hook delivers the owner's steering prompt
    const ret = await send(c, steer);
    // return value: the hook's additional-context string, exactly what the host receives
    // (one line: the delivery-language instruction; no playbook note and no drift line for this steering prompt)
    expect(ret.split('\n')).toHaveLength(1);
    expect(ret).toMatch(/^Final report to owner: /);
    expect(ret).not.toContain('[mission] drift');
    expect(ret).not.toContain(SECRET);
    // trigger: host engine, session (key + hashed host session id) and the hook origin are on the journal record
    const rec = listPrompts(c.projectRoot, c.missionId).at(-1);
    expect(rec).toMatchObject({ promptId: 'P-2', sessionKey: 's1', engine: 'codex', origin: 'user', ownerStop: false, sessionIdHash: sha('s1') });
    // input representation: sha256 of the exact original + the redacted text with the redaction count, never the raw secret
    expect(rec.textSha256).toBe(sha(steer));
    expect(rec.text).toBe(steer.replace(SECRET, '[REDACTED:GitHub token]'));
    expect(rec.redactions).toEqual([{ label: 'GitHub token', count: 1 }]);
    expect(persistedBytes(c)).not.toContain(SECRET);
    // side effects: one journal line, one prompt event carrying the same hash, the steered task revised, its decision invalidated
    expect(journalLines(c).length).toBe(linesBefore + 1);
    const ev = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'prompt').at(-1);
    expect(ev).toMatchObject({ sessionKey: 's1', engine: 'codex', ref: { promptId: 'P-2' }, data: { origin: 'user', textSha256: sha(steer) } });
    const g = await loadGraph(c);
    expect([g.state.tasks['T-1'].revision, g.state.tasks['T-2'].revision ?? 1]).toEqual([2, 1]);
    // candidate drift is told apart from steering: D1 is bound to cand-1 (unchanged) and goes stale only for the revision
    expect(readPlan(c.projectRoot, c.missionId).decisions.find((d) => d.id === 'D1')).toMatchObject({ candidate: 'cand-1', taskRev: 1 });
    let v = await decisionValidity(lib(c));
    expect(v.find((d) => d.id === 'D1')).toMatchObject({ valid: false, reasons: ['task-revised'] });
    expect(v.find((d) => d.id === 'D2')).toMatchObject({ valid: true, reasons: [] });
    await setCandidate({ ...lib(c), id: 'cand-2', version: '1.0.1' });
    v = await decisionValidity(lib(c));
    expect(v.find((d) => d.id === 'D1').reasons).toEqual(['candidate-changed', 'task-revised']);
    expect(v.find((d) => d.id === 'D2').reasons).toEqual(['candidate-changed']);
  });

  it('[V5-09:091] a late background result after STOP records its trigger, redacted input, cancelled disposition and the genuine reported outcome', async () => {
    const c = await setup('s1');
    const desc = `Rebuild the index using ${SECRET}`;
    const start = await dispatchStart({ ...lib(c), sessionKey: 's1', engine: 'codex', toolUseId: 'late-1', description: desc, subagentType: 'worker', background: true });
    expect(start).toMatchObject({ ok: true, jobStarted: true });
    expect((await stopGoal({ ...lib(c), sessionKey: 's1' })).running.map((r) => r.toolUseId)).toEqual(['late-1']);
    // the background launch ack alone never ends the job
    expect(await dispatchEnd({ ...lib(c), sessionKey: 's1', toolUseId: 'late-1', status: 'completed' })).toEqual({ ok: true, skipped: 'background-launch-ack' });
    // the one invocation under test: the late result notification arrives after STOP
    const ret = await dispatchEnd({ ...lib(c), sessionKey: 's1', toolUseId: 'late-1', status: 'completed', force: true, observedModel: 'claude-sonnet-4' });
    expect(ret).toEqual({ ok: true, duplicate: false });
    const evs = readEvents(c.projectRoot, c.missionId);
    const d = evs.find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'late-1');
    const end = evs.find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'late-1');
    // trigger: host engine, session, background flag of the dispatch the late result belongs to
    expect(d).toMatchObject({ sessionKey: 's1', engine: 'codex', data: { host: 'codex', background: true, subagentType: 'worker' } });
    expect(end).toMatchObject({ sessionKey: 's1', engine: 'codex', data: { goalId: start.goalId, toolUseId: 'late-1', status: 'completed', observedModel: 'claude-sonnet-4' } });
    // input representation: the description is stored redacted; the raw secret is in no persisted byte
    expect(d.data.description).toBe('Rebuild the index using [REDACTED:GitHub token]');
    expect(persistedBytes(c)).not.toContain(SECRET);
    // side effects: one dispatch.end row; the plan job is settled cancelled (STOP wins) and keeps the genuine reported result
    expect(evs.filter((e) => e.kind === 'dispatch.end')).toHaveLength(1);
    const jobEnd = evs.filter((e) => e.kind === 'job.end');
    expect(jobEnd).toHaveLength(1);
    expect(jobEnd[0].data).toMatchObject({ outcome: 'cancelled', reported: 'success', ref: 'late-1' });
    expect(goalStatus(c.projectRoot, c.missionId, 's1').openJobs).toEqual([]);
  });

  it('[V5-11:152] the exact release candidate intent and receipt record their command trigger, normalized input, return line and event rows', async () => {
    const c = await setup('codex');
    const git = (...a) => execFileSync('git', a, { cwd: c.projectRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    git('init', '-q');
    fs.writeFileSync(path.join(c.projectRoot, 'a.txt'), 'a\n');
    git('add', 'a.txt');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init');
    const head = git('rev-parse', 'HEAD');
    expect((await acquireController({ ...lib(c), sessionKey: 'codex', ttlMs: 60000 })).generation).toBe(1);
    const cli = async (...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l) }); return lines; };
    fs.writeFileSync(path.join(c.projectRoot, 'plan.json'), JSON.stringify({ objective: 'ship 5.0.16', milestones: [{ id: 'R', title: 'release' }] }));
    expect(await cli('plan', 'set', 'plan.json')).toEqual(['[UKit] mission plan: set.']);
    expect(await cli('plan', 'candidate', 'cand-5.0.16', '5.0.16')).toEqual(['[UKit] mission plan: candidate cand-5.0.16.']);
    // the one invocation under test: the Codex CLI records the publish intent for the exact candidate
    const eventsBefore = readEvents(c.projectRoot, c.missionId).length;
    const filesBefore = snapshot(c);
    const out = await cli('plan', 'intent', 'pub-1', 'npm publish', `registry ${SECRET}`);
    expect(out).toEqual(['[UKit] mission plan: intent pub-1 recorded.']);
    expect(process.exitCode).toBe(0);
    // every row this one call wrote, in order, and nothing else: the effect row, then its command trigger record
    const written = readEvents(c.projectRoot, c.missionId).slice(eventsBefore);
    expect(written.map((e) => e.kind)).toEqual(['mutation.intent', 'cli.command']);
    const filesAfter = snapshot(c);
    // no other row anywhere (changed or newly created): only the event log grew; the other touched files are its index
    // (seq +2), the derived plan fold cache (rewritten or first written) and the controller heartbeat the write held
    const mdir = `storage/mission/${c.missionId}/`;
    expect(Object.keys(filesAfter).filter((k) => filesAfter[k] !== filesBefore[k] && k !== `${mdir}controller.json`).sort()).toEqual(
      ['events.jsonl', 'meta.json', 'plan-fold.json'].map((f) => mdir + f),
    );
    expect(filesAfter[`${mdir}events.jsonl`].startsWith(filesBefore[`${mdir}events.jsonl`])).toBe(true);
    expect(filesAfter[`${mdir}events.jsonl`].slice(filesBefore[`${mdir}events.jsonl`].length).split('\n').filter(Boolean)).toHaveLength(2);
    expect(JSON.parse(filesAfter[`${mdir}meta.json`]).seq).toBe(JSON.parse(filesBefore[`${mdir}meta.json`]).seq + 2);
    const ctl = (s) => { const { heartbeat, ...rest } = JSON.parse(s); return rest; };
    expect(ctl(filesAfter[`${mdir}controller.json`])).toEqual(ctl(filesBefore[`${mdir}controller.json`]));
    expect(written[1]).toMatchObject({ kind: 'cli.command', sessionKey: 'codex', engine: 'cli' });
    expect(written[1].data).toEqual({
      command: 'plan intent pub-1 npm publish registry [REDACTED:GitHub token]',
      status: 'ok', exitCode: 0, detail: '[UKit] mission plan: intent pub-1 recorded.',
    });
    const intent = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'mutation.intent');
    expect(intent).toHaveLength(1);
    // trigger: the command's session (Codex CLI default session) and the controller generation it held; normalized input:
    // the candidate id, the git HEAD it was made on, the attempt and a redacted target
    expect(intent[0].data).toEqual({ id: 'pub-1', action: 'npm publish', target: 'registry [REDACTED:GitHub token]', head, attempt: 1, candidate: 'cand-5.0.16', by: { session: 'codex', generation: 1 } });
    expect(persistedBytes(c)).not.toContain(SECRET);
    // side effect: the plan fold shows the intent as unknown on that candidate until a receipt lands
    expect(readPlan(c.projectRoot, c.missionId).mutations).toEqual([expect.objectContaining({ id: 'pub-1', status: 'unknown', candidate: 'cand-5.0.16', head, by: { session: 'codex', generation: 1 } })]);
    expect(await cli('plan', 'receipt', 'pub-1', 'success', 'npm', '5.0.16')).toEqual(['[UKit] mission plan: receipt pub-1 success.']);
    const m = readPlan(c.projectRoot, c.missionId).mutations[0];
    expect(m).toMatchObject({ id: 'pub-1', status: 'success', ref: 'npm 5.0.16', candidate: 'cand-5.0.16', receiptBy: { session: 'codex', generation: 1 } });
    // a second session's write is refused and leaves no row
    const other = await (async () => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv: ['plan', 'intent', 'pub-2', 'npm publish'], log: (l) => lines.push(l), sessionKey: 'intruder' }); return lines; })();
    expect(other.join('\n')).toContain('refused (controller-held)');
    expect(readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'mutation.intent')).toHaveLength(1);
  });
});
