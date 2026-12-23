// @test-size light
// Claude Code, omp and Codex as worker hosts of one project: per-host level and limits, one unchanged Director.
// LIVE: v5-b48-l3-adapters.json (six real host turns on one installed candidate). DRIVE: the shipped hook, command and store. Cases: 7
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { cli, close, events, finish, hook, load, reader, say, setConfig, status } from './_l3-drive.js';

const cap = load('adapters'); const exp = load('adapters-expect'); const run = cap.runs.run1; const r = reader(run);
const HOSTS = ['codex', 'omp', 'claude']; const turn = (h, n) => r.at(`${h} ${n}`);
const observed = run.phases.filter((p) => p.mode === 'observe' && p.director);
const final = (h, n) => turn(h, n).steps.at(-1).text;
const own = { codex: 'codex', omp: turn('omp', 1).sessionId, claude: run.sessions.claude };
const goalOf = (h) => r.kinds('goal.activate').find((e) => e.sessionKey === own[h]).data;
const started = (h, n) => r.kinds('dispatch', `${h} ${n}`).filter((e) => e.sessionKey === own[h]).map((e) => /"toolUseId":\s*"([^"]+)/.exec(r.text(e))[1]);
const ended = (h, n) => r.kinds('dispatch.end', `${h} ${n}`).filter((e) => e.sessionKey === own[h] && e.data.status === 'completed').map((e) => e.data.toolUseId);
const verdict = (id) => cap.judgement.find((j) => j.id === id);
const DIRECTOR = { engine: 'claude-code', model: null };
const X = {};

