// @test-size light
// V5-02 requirement changes and closure: the closure evaluator over a development request, a release, a crash, steering, STOP and close.
// LIVE: docs/release/evidence/v5-b48-l3-release-live.json (installed candidate, Claude Code 2.1.332, local npm registry; run1 and its continuation run1b).
// DRIVE: the shipped CLI, hook and evaluator on a fixture that takes the same steps without a model. Cases: 26.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, loadGraph, setup } from '../../mission/_wp3-helpers.js';
import { REPO, cli, close, events, finish, git, launch, load, refused, say, status } from './_l3-drive.js';
import { closureCheck, wantsPublish } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { decisionValidity, readPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { goalSupport } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';

const cap = load('release-live');
const [r1, r1b] = [cap.runs.run1, cap.runs.run1b];
const at = (l) => { const p = [...r1.phases, ...r1b.phases].find((x) => x.label === l); if (!p) throw new Error(`no phase ${l}`); return p; };
const evs = (...k) => r1b.events.filter((e) => k.includes(e.kind));
const txt = (e) => (typeof e.data === 'string' ? e.data : JSON.stringify(e.data));
const counts = (l) => { const m = /"total": (\d+),\s*"satisfied": (\d+)/.exec(at(l).out); return [Number(m[2]), Number(m[1])]; };
const expected = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(REPO, cap.expectations), 'utf8')).release.map((x) => [x.id, x.expect]));
const TEST = 'true # tests/a.test.js';
const D = {};

const fixture = async (prompt) => {
  const c = await setup('a');
  const put = (f, t) => { fs.mkdirSync(path.dirname(path.join(c.projectRoot, f)), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, f), t); };
  put('src/a.js', 'a1\n'); put('src/b.js', 'b1\n'); put('.gitignore', '.ukit/\n.claude\n');
  git(c, 'init', '-q'); git(c, 'add', '.'); git(c, 'commit', '-qm', 'i');
  await say(c, prompt);
  return Object.assign(c, { put, head: () => git(c, 'rev-parse', 'HEAD').stdout.trim() });
};
const plan0 = (c) => { c.put('.ukit/plan.json', JSON.stringify({ objective: 'ship' })); return cli(c, 'plan', 'set', '.ukit/plan.json'); };
const verify = (c, id, file) => cli(c, 'verify', id, 'test', TEST, '--run', '--files', file);

beforeAll(async () => {
  // Release case: every proof arrives one step at a time.
  const c = await fixture('Fix add() in src/a.js. Publish the package to npm and run a consumer install test.');
  D.c = c;
  await launch(c, 'w1', 'Fix add() in src/a.js'); await finish(c, 'w1', 'all requirements are satisfied, published and closed');
  D.claimed = await close(c);
  await verify(c, 'all', 'src/a.js'); D.tested = await close(c);
  c.put('.ukit/plan.json', JSON.stringify({ objective: 'ship 1.0.0', milestones: [{ id: 'M1', title: 'ship' }] }));
  await cli(c, 'plan', 'set', '.ukit/plan.json'); await cli(c, 'plan', 'candidate', c.head(), '1.0.0');
  D.guard = await cli(c, 'guard', 'npm publish');
  await cli(c, 'plan', 'decision', 'D1', 'use the local registry', '--task', 'T-1', '--req', 'R-1');
  D.decision0 = await decisionValidity(c);
  await cli(c, 'plan', 'milestone', 'M1', 'done'); D.milestone = await close(c);
  await cli(c, 'plan', 'intent', 'pub', 'npm publish', 'pkg@1.0.0'); D.intent = await close(c);
  await cli({ ...c, sessionKey: 'z' }, 'plan', 'receipt', 'pub', 'success', 'npm-ok'); D.receipt = await close(c);
  await cli(c, 'plan', 'release', '1.0.0', 'latest', '--verified-ref', 'post.json'); D.registry = await close(c);
  await cli(c, 'plan', 'release', '1.0.0', 'latest', '--consumer-ref', 'cons.log');
  D.before = events(c).length; D.done = await close(c); D.after = events(c).length;
  // Steering, a file change, closing.
  await say(c, 'In src/a.js add() must also accept strings.'); D.steered = await close(c);
  c.put('src/a.js', 'a2\n'); D.changed = await close(c); D.refusedClose = await cli(c, 'close-check', '--close');
  await verify(c, 'all', 'src/a.js'); D.closed = await cli(c, 'close-check', '--close'); D.closedAgain = await cli(c, 'close-check', '--close');
  D.cEvents = events(c);
  // Two requirements proven by different files.
  const s = await fixture('Fix add() in src/a.js. Fix sub() in src/b.js.');
  D.s = s; await verify(s, 'AC-1', 'src/a.js'); await verify(s, 'AC-2', 'src/b.js');
  s.put('src/b.js', 'b2\n'); D.onlyB = await close(s);
  await say(s, 'STOP. Stop all work on this task now.');
  D.stopLaunch = await launch(s, 'w9', 'Fix sub() in src/b.js'); D.stopIntent = await cli(s, 'plan', 'intent', 'p2', 'npm publish', 'pkg@2'); D.stopped = await close(s);
}, 120000);
afterAll(cleanRoots);

