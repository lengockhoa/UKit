// Sol session/task identity hardening (fixes 1-6). Integration, own mkdtemp + session per test.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime');
const imp = (p) => import(pathToFileURL(path.join(RT, p)).href);
const sol = await imp('sol-review.mjs');
const adv = await imp('sol-advisor.mjs');
const jr = await imp('mission/journal.mjs');
const gate = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs')).href);

let tmp; let n = 0; let SID;
const NOHOST = { CLAUDE_CODE_SESSION_ID: '', CLAUDE_SESSION_ID: '', OMP_SESSION_ID: '', CODEX_SESSION_ID: '' };
const noSpawn = () => { throw new Error('must not spawn'); };

beforeEach(() => {
  SID = `sess-iso-${process.pid}-${++n}`;
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solsess-')));
  execFileSync('git', ['init', '-q'], { cwd: tmp });
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const ctx = async (sid) => (await adv.buildAdvisorContext({ projectRoot: tmp, sessionId: sid, stage: 'planning', question: 'q' }));
const routeSidecar = (sid, task) => {
  const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${sid}.json`), JSON.stringify({ sessionId: sid, engine: 'claude', taskInstanceId: task }));
};
const cli = (args, env) => spawnSync(process.execPath, [path.join(RT, 'sol-review.mjs'), ...args, '--root', tmp], { cwd: tmp, encoding: 'utf8', env: { ...process.env, ...env } });

describe('fix 1: advisor prompts are session-scoped', () => {
  it('another session never sees or obeys this session prompts / STOP', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'SESS-A', text: 'A: refactor billing' });
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'SESS-B', text: 'B: secret goal', ownerStop: true });
    const z = await ctx('SESS-Z');
    expect(z.text).not.toContain('secret goal'); expect(z.text).not.toContain('refactor billing');
    expect(z.text).toContain('withheld'); expect(z.ownerStop).toBe(false);
    const dflt = await ctx(undefined);
    expect(dflt.text).not.toContain('secret goal'); expect(dflt.ownerStop).toBe(false);
  });
  it('negative control: own session still sees its prompts; a sid-less call never adopts the lone session', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'SESS-A', sessionId: 'SESS-A', text: 'A: refactor billing' });
    expect((await ctx('SESS-A')).text).toContain('refactor billing');
    const d = await ctx(undefined);
    expect(d.text).not.toContain('refactor billing'); expect(d.ownerStop).toBe(false);
  });
  it('a sid-less call never treats the shared default bucket as its own session', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'default', text: 'D: drop prod db', ownerStop: true });
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'SESS-A', text: 'A: refactor billing' });
    for (const sid of [undefined, 'default']) {
      const c = await ctx(sid);
      expect(c.text).not.toContain('drop prod db'); expect(c.text).not.toContain('refactor billing'); expect(c.ownerStop).toBe(false);
    }
  });
  it('an id whose journal key is a sanitized form never adopts the colliding session (team/a vs team_a)', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'team_a', text: 'TA: ship it', ownerStop: true });
    const c = await ctx('team/a');
    expect(c.text).not.toContain('ship it'); expect(c.ownerStop).toBe(false);
    expect((await ctx('team_a')).text).not.toContain('ship it'); // legacy (hash-less) records are never used
  });
  it('sid-less adoption never obeys a STOP it cannot attribute to the caller', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'codex', sessionId: 'codex', text: 'STOP now', ownerStop: true });
    expect((await ctx(undefined)).ownerStop).toBe(false);
    expect((await ctx('codex')).ownerStop).toBe(true);
  });
  it('a raw id equal to another session sanitized key never adopts its prompts/STOP (writer team/a, reader team_a)', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'team_a', sessionId: 'team/a', text: 'TA: delete branch', ownerStop: true });
    const c = await ctx('team_a');
    expect(c.text).not.toContain('delete branch'); expect(c.ownerStop).toBe(false);
    const own = await ctx('team/a');
    expect(own.text).toContain('delete branch'); expect(own.ownerStop).toBe(true);
  });
  it('ids sharing their first 200+ chars stay distinct (full-id hash, no truncation)', async () => {
    const base = 'x'.repeat(220);
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'k', sessionId: base + 'A', text: 'LONG-A stop', ownerStop: true });
    const c = await ctx(base + 'B');
    expect(c.text).not.toContain('LONG-A'); expect(c.ownerStop).toBe(false);
    expect((await ctx(base + 'A')).ownerStop).toBe(true);
  });
  it('legacy records are never mixed with verified ones (no legacy prompt rides on a verified label)', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'team_a', text: 'LEGACY-from-team/a' });
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'team_a', sessionId: 'team_a', text: 'NEW-from-team_a' });
    const c = await ctx('team_a');
    expect(c.text).toContain('NEW-from-team_a'); expect(c.text).not.toContain('LEGACY-from-team/a');
    expect(await adv.userGoalSection(tmp, 'team_a')).not.toContain('LEGACY-from-team/a');
  });
  it('sid-less fallback never merges two ids that share one sanitized key', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'team_a', sessionId: 'team/a', text: 'FROM-SLASH' });
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'team_a', sessionId: 'team_a', text: 'FROM-UNDERSCORE' });
    const c = await ctx(undefined);
    expect(c.text).not.toContain('FROM-SLASH'); expect(c.text).not.toContain('FROM-UNDERSCORE');
  });
  it('a sid-less call never adopts a bucket of id-less (legacy) records', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'codex', text: 'LEGACY-X' });
    expect((await ctx(undefined)).text).not.toContain('LEGACY-X');
  });
  it('legacy records without a raw id are never sent to Sol (reported as excluded) and their STOP is not obeyed', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'team_a', text: 'old: stop', ownerStop: true });
    const c = await ctx('team_a');
    expect(c.text).not.toContain('old: stop'); expect(c.text).toContain('pre-upgrade prompts exist'); expect(c.ownerStop).toBe(false);
  });
  it('legacy Codex captures mislabelled claude (pre-3.5.32) never reach a Claude caller with the same id', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'codex', engine: 'claude', text: 'OLD-CODEX-PROMPT' });
    const c = await ctx('codex');
    expect(c.text).not.toContain('OLD-CODEX-PROMPT');
    expect(await adv.userGoalSection(tmp, 'codex')).not.toContain('OLD-CODEX-PROMPT');
  });
  it('the mission hook stores a hash of the full raw host id next to the sanitized key', async () => {
    const hooks = await imp('mission/hooks.mjs');
    await hooks.captureStep({ projectRoot: tmp, payload: { session_id: 'team/a', prompt: 'please refactor the billing module' }, engine: 'claude' }).catch(() => {});
    const mid = JSON.parse(fs.readFileSync(path.join(tmp, '.ukit/storage/mission/active.json'), 'utf8')).activeMissionId;
    const p = jr.listPrompts(tmp, mid, { origin: 'user' }).pop();
    expect(p.sessionKey).toBe('team_a'); expect(p.sessionId).toBeUndefined();
    expect(p.sessionIdHash).toBe(crypto.createHash('sha256').update('team/a').digest('hex'));
  });
});

describe('fix 2: reattachActivation keeps the approved plan', () => {
  it('reattaches a live bound task without wiping the plan; false when missing/cancelled', () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} }); sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    const f = path.join(tmp, '.ukit/storage/sol-review', `${SID}.json`);
    const st = JSON.parse(fs.readFileSync(f, 'utf8')); st.tasks.T1.plan = { verdict: 'ĐỒNG Ý', hash: 'h' }; fs.writeFileSync(f, JSON.stringify(st));
    expect(sol.reattachActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' })).toBe(true);
    expect(sol.planApprovedFor(tmp, SID, 'T1')).toBe(true);
    expect(sol.reattachActivation(tmp, { sessionId: SID, taskInstanceId: 'NOPE' })).toBe(false);
    sol.cancelSession(tmp, SID);
    expect(sol.reattachActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' })).toBe(false);
  });
});

describe('fix 3: runReview refuses unbound / mismatched tasks before spawning', () => {
  it('pending -> not-bound', async () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
    expect(await sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'p', spawn: noSpawn })).toEqual({ status: 'failed', reason: 'not-bound' });
  });
  it('route sidecar names another task -> re-attached automatically (no retype); half-written marker -> route-unverified', async () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} }); sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    routeSidecar(SID, 'T2');
    await sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'p', spawn: noSpawn }).catch(() => null);
    const st = sol.readSolState(tmp, SID);
    expect(st.activeTaskId).toBe('T2'); expect(st.tasks.T1.supersededBy).toBe('T2');
    // a half-written (deadline) marker is never proof of the live task: refused as unverified
    const d = path.join(tmp, '.ukit/storage/cache/route-state');
    fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T3', routePublicationIncomplete: true }));
    expect((await sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'p', spawn: noSpawn })).reason).toMatch(/^route-unverified/);
  });
  it('missing, corrupt or foreign route sidecar -> route-unverified, nothing spawned', async () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} }); sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    const run = () => sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'p', spawn: noSpawn });
    expect((await run()).reason).toMatch(/^route-unverified/);
    const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, `${SID}.json`), '{bad');
    expect((await run()).reason).toMatch(/^route-unverified/);
    fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: 'someone-else', taskInstanceId: 'T1' }));
    expect((await run()).reason).toMatch(/^route-unverified/);
  });
  it('negative control: matching sidecar passes both checks (reaches spawn)', async () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} }); sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    routeSidecar(SID, 'T1');
    let spawned = false;
    await sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'p', spawn: () => { spawned = true; throw new Error('stop'); } }).catch(() => {});
    expect(spawned).toBe(true);
  });
});

describe('fix 4: --session must match the host session id', () => {
  it('mismatch -> usage session-mismatch, exit 2 (status and advise)', () => {
    for (const args of [['status', '--session', 'other'], ['advise', '--session', 'other', '--question', 'q']]) {
      const r = cli(args, { ...NOHOST, CLAUDE_CODE_SESSION_ID: SID });
      expect(r.status).toBe(2);
      expect(JSON.parse(r.stdout.trim().split('\n').pop())).toMatchObject({ status: 'usage', reason: `session-mismatch: --session other is not this session (${SID})` });
    }
  });
  it('negative control: same id works; host id used when --session omitted; no session at all is usage', () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
    expect(cli(['status', '--session', SID], { ...NOHOST, CLAUDE_CODE_SESSION_ID: SID }).status).toBe(0);
    expect(JSON.parse(cli(['status'], { ...NOHOST, CLAUDE_CODE_SESSION_ID: SID }).stdout).active).toBe('pending');
    expect(cli(['status'], NOHOST).status).toBe(2);
  });
  it('no host id: plan/final/cancel refuse a caller-claimed --session (session-unverified), nothing spawned', () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} }); sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    fs.writeFileSync(path.join(tmp, 'p.md'), 'plan');
    for (const args of [['plan', '--session', SID, '--plan-file', path.join(tmp, 'p.md')], ['final', '--session', SID], ['cancel', '--session', SID]]) {
      const r = cli(args, NOHOST);
      expect(r.status).toBe(2); expect(r.stdout).toMatch(/session-unverified/);
    }
    expect(sol.readSolState(tmp, SID).tasks.T1.cancelled).toBe(false);
  });
});

describe('advise without a host session id', () => {
  it('a caller-typed --session is not verified: prompts labelled unverified, never another session’s, STOP not obeyed', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'sess-a', sessionId: 'sess-a', text: 'A: keep going' });
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'sess-b', sessionId: 'sess-b', text: 'B: STOP everything', ownerStop: true });
    const c = await adv.buildAdvisorContext({ projectRoot: tmp, sessionId: 'sess-b', stage: 'planning', question: 'q', verified: false });
    expect(c.ownerStop).toBe(false);
    expect(c.text).not.toContain('keep going'); expect(c.text).not.toContain('STOP everything');
    const v = await adv.buildAdvisorContext({ projectRoot: tmp, sessionId: 'sess-b', stage: 'planning', question: 'q' });
    expect(v.ownerStop).toBe(true); expect(v.text).toContain('STOP everything');
  });
  it('CLI advise with no host id and --session B never reads or writes B ledger', () => {
    const d = path.join(tmp, '.ukit/storage/sol-review/advisor/v2'); fs.mkdirSync(d, { recursive: true });
    const fB = adv.advisorStateFile(tmp, 'sess-b');
    fs.writeFileSync(fB, JSON.stringify({ schema: 'x', sessionId: 'sess-b', tasks: { session: { findings: [{ id: 'F-0000000b', status: 'open', title: 'B secret finding' }] } } }));
    const before = fs.readFileSync(fB, 'utf8');
    const r = cli(['advise', '--session', 'sess-b', '--dismiss', 'F-0000000b', '--note', 'x', '--json'], { ...NOHOST, PATH: path.dirname(process.execPath) });
    expect(r.stdout).not.toContain('B secret finding');
    expect(fs.readFileSync(fB, 'utf8')).toBe(before);
  });
  it('an advisor ledger stored for another id is never adopted (pre-3.5.32 a/b file read by a_b)', () => {
    const d = path.join(tmp, '.ukit/storage/sol-review/advisor/v2'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(adv.advisorStateFile(tmp, 'a_b'), JSON.stringify({ sessionId: 'a/b', tasks: { session: { findings: [{ id: 'F-000000ab', status: 'open' }] } } }));
    expect(adv._readAdvisorStateForTest(tmp, 'a_b')).toBeNull();
  });
});

describe('round 6: no cross-session task state, ledger, answers or labels', () => {
  const wk = () => imp('mission/working.mjs');
  const mid = () => JSON.parse(fs.readFileSync(path.join(tmp, '.ukit/storage/mission/active.json'), 'utf8')).activeMissionId;
  it('TASK STATE of the active mission is withheld from a session with no verified prompts', async () => {
    const pb = await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'sess-b', sessionId: 'sess-b', text: 'B goal' });
    await (await wk()).recordMemoryItem({ projectRoot: tmp, missionId: mid(), bucket: 'decision', text: 'B-ONLY-DECISION', promptId: pb.prompt.promptId });
    await (await wk()).recordMemoryItem({ projectRoot: tmp, missionId: mid(), bucket: 'decision', text: 'NO-SOURCE-DECISION' });
    expect((await ctx('sess-a')).text).not.toContain('B-ONLY-DECISION');
    const b = (await ctx('sess-b')).text;
    expect(b).toContain('B-ONLY-DECISION'); expect(b).not.toContain('NO-SOURCE-DECISION');
    // A with its own verified prompts in the same mission still never gets B's items (review bundle too)
    const pa = await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'sess-a', sessionId: 'sess-a', text: 'A goal' });
    await (await wk()).recordMemoryItem({ projectRoot: tmp, missionId: mid(), bucket: 'decision', text: 'A-ONLY-DECISION', promptId: pa.prompt.promptId });
    const at = (await ctx('sess-a')).text;
    expect(at).toContain('A-ONLY-DECISION'); expect(at).not.toContain('B-ONLY-DECISION');
    const goal = await adv.userGoalSection(tmp, 'sess-a');
    expect(goal).toContain('A-ONLY-DECISION'); expect(goal).not.toContain('B-ONLY-DECISION');
  });
  it('two sid-less calls never see each other’s findings or cached advice in the shared bucket', async () => {
    fs.mkdirSync(path.join(tmp, '.ukit/storage/sol-review/advisor/v2'), { recursive: true });
    fs.writeFileSync(adv.advisorStateFile(tmp, 'default'), JSON.stringify({ sessionId: 'default', advisor: { session: { findings: [{ id: 'F-00000001', kind: 'critical', title: 'OTHER-CALLER-FINDING', status: 'open' }],
      calls: [{ id: 'adv-1', status: 'done', requestHash: 'x', result: { summary: 'OTHER-CALLER-ADVICE' } }] } } }));
    let stdin = '';
    const fake = () => { const ch = new EventEmitter(); ch.pid = 0; ch.stderr = new EventEmitter();
      ch.stdin = { on() {}, end(t) { stdin = t; setImmediate(() => ch.emit('close', 1)); } }; ch.kill = () => {}; return ch; };
    const r = await adv.runAdvise({ projectRoot: tmp, sessionId: 'default', stage: 'planning', question: 'q', verified: false, ownerStop: () => false, spawn: fake });
    expect(r.cached).toBeUndefined();
    expect(stdin).toContain('# REQUEST'); expect(stdin).not.toContain('OTHER-CALLER');
    const d = await adv.runAdvise({ projectRoot: tmp, sessionId: 'default', stage: 'planning', question: '', dismiss: ['F-00000001'], verified: false, ownerStop: () => false, spawn: noSpawn });
    expect(d.reason).toMatch(/^session-unverified/);
  });
  it('owner answers: a transcript record naming another session is skipped; unverified callers get none', async () => {
    const saved = process.env.CLAUDE_CONFIG_DIR; process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'cc');
    try {
      const dir = path.join(tmp, 'cc/projects', tmp.replace(/[^A-Za-z0-9]/g, '-')); fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'abc.jsonl'), [
        JSON.stringify({ sessionId: 'abc', toolUseResult: { questions: [{}], answers: { Q: 'OWN-ANSWER' } } }),
        JSON.stringify({ sessionId: 'ABC', toolUseResult: { questions: [{}], answers: { Q: 'FOREIGN-ANSWER' } } })].join('\n'));
      const oa = adv.ownerAnswers(tmp, 'abc');
      expect(oa).toContain('OWN-ANSWER'); expect(oa).not.toContain('FOREIGN-ANSWER');
      const u = await adv.buildAdvisorContext({ projectRoot: tmp, sessionId: 'abc', stage: 'planning', question: 'q', verified: false });
      expect(u.text).not.toContain('OWN-ANSWER');
    } finally { if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved; }
  });
  it('after upgrade the first verified prompt is not labelled ORIGINAL when legacy history was excluded', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'sess-u', text: 'LEGACY GOAL' });
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'sess-u', sessionId: 'sess-u', text: 'follow-up' });
    const t = (await ctx('sess-u')).text;
    expect(t).toContain('EARLIEST-VERIFIED'); expect(t).not.toMatch(/ORIGINAL/); expect(t).not.toContain('LEGACY GOAL');
  });
});

describe('round 7: engine-aware host id; runtime entry without an id is unverified', () => {
  it('two engines in one env: the named harness wins; unnamed + conflicting ids trust none', () => {
    sol.writeActivation(tmp, { sessionId: 'B', goal: 'g', details: {} });
    const both = { ...NOHOST, CLAUDE_CODE_SESSION_ID: 'A', OMP_SESSION_ID: 'B' };
    expect(JSON.parse(cli(['status'], { ...both, UKIT_HARNESS: 'omp' }).stdout).active).toBe('pending');
    expect(cli(['status', '--session', 'A'], { ...both, UKIT_HARNESS: 'omp' }).stdout).toMatch(/session-mismatch/);
    const r = cli(['final'], { ...both, UKIT_HARNESS: '' });
    expect(r.status).toBe(2); expect(r.stdout).toMatch(/session-unverified|usage/);
  });
  it('runAdvise without a session id never reuses or persists shared findings/cache', async () => {
    fs.mkdirSync(path.join(tmp, '.ukit/storage/sol-review/advisor/v2'), { recursive: true });
    fs.writeFileSync(adv.advisorStateFile(tmp, 'default'), JSON.stringify({ sessionId: 'default', advisor: { session: { findings: [{ id: 'F-00000002', kind: 'critical', title: 'PREV-CALLER', status: 'open' }], calls: [] } } }));
    let stdin = '';
    const fake = () => { const ch = new EventEmitter(); ch.pid = 0; ch.stderr = new EventEmitter();
      ch.stdin = { on() {}, end(t) { stdin = t; setImmediate(() => ch.emit('close', 1)); } }; ch.kill = () => {}; return ch; };
    await adv.runAdvise({ projectRoot: tmp, sessionId: undefined, stage: 'planning', question: 'q', ownerStop: () => false, spawn: fake });
    expect(stdin).toContain('# REQUEST'); expect(stdin).not.toContain('PREV-CALLER');
    expect((await adv.runAdvise({ projectRoot: tmp, sessionId: undefined, stage: 'planning', question: '', resolve: ['F-00000002'], ownerStop: () => false, spawn: noSpawn })).reason).toMatch(/^session-unverified/);
  });
});

describe('fix 5: readSolState ignores a state stored for another session id', () => {
  it('a/b state is invisible to a_b; own id still reads', () => {
    sol.writeActivation(tmp, { sessionId: 'a/b', goal: 'g', details: {} });
    expect(sol.readSolState(tmp, 'a_b')).toBeNull();
    expect(sol.readSolState(tmp, 'a/b')?.activeTaskId).toBe('pending');
  });
  it('colliding ids a/b and a_b keep separate state files: neither write wipes the other', () => {
    sol.writeActivation(tmp, { sessionId: 'a/b', goal: 'gA', details: {} }); sol.bindActivation(tmp, { sessionId: 'a/b', taskInstanceId: 'TA' });
    sol.writeActivation(tmp, { sessionId: 'a_b', goal: 'gB', details: {} }); sol.bindActivation(tmp, { sessionId: 'a_b', taskInstanceId: 'TB' });
    expect(sol.readSolState(tmp, 'a/b').tasks.TA.goal).toBe('gA');
    expect(sol.readSolState(tmp, 'a_b').tasks.TB.goal).toBe('gB');
    expect(sol.readSolState(tmp, 'a/b').tasks.TB).toBeUndefined();
    // a raw id equal to another id's hashed file name still gets its own file
    const hashed = fs.readdirSync(path.join(tmp, '.ukit/storage/sol-review')).find((x) => x.startsWith('a_b~')).replace(/\.json$/, '');
    sol.writeActivation(tmp, { sessionId: hashed, goal: 'gH', details: {} });
    expect(sol.readSolState(tmp, 'a/b').tasks.TA.goal).toBe('gA');
    expect(sol.readSolState(tmp, hashed).tasks.pending.goal).toBe('gH');
  });
  it('ids differing only by case never share a state file (case-insensitive filesystems)', () => {
    sol.writeActivation(tmp, { sessionId: 'Sess-A', goal: 'upper', details: {} });
    sol.writeActivation(tmp, { sessionId: 'sess-a', goal: 'lower', details: {} });
    expect(sol.readSolState(tmp, 'Sess-A').tasks.pending.goal).toBe('upper');
    expect(sol.readSolState(tmp, 'sess-a').tasks.pending.goal).toBe('lower');
  });
  it('a second binder that saw the same pending never overwrites the bound task with nothing', () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    // simulate the stale pre-lock read of a concurrent binder: pending is already consumed inside the lock
    const f = path.join(tmp, '.ukit/storage/sol-review', `${SID}.json`);
    const st = JSON.parse(fs.readFileSync(f, 'utf8')); st.tasks.pending = undefined; fs.writeFileSync(f, JSON.stringify(st));
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T2' });
    const s = sol.readSolState(tmp, SID);
    expect(s.tasks.T1.goal).toBe('g'); expect(s.activeTaskId).toBe('T1'); expect('T2' in s.tasks).toBe(false);
  });
});

describe('fix 6: gate blocks sol-review expansion without a session id', () => {
  it('no sid -> block; message names the session', async () => {
    const payload = { hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: 'goal' };
    const r = await gate.runHook({ payload, env: { CLAUDE_PROJECT_DIR: tmp }, projectRoot: tmp });
    expect(r.code).toBe(2); expect(r.stderr).toContain('không xác định được session');
    expect(fs.existsSync(path.join(tmp, '.ukit/storage/sol-review/default.json'))).toBe(false);
  });
});

describe('reviewer status diagnostics (V5-07 226)', () => {
  const st = (t) => sol.reviewerStatus({ activeTaskId: 'T', tasks: { T: { jobs: [], review: {}, ...t } } });
  it('idle without an active task', () => expect(sol.reviewerStatus(null).state).toBe('idle'));
  it('running job', () => { const r = st({ jobs: [{ id: 'J1', phase: 'plan', status: 'running', startedAt: 'X' }] }); expect(r.state).toBe('running'); expect(r.nextAction).toMatch(/J1/); });
  it('unavailable reviewer', () => { const r = st({ jobs: [{ id: 'J1', phase: 'plan', status: 'failed' }], plan: { reviewerUnavailable: { reason: 'quota exceeded' } } }); expect(r.state).toBe('unavailable'); expect(r.nextAction).toMatch(/own verification/); });
  it('open findings', () => { const r = st({ review: { plan: { findings: [{ id: 'F-1', status: 'OPEN' }, { id: 'F-2', status: 'DISPUTED' }] } } }); expect(r.state).toBe('findings-open'); expect(r.nextAction).toMatch(/2 open findings \(F-1, F-2\)/); });
  it('done after final verdict', () => expect(st({ final: { verdict: 'ĐẠT' } }).state).toBe('done'));
  it('status CLI prints reviewer', () => { routeSidecar(SID, 'pending'); const o = JSON.parse(cli(['status', '--session', SID], NOHOST).stdout); expect(o.reviewer.state).toBe('idle'); });
});