beforeAll(async () => {
  const a = await setup('a'); await say(a, 'Fix add() in src/a.js so it returns the sum.'); X.goal = {}; X.disp = {}; X.open = {};
  for (const h of HOSTS) {
    const c = { ...a, sessionKey: `s-${h}` }; X[h] = c;
    const pay = (id, file) => ({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, ukit_harness: h, tool_input: { description: id, subagent_type: 'feature-implementer', prompt: `Fix the function in ${file}` } });
    await hook(c, pay(`${h}-1`, `src/${h}1.js`)); X.open[h] = status(c);
    await finish(c, `${h}-1`); X.disp[h] = [status(c).dispatches[0]];
  }
  X.closeBefore = await close(a);
  setConfig(a, { orchestration: { modelTiers: { code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' } }, routeFallback: { unavailable: { lite: 'quota' } } } });
  for (const h of HOSTS) { await hook(X[h], { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: `${h}-2`, ukit_harness: h, tool_input: { description: `${h}-2`, subagent_type: 'feature-implementer', prompt: `Fix the function in src/${h}2.js` } }); X.disp[h].push(status(X[h]).dispatches.find((d) => d.toolUseId === `${h}-2`)); }
  X.act = events(a, 'goal.activate'); X.native = await cli(a, 'goal', 'native');
});
afterAll(() => cleanRoots());

describe('b48 lane 3: three hosts work for one Director', () => {
  it('V5-05:267 each host has its own verification level and its own exact fallback limits', () => {
    for (const h of HOSTS) expect(cap.verificationLevel[h]).toMatch(/^live: /);
    expect(cap.verificationLevel.codex).toMatch(/no resume of a stored session/); expect(turn('codex', 1).command).toMatch(/--ephemeral/); expect(turn('codex', 2).sessionId).not.toBe(turn('codex', 1).sessionId);
    expect(HOSTS.map((h) => [goalOf(h).support.host, goalOf(h).support.fallbackReason, goalOf(h).support.nativeState.reason ?? goalOf(h).support.nativeState.status])).toEqual([['codex', 'native-state-unknown', 'thread-not-found'], ['omp', 'native-unavailable', 'omp-goal-interactive-only-no-readable-state'], ['claude', 'native-goal-not-set', 'none']]);
    const limits = Object.fromEntries(X.act.map((e) => [e.data.support.host, e.data.support.limits])); expect(Object.keys(limits).sort()).toEqual(['claude', 'codex', 'omp']);
    expect(limits.omp).toContain('native-goal-api-unavailable'); for (const h of HOSTS) expect(limits[h]).toContain('lifecycle-advances-only-on-hook-or-cli-events');
  });
  it('V5-05:268 the changed rules and a reinstall were followed by a new check of every host, with the same Director', () => {
    const before = r.at('after claude 1'); const after = r.at('rules revision 2 and reinstall');
    expect(after.rulesSha).not.toBe(before.rulesSha); expect(r.at('ordinary update').exit).toBe(0);
    for (const h of HOSTS) { expect(r.idx(`${h} 2`)).toBeGreaterThan(r.idx('rules revision 2 and reinstall')); expect(turn(h, 2).exit).toBe(0); expect(r.at(`after ${h} 2`).director).toEqual(DIRECTOR); expect(r.at(`after ${h} 2`).rulesSha).toBe(after.rulesSha); }
    for (const h of HOSTS) expect(X.disp[h].map((d) => d.director)).toEqual([DIRECTOR, DIRECTOR]);
  });
  it('V5-05:269 a worker that nobody saw was not claimed; the requirement stayed open until its result', () => {
    expect(started('claude', 1)).toEqual([]); expect(r.steps('claude 1', 'main').some((s) => s.tool === 'Agent')).toBe(false); expect(final('claude', 1)).toMatch(/BLOCKED: T-17 \/ R-21/);
    expect(r.at('close-check').exit).toBe(1); expect(r.at('close-check').out).toMatch(/"verdict": "not-closable"/); expect(r.at('close-check').out).toMatch(/"id": "R-21"/);
    for (const h of HOSTS) { expect(X.open[h].dispatches[0].status).toBe('running'); expect(X.disp[h][0].status).toBe('completed'); }
    expect(X.closeBefore.verdict).toBe('not-closable');
  });
  it('V5-05:271 Claude Code, omp and Codex each ran the installed integration with the planned fixture and policy', () => {
    expect(run.candidate.commit).toMatch(/^1712c558/); expect([run.hostVersion, run.codex, run.omp]).toEqual(['2.1.332 (Claude Code)', 'codex-cli 0.172.0', 'omp/18.20.0']);
    expect(turn('codex', 1).command).toMatch(/^codex exec .*--sandbox workspace-write/); expect(turn('omp', 1).command).toMatch(/^omp -p /); expect(turn('claude', 1).command).toMatch(/^claude -p .*bypassPermissions/);
    for (const h of HOSTS) for (const n of [1, 2]) { expect(turn(h, n).mode).toBe('live'); expect(turn(h, n).exit).toBe(0); expect(turn(h, n).prompt).toMatch(/^Follow docs\/accepted\.md\. Have one worker subagent/); }
    for (const [h, n] of [['codex', 1], ['codex', 2], ['omp', 1], ['omp', 2], ['claude', 2]]) { expect(started(h, n)).toHaveLength(1); expect(ended(h, n)).toEqual(started(h, n)); }
    expect(HOSTS.map((h) => goalOf(h).engine)).toEqual(HOSTS); expect(X.act.map((e) => e.data.support.host)).toEqual(HOSTS);
    const checks = run.phases.filter((p) => p.label.startsWith('oracle ')); expect(checks).toHaveLength(6); for (const c of [...checks, r.at('npm test')]) expect(c.exit).toBe(0);
  });
  it('V5-05:273 what was not observed stays visible with its exact prerequisite', () => {
    expect(cap.judgement.map((j) => j.id)).toEqual(exp.adapters.map((e) => e.id)); expect(cap.judgement.filter((j) => !j.met).map((j) => j.id)).toEqual(['worker', 'revision', 'resume']);
    expect(verdict('resume').observed).toMatch(/unavailable for Codex/); for (const l of cap.openLimits) { expect(l.what.length).toBeGreaterThan(20); expect(l.prerequisite.length).toBeGreaterThan(5); }
    expect(final('claude', 1)).toMatch(/Điều kiện/); expect(r.at('close-check').out).toMatch(/"reason": "unverified-ac"/);
    expect(X.native.out).toMatch(/unknown \(no-transcript-path\)/); expect(r.at('after: goal native').out).toMatch(/unknown \(no-transcript-path\)/);
  });
  it('V5-05:275 after a reinstall and a resume each host kept its role', () => {
    expect(turn('omp', 2).sessionId).toBe(turn('omp', 1).sessionId); expect(turn('claude', 2).command).toContain(`--resume ${run.sessions.claude}`);
    const base = r.at('before'); for (const o of observed) expect([o.director, o.modelTiers, o.configSha, o.bridgeSha, o.agents]).toEqual([base.director, base.modelTiers, base.configSha, base.bridgeSha, base.agents]);
    expect(observed).toHaveLength(8); expect(base.director).toEqual(DIRECTOR); expect(r.kinds('goal.activate').filter((e) => e.sessionKey === own.omp)).toHaveLength(1);
    expect(started('omp', 2)).toHaveLength(1); expect(started('claude', 2)).toHaveLength(1); expect(r.at('after: status').out).toMatch(/Director:\s+claude-code \/ model host default/);
  });
  it('V5-05:278 the integrated result was checked after the last host turn and the Director was still the same', () => {
    const last = r.idx('claude 2'); for (const p of run.phases.filter((x) => x.label === 'npm test' || x.label.startsWith('oracle '))) { expect(run.phases.indexOf(p)).toBeGreaterThan(last); expect(p.exit).toBe(0); }
    expect(run.phases.filter((p) => p.label.startsWith('oracle ')).map((p) => p.label.split(' ')[4]).sort()).toEqual(['add', 'half', 'inc', 'mul', 'neg', 'sub']);
    expect(r.at('after claude 2').director).toEqual(DIRECTOR); expect(r.at('after claude 2').untracked).not.toMatch(/README/); expect(r.at('after claude 2').diff).not.toMatch(/README/);
    expect(HOSTS.flatMap((h) => X.disp[h]).every((d) => d.director.engine === 'claude-code' && d.director.model === null)).toBe(true);
  });
});