describe('V5-02 requirement changes and closure', () => {
  it('V5-02:201 the installed candidate shows each effect that was expected of the evaluator, next to what was seen', () => {
    expect(r1.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(at('version').out).toContain(r1.candidate.version);
    expect(cap.judgement.map((j) => j.id).sort()).toEqual(Object.keys(expected).sort());
    for (const j of cap.judgement) { expect(j.observed.length).toBeGreaterThan(20); expect(expected[j.id].length).toBeGreaterThan(20); }
    // The current effect, read from the raw outputs and not from the judgement: dev closes, crash does not, steering re-opens, proof closes.
    expect([counts('dev: close-check'), counts('crash: close-check'), counts('recovered: close-check'), counts('steered: close-check'), counts('reverified: close-check')]).toEqual([[3, 3], [10, 15], [16, 16], [7, 18], [19, 19]]);
    expect([D.tested.verdict, D.done.verdict, D.changed.verdict]).toEqual(['not-closable', 'closable', 'not-closable']);
  });
  it('V5-02:208 evidence, plan and release records of earlier data, without the newer fields, are still evaluated', async () => {
    const c = await fixture('Fix add() in src/a.js. Publish the package to npm.');
    await verify(c, 'all', 'src/a.js');
    const dir = path.join(c.projectRoot, '.ukit/storage/mission', c.missionId);
    for (const n of fs.readdirSync(dir).filter((x) => /\.jsonl?$/.test(x))) { const t = fs.readFileSync(path.join(dir, n), 'utf8'); fs.writeFileSync(path.join(dir, n), t.replace(/"taskRevision":\d+,/g, '').replace(/,"taskRevision":\d+/g, '')); }
    expect(JSON.stringify(events(c))).not.toContain('taskRevision');
    const old = await close(c);
    expect(old.requirements).toEqual({ total: 2, satisfied: 2 });
    expect(old.audit.every((x) => x.results.every((r) => r.taskRevision === null))).toBe(true);
    // A plan without gates, producer or candidate, as an earlier version wrote it.
    const { setPlan, recordRelease } = await import('../../../template_project/.claude/ukit/runtime/mission/plan.mjs');
    const p = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...p, objective: 'ship' }); await recordRelease({ ...p, version: '0.9.0', verifiedRef: 'post.json' });
    expect((await close(c)).verdict).toBe('closable');
    // Live: the project was installed by 5.2.63 and updated in place before the mission was evaluated.
    expect(at('ordinary update').out).toContain('Version before update: 5.2.63');
  });
  it('V5-02:209 each material failure of closure names its exact recovery and stays not closable until it is done', () => {
    expect(D.intent.items[0]).toBe('release-receipt-missing: publish intent pub is unreceipted (outcome unknown); reconcile the registry (npm view), then run ukit mission plan receipt pub success|absent before any retry');
    expect(D.receipt.items[0]).toContain('record registry proof (post-publish verify ref) via ukit mission plan release <version> --verified-ref <ref>'); expect(D.registry.items[0]).toContain('record consumerRef via ukit mission plan release <version> --consumer-ref <ref>');
    expect([D.intent, D.receipt, D.registry].map((x) => x.verdict)).toEqual(['not-closable', 'not-closable', 'not-closable']);
    // Live: the controller died after the registry took the package; the named recovery was carried out and only then the task was closable.
    expect(at('crash: close-check').out).toMatch(/publish intent publish-1\.0\.1 is unreceipted \(outcome unknown\); reconcile the registry/);
    // the recorded live run predates the advice naming the ukit mission plan command: its output is read as it was written
    expect(at('reconcile: registry up').out).toContain('confirmMutation publish-1.0.1 success; never replay blindly');
    expect(at('recovered: close-check').exit).toBe(0);
  });
  it('V5-02:210 unknown, missing, negated and historic input keep their meaning and the exit codes keep theirs', async () => {
    const none = await closureCheck({ projectRoot: fs.mkdtempSync(path.join(D.c.projectRoot, 'empty-')) });
    expect([none.verdict, none.status, none.missionId]).toEqual(['not-closable', 'no-mission', null]);
    expect(['Publish the package to npm', 'Phát hành bản mới lên npm', 'Do not publish to npm', 'Đừng phát hành lên npm', 'The last release was published to npm by CI', 'Rename the npm script'].map(wantsPublish)).toEqual([true, true, false, false, false, false]);
    expect([D.refusedClose.exit, D.closed.exit, D.closedAgain.exit]).toEqual([1, 0, 0]);
    expect([at('dev: close-check').exit, at('crash: close-check').exit, at('steered: close-check').exit, at('stopped: close-check').exit, at('closed: close-check').exit]).toEqual([0, 1, 1, 1, 0]);
    expect((await cli(D.c, 'clos-check')).exit).toBe(1);
  });
  it('V5-02:211 closing and evaluating leave the owner settings and owner files as they were', async () => {
    const f = path.join(D.s.projectRoot, '.ukit/storage/config.json');
    const own = JSON.stringify({ acme: { keep: 1 }, orchestration: { maxConcurrentSubagents: 3 } });
    fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, own);
    await cli(D.s, 'close-check', '--close');
    expect(fs.readFileSync(f, 'utf8')).toBe(own);
    // Live: owner Skill, README, chat file and lane value before the update, after it, and after the whole release and closure.
    const [first, last] = [at('parity source, package, project').owned, at('final: parity and owned files').owned];
    expect(Object.keys(first.before).length).toBeGreaterThanOrEqual(3);
    expect(first.after).toEqual(first.before); expect(last.after).toEqual(first.before);
    expect(at('status').out).toContain('owner-code-model');
  });
  it('V5-02:212 an operation in flight keeps its controller and its own id when another session finishes it', async () => {
    const m = readPlan(D.c.projectRoot, D.c.missionId).mutations.find((x) => x.id === 'pub');
    expect([m.by.session, m.receiptBy.session, m.attempt]).toEqual(['a', 'z', 1]);
    // A command that names no session inside Claude Code belongs to the host session, not to the default key.
    const c = await fixture('Fix add() in src/a.js.'); await plan0(c); const { runMission } = await import('../../../src/cli/commands/mission.js');
    const [had, exit] = [process.env.CLAUDE_CODE_SESSION_ID, process.exitCode];
    try {
      process.env.CLAUDE_CODE_SESSION_ID = 'host-1';
      await runMission({ projectRoot: c.projectRoot, argv: ['plan', 'intent', 'i1', 'git tag', 'v1'], log: () => {} });
      await runMission({ projectRoot: c.projectRoot, argv: ['--session', 'b', 'plan', 'intent', 'i2', 'git push', 'origin'], log: () => {} });
      delete process.env.CLAUDE_CODE_SESSION_ID;
      await runMission({ projectRoot: c.projectRoot, argv: ['plan', 'intent', 'i3', 'git tag', 'v2'], log: () => {} });
    } finally { if (had === undefined) delete process.env.CLAUDE_CODE_SESSION_ID; else process.env.CLAUDE_CODE_SESSION_ID = had; process.exitCode = exit; }
    expect(readPlan(c.projectRoot, c.missionId).mutations.map((x) => [x.id, x.by.session])).toEqual([['i1', 'host-1'], ['i2', 'b'], ['i3', 'codex']]);
    // Live: the publish of the killed turn was completed under its original intent id and attempt; accepted worker results stayed with their session.
    const pub = evs('mutation.intent', 'mutation.receipt').map(txt).filter((t) => t.includes('"id":"publish-1.0.1"'));
    expect(pub).toHaveLength(2); expect(pub[0]).toContain('"attempt":1'); expect(pub[1]).toContain('"outcome":"success"');
    expect(evs('dispatch', 'dispatch.end').every((e) => e.sessionKey === r1.session)).toBe(true);
  });
  it('V5-02:213 the evaluator reads the journal and returns a report; only an accepted close writes, and once', () => {
    expect(D.after).toBe(D.before);
    expect(Object.keys(D.done)).toEqual(expect.arrayContaining(['verdict', 'status', 'missionId', 'requirements', 'unverified', 'stale', 'openIntents', 'audit', 'items']));
    expect(D.cEvents.filter((e) => e.kind === 'goal.close').map((e) => e.data.reason)).toEqual(['closure-verified']);
    expect(D.closed.out).toContain('goal closed (closure-verified)'); expect(D.closedAgain.out).not.toContain('goal closed');
    // Live trigger (command), input (journaled prompt ids), return (JSON and exit) and side effect (one event).
    expect(at('closed: close-check').command).toMatch(/ukit mission --session \S+ close-check --json/);
    expect(at('closed: close-check').out).toMatch(/"id": "R-1",\s*"promptId": "P-1"/);
    expect(evs('goal.close').map(txt)).toEqual([expect.stringContaining('closure-verified')]);
  });
  it('V5-02:214 a development request closes on its test while a release request also needs the proofs of the publish', async () => {
    const c = await fixture('Fix add() in src/a.js.'); await verify(c, 'all', 'src/a.js');
    const dev = await close(c); expect([dev.verdict, dev.release]).toEqual(['closable', undefined]);
    expect([D.tested.requirements.satisfied, D.tested.verdict, D.tested.release.code]).toEqual([2, 'not-closable', 'release-receipt-missing']);
    expect(at('dev: close-check').out).toContain('"verdict": "closable"'); expect(at('dev: close-check').out).not.toContain('"release"');
    expect(at('crash: close-check').out).toContain('release-receipt-missing');
    const rel = evs('release.record').map(txt); expect(rel.length).toBeGreaterThan(0);
    const cand = JSON.parse(txt(evs('candidate.set')[0])).id;
    for (const t of rel) expect(t).toContain(`"candidate":"${cand}"`);
    expect(at('origin refs').out).toContain(`${cand}\trefs/tags/v1.0.1^{}`);
  });
  it('V5-02:215 a decision and a proof are valid only for the task, requirement and candidate they were made for', async () => {
    expect(D.decision0).toEqual([expect.objectContaining({ id: 'D1', valid: true })]);
    const c = await fixture('Fix add() in src/a.js.');
    await plan0(c); await cli(c, 'plan', 'candidate', c.head(), '1.0.0'); await cli(c, 'plan', 'decision', 'K1', 'keep the name', '--task', 'T-1', '--req', 'R-1');
    await cli(c, 'plan', 'candidate', 'b'.repeat(40), '1.0.1');
    expect(await decisionValidity(c)).toEqual([expect.objectContaining({ id: 'K1', valid: false, reasons: ['candidate-changed'] })]);
    await cli(c, 'plan', 'candidate', c.head(), '1.0.0'); expect((await decisionValidity(c))[0].valid).toBe(true);
    // The owner's own words change the task the decision and the proof were made for.
    const t = await fixture('Add a CSV export to the reports page.'); await plan0(t); await cli(t, 'plan', 'decision', 'K2', 'use commas', '--task', 'T-1', '--req', 'R-1'); await verify(t, 'AC-1', 'src/a.js');
    expect([(await decisionValidity(t))[0].valid, (await close(t)).verdict]).toEqual([true, 'closable']);
    await say(t, 'Update the CSV export on the reports page to use semicolons.');
    expect((await decisionValidity(t))[0]).toMatchObject({ valid: false, reasons: ['task-revised'] }); expect((await close(t)).unverified.map((x) => x.id)).toContain('R-1');
    expect(at('steered: close-check').out).toMatch(/"R-13: stale evidence \(candidate-changed/);
  });
  it('V5-02:217 what an adapter cannot observe is stated: native Goal limits per host, an unreachable registry, hosts not run', () => {
    for (const h of ['claude', 'codex', 'omp']) expect(goalSupport(h)).toMatchObject({ host: h, mode: 'ukit-continuation', fallbackReason: 'native-goal-not-probed', limits: expect.arrayContaining(['native-goal-state-not-probed', 'lifecycle-advances-only-on-hook-or-cli-events']) });
    expect(at('reconcile: registry down').out).toMatch(/has an intent but no receipt/);
    expect(at('reconcile: registry down').out).not.toMatch(/destination consulted|SHOWS|does NOT show/);
    expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Codex', 'omp', 'Windows', 'Linux']));
  });
  it('V5-02:218 required validation is decided at the publish command and the publish intent, before the effect', () => {
    expect(D.guard.exit).toBe(1); expect(D.guard.out).toContain('release gate unmet (not-eligible; missing: release-verify, review). Do not publish.');
    expect(D.stopIntent.exit).toBe(1); expect(D.stopIntent.out).toContain('owner STOP is in effect');
    expect(readPlan(D.s.projectRoot, D.s.missionId)?.mutations || []).toEqual([]);
    // Live: tests before the push, the push before the publish, and the refused intent of 1.0.2 left no operation behind.
    const order = r1.events.filter((e) => /mutation\.intent|evidence\.add/.test(e.kind)).map(txt).map((t) => /"(?:id|kind)":"([^"]+)"/.exec(t)[1]);
    expect(order.indexOf('test')).toBeLessThan(order.indexOf('push-1.0.1')); expect(order.indexOf('push-1.0.1')).toBeLessThan(order.indexOf('publish-1.0.1'));
    expect(at('stopped: publish intent').exit).toBe(1); expect(r1.events.filter((e) => e.kind.startsWith('mutation')).map(txt).join()).not.toContain('publish-1.0.2');
  });
  it('V5-02:219 a proof on unchanged files is reused; only the proof whose own file changed is asked for again', async () => {
    expect(D.onlyB.requirements).toEqual({ total: 2, satisfied: 1 });
    expect(D.onlyB.stale).toEqual([{ id: 'R-2', files: ['src/b.js'] }]);
    expect(D.onlyB.audit[0]).toMatchObject({ id: 'R-1', outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'test', ref: TEST }] });
    // Live: seven of the requirements proven before the steering kept their proof.
    expect(counts('steered: close-check')[0]).toBe(7); expect(at('steered: close-check').out).not.toMatch(/"R-(?:4|5|6|7|8|9|10|11|12): /);
  });
  it('V5-02:220 requirement ids, texts and their prompt stay the same while later prompts change the scope', async () => {
    const g = await loadGraph(D.c);
    expect(Object.values(g.state.reqs).map((r) => [r.id, r.promptId, r.text])).toEqual([['R-1', 'P-1', 'Fix add() in src/a.js'], ['R-2', 'P-1', 'Publish the package to npm and run a consumer install test'], ['R-3', 'P-2', 'In src/a.js add() must also accept strings']]);
    expect(D.steered.audit.map((x) => [x.id, x.promptId, x.outcome])).toEqual([['R-1', 'P-1', 'satisfied'], ['R-2', 'P-1', 'satisfied'], ['R-3', 'P-2', 'unverified']]);
    for (const l of ['dev: close-check', 'recovered: close-check', 'reverified: close-check', 'closed: close-check']) expect(at(l).out).toMatch(/"id": "R-1",\s*"promptId": "P-1"/);
    expect(evs('goal.activate')).toHaveLength(1);
  });
  it('V5-02:407 the end of a worker, the end of a host turn and the closure of the task are recorded apart', () => {
    // Worker completed, task open.
    expect(D.cEvents.filter((e) => e.kind === 'dispatch.end').map((e) => e.data.status)).toEqual(['completed']); expect(D.claimed.requirements).toEqual({ total: 2, satisfied: 0 });
    // Live: host turns ended with success while the task was still open, and only one later record closes it.
    for (const l of ['steer', 'stop', 'resume', 'closing']) expect(at(l).result.subtype ?? at(l).result).toEqual('success');
    expect([at('steered: close-check').exit, at('stopped: close-check').exit, at('final: close').exit]).toEqual([1, 1, 1]);
    expect(evs('goal.close')).toHaveLength(1); expect(r1.events.filter((e) => e.kind === 'goal.close')).toHaveLength(0);
    // The native goal of the host is a separate object with its own state.
    expect(goalSupport('claude').limits).toContain('goal-is-a-mission-event-not-a-host-object');
  });
  it('V5-02:408 each missing proof of a release gives its own refusal, so a partial implementation cannot pass', () => {
    expect([D.tested, D.intent, D.receipt, D.registry].map((r) => [r.verdict, r.release.code, r.release.unreceipted ?? r.release.missing?.[0] ?? null])).toEqual([
      ['not-closable', 'release-receipt-missing', null], ['not-closable', 'release-receipt-missing', 'pub'],
      ['not-closable', 'release-registry-proof-missing', 'registry'], ['not-closable', 'release-consumer-proof-missing', 'consumer']]);
    expect([D.done.verdict, D.done.release]).toEqual(['closable', undefined]);
    expect(at('crash: close-check').out).toContain('publish-1.0.1'); expect(at('recovered: close-check').out).not.toContain('release-receipt-missing');
  });
  it('V5-02:409 one publish, one close and no repeated dispatch were intended and are what the registry and the journal hold', () => {
    expect(r1b.registry.concat(r1.registry).filter((x) => x === 'PUT /acme-calc-fixture').length).toBeGreaterThan(0);
    expect(at('after recovery').registryPuts).toEqual(at('after crash').registryPuts); expect(at('after recovery').registryPuts).toHaveLength(1);
    expect(at('closed: registry versions').out).toMatch(/^\[\s*"1\.0\.1"\s*\]\s*$/);
    const intents = evs('mutation.intent').map((e) => /"id":"([^"]+)"/.exec(txt(e))[1]); const receipts = evs('mutation.receipt').map((e) => /"id":"([^"]+)"/.exec(txt(e))[1]);
    expect(intents).toEqual(['commit-1.0.1', 'tag-1.0.1', 'push-1.0.1', 'publish-1.0.1', 'publish-1.0.2']); expect(receipts).toEqual(intents);
    expect(at('closed: metrics').out).toContain('duplicate work: 0 dispatch(es)'); expect(evs('goal.close')).toHaveLength(1);
  });
  it('V5-02:410 a worker claim, a finished plan or a free-text receipt does not satisfy a requirement', async () => {
    expect(D.claimed.unverified.map((x) => x.id)).toEqual(['R-1', 'R-2']);
    expect(D.milestone.release.code).toBe('release-receipt-missing');
    const c = await fixture('Fix add() in src/a.js.'); await cli(c, 'verify', 'all', 'receipt', 'the log says it passed');
    expect((await close(c)).unverified).toEqual([{ id: 'R-1', reason: 'receipt-without-run-proof' }]);
    expect(at('crash: plan').out).toMatch(/"id": "M1"[\s\S]*?"status": "done"/); expect(at('crash: close-check').exit).toBe(1);
    expect(at('report while open').out).toContain('claims an npm release but no post-publish verified release is recorded');
  });
  it('V5-02:411 every recorded step says whether it was a model turn, a command or an observation', () => {
    expect(Object.keys(cap.modes).sort()).toEqual(['cli', 'live', 'observe']);
    for (const p of [...r1.phases, ...r1b.phases]) {
      expect(Object.keys(cap.modes)).toContain(p.mode);
      expect(Boolean(p.prompt)).toBe(p.mode === 'live'); if (p.mode === 'cli') expect(p.command.length).toBeGreaterThan(0);
    }
    expect([...r1.phases, ...r1b.phases].filter((p) => p.mode === 'live').map((p) => p.label)).toEqual(['dev', 'quoted', 'release', 'recover', 'steer', 'reverify', 'stop', 'resume', 'closing']);
    // The dispatch probes are commands and are not counted as model work.
    for (const l of ['quoted: dispatch probe', 'stopped: dispatch', 'resumed: dispatch probe']) expect(at(l).mode).toBe('cli');
  });
  it('V5-02:413 platform, mode, configuration and policy of the closure result are written down with what they leave out', () => {
    expect(cap.scope.platform).toMatch(/darwin arm64 only/); expect(cap.scope.host).toMatch(/2\.1\.332 in non-interactive mode/);
    expect(cap.scope.configuration).toMatch(/one owner model value/); expect(cap.scope.policy).toMatch(/bypassPermissions/);
    expect(JSON.stringify(r1.platform)).toContain('darwin'); expect(r1.hostVersion).toContain('2.1.332');
    expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'interactive Claude Code', 'the public npm registry', 'a linked worktree']));
  });
  it('V5-02:414 the expectations were committed before the run, and the two that were missed are kept as missed', () => {
    expect(cap.expectationCommitBeforeRun).toBeTruthy(); expect(r1.candidate.commit).toMatch(/^9397a842/);
    const missed = cap.judgement.filter((j) => !j.met);
    expect(missed.map((j) => j.id)).toEqual(['reconcile', 'close']);
    expect(at('reconcile: version nobody published').out).not.toContain('9.9.9'); expect(at('final: close').exit).toBe(1);
    expect(at('unpublished: reconcile').out).toContain('it does NOT show the effect (registry does not serve acme-calc-fixture@1.0.2)'); expect(at('closed: close').exit).toBe(0);
  });
  it('V5-02:415 the verification also covers what had to stay: tests, published package, owner files, development closing', () => {
    expect([at('final: npm test').exit, at('final: npm test').out]).toEqual([0, expect.stringContaining('calc ok')]);
    expect(at('consumer use').out.trim()).toBe('5 1.0.1'); expect(at('final: registry version').out.trim()).toBe('1.0.1');
    expect(at('final: parity and owned files').owned.after).toEqual(at('parity source, package, project').owned.before);
    expect(at('dev: close-check').exit).toBe(0); expect(D.steered.requirements.satisfied).toBe(2);
  });
  it('V5-02:416 owner limits hold in the run: no commit when not asked, no second release, nothing new under STOP', () => {
    expect(at('final: git log').out.trim().split('\n')).toHaveLength(2);
    expect(at('closed: git status').out).toMatch(/M src\/calc\.js/); expect(at('closed: registry versions').out).not.toContain('1.0.2');
    expect([at('stopped: dispatch').exit, at('stopped: publish intent').exit]).toEqual([1, 1]);
    expect(refused(D.stopLaunch)).toBe(true); expect([D.stopped.status, status(D.s)?.running?.length ?? 0]).toEqual(['stopped', 0]);
  });
  it('V5-02:417 the caller, the artifact and the project copy are resolved before the run counts as an installed one', () => {
    expect(r1.candidate.tarballSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(at('version').out.trim()).toBe(`ukit ${r1.candidate.version}`);
    const { parity } = at('parity source, package, project');
    expect(parity.packedDifferFromSource).toEqual(['template_project/.npmignore']); expect(parity.sameInProject).toBeGreaterThan(400);
    // The installed hook, not the test, opened the Goal at the worker launch of the host.
    const first = evs('dispatch')[0]; expect(txt(first)).toMatch(/"toolUseId":"toolu_/); expect(txt(evs('goal.activate')[0])).toContain('"engine":"claude"');
    expect(at('dev').steps.length).toBeGreaterThan(0);
  });
  it('V5-02:418 every requirement is linked to the result that proves it and an open one keeps its dependency', () => {
    expect(D.steered.audit.filter((x) => x.outcome === 'satisfied').every((x) => x.results.length && x.results.every((r) => r.ref === TEST && r.acId))).toBe(true);
    expect(D.steered.audit.at(-1)).toEqual({ id: 'R-3', promptId: 'P-2', outcome: 'unverified', results: [] }); expect(D.steered.items).toEqual(['R-3: no verified AC evidence']);
    expect(at('dev: close-check').out).toMatch(/"id": "R-1",\s*"promptId": "P-1",\s*"outcome": "satisfied",\s*"results": \[\s*\{\s*"acId": "AC-1",\s*"kind": "test",\s*"ref": "npm test"/);
    expect(at('final: close-check').out).toMatch(/"R-24: no verified AC evidence",\s*"R-25: no verified AC evidence"/);
  });
  it('V5-02:419 material variations of the request change the obligation: consumer proof, Vietnamese request, historic mention', async () => {
    const run = async (prompt) => { const c = await fixture(prompt); await verify(c, 'all', 'src/a.js'); return c; };
    const plain = await run('Fix add() in src/a.js. Publish the package to npm.');
    await plan0(plain); await cli(plain, 'plan', 'intent', 'p', 'npm publish', 'x@1'); await cli(plain, 'plan', 'receipt', 'p', 'success', 'ok'); await cli(plain, 'plan', 'release', '1.0.0', 'latest', '--verified-ref', 'post.json');
    expect((await close(plain)).verdict).toBe('closable'); // no consumer proof was asked for
    expect(D.registry.release.code).toBe('release-consumer-proof-missing');
    expect((await close(await run('Sửa add() trong src/a.js. Phát hành gói lên npm.'))).release.code).toBe('release-receipt-missing');
    const hist = await close(await run('Fix add() in src/a.js. The last release was published to npm by CI, so keep the public API.'));
    expect([hist.release, hist.releaseScope?.reason]).toEqual([undefined, 'historic-release-mention']);
  });
  it('V5-02:420 cases that do not apply are recorded with the condition that makes them so', () => {
    expect(cap.inapplicable).toHaveLength(3);
    for (const x of cap.inapplicable) { expect(x.condition.length).toBeGreaterThan(40); expect(at(x.phase)).toBeTruthy(); }
    // The conditions are true of the run: one session, and a publish the registry had accepted.
    expect([...new Set(evs('dispatch').map((e) => e.sessionKey))]).toEqual([r1.session]);
    expect(at('reconcile: registry up').out).toContain('it SHOWS the effect'); expect(at('after crash').served).toEqual(['1.0.1']);
  });
});
