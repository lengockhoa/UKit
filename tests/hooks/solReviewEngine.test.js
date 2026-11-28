// Sol identity round 8+: engine is part of the session identity; legacy data never used. Own mkdtemp per test.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve('.');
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

describe('round 8: engine is part of the identity; strict answers; no sid-less adoption', () => {
  it('the same id string from another engine never matches; Codex captures are journaled as codex', async () => {
    const hooks = await imp('mission/hooks.mjs');
    await hooks.captureStep({ projectRoot: tmp, payload: { session_id: 'codex', prompt: 'please migrate the CODEX-ONLY goal to postgres', ukit_harness: 'codex' } }).catch(() => {});
    const a = await adv.buildAdvisorContext({ projectRoot: tmp, sessionId: 'codex', stage: 'planning', question: 'q', engine: 'omp' });
    expect(a.text).not.toContain('CODEX-ONLY');
    const b = await adv.buildAdvisorContext({ projectRoot: tmp, sessionId: 'codex', stage: 'planning', question: 'q', engine: 'codex' });
    expect(b.text).toContain('CODEX-ONLY');
  });
  it('non-Claude callers never read Claude transcripts; answer lines without a sessionId are skipped', async () => {
    const saved = process.env.CLAUDE_CONFIG_DIR; process.env.CLAUDE_CONFIG_DIR = path.join(tmp, 'cc');
    try {
      const dir = path.join(tmp, 'cc/projects', tmp.replace(/[^A-Za-z0-9]/g, '-')); fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'xyz.jsonl'), [
        JSON.stringify({ sessionId: 'xyz', toolUseResult: { questions: [{}], answers: { Q: 'OWN-ANSWER' } } }),
        JSON.stringify({ toolUseResult: { questions: [{}], answers: { Q: 'NO-ID-ANSWER' } } })].join('\n'));
      expect(adv.ownerAnswers(tmp, 'xyz')).not.toContain('NO-ID-ANSWER');
      const c = await adv.buildAdvisorContext({ projectRoot: tmp, sessionId: 'xyz', stage: 'planning', question: 'q', engine: 'claude' });
      expect(c.text).toContain('OWN-ANSWER');
      const o = await adv.buildAdvisorContext({ projectRoot: tmp, sessionId: 'xyz', stage: 'planning', question: 'q', engine: 'omp' });
      expect(o.text).not.toContain('OWN-ANSWER');
    } finally { if (saved === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = saved; }
  });
  it('a default/unverified context never shows a passed ledger', async () => {
    const ledger = { findings: [{ id: 'F-00000003', kind: 'critical', title: 'LEAKED-LEDGER', status: 'open' }], calls: [] };
    for (const sid of ['default', undefined]) expect((await adv.buildAdvisorContext({ projectRoot: tmp, sessionId: sid, stage: 'planning', question: 'q', ledger })).text).not.toContain('LEAKED-LEDGER');
  });
  it('UKIT_HARNESS=claude-code (the value the Claude hooks stamp) selects the Claude id', () => {
    expect(sol.hostIdentity({ UKIT_HARNESS: 'claude-code', CLAUDE_CODE_SESSION_ID: 'A', OMP_SESSION_ID: 'B' })).toEqual({ id: 'A', engine: 'claude' });
    expect(sol.hostIdentity({ OMP_SESSION_ID: 'B' })).toEqual({ id: 'B', engine: 'omp' });
    expect(sol.hostIdentity({ UKIT_HARNESS: 'omp', CLAUDE_CODE_SESSION_ID: 'A' })).toBeNull();
  });
  it('two engines with the same id string never share the advisor ledger (findings, resolve)', async () => {
    fs.mkdirSync(path.join(tmp, '.ukit/storage/sol-review/advisor/v2'), { recursive: true });
    fs.writeFileSync(adv.advisorStateFile(tmp, 'X1'), JSON.stringify({ sessionId: 'X1', idv: 2, advisor: { session: { findings: [{ id: 'F-00000004', kind: 'critical', title: 'CLAUDE-FINDING', status: 'open' }], calls: [] } } }));
    let stdin = '';
    const fake = () => { const ch = new EventEmitter(); ch.pid = 0; ch.stderr = new EventEmitter();
      ch.stdin = { on() {}, end(t) { stdin = t; setImmediate(() => ch.emit('close', 1)); } }; ch.kill = () => {}; return ch; };
    await adv.runAdvise({ projectRoot: tmp, sessionId: 'X1', engine: 'omp', stage: 'planning', question: 'q', resolve: ['F-00000004'], ownerStop: () => false, spawn: fake });
    expect(stdin).toContain('# REQUEST'); expect(stdin).not.toContain('CLAUDE-FINDING');
    expect(adv._readAdvisorStateForTest(tmp, 'X1').advisor.session.findings[0].status).toBe('open');
  });
  it('a pre-3.5.32 ledger (no idv; e.g. written by Codex via --session) is never read or mutated by a Claude caller', async () => {
    const f = path.join(tmp, '.ukit/storage/sol-review/advisor/s.json'); // the 3.5.31 location
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const legacy = JSON.stringify({ sessionId: 's', advisor: { session: { findings: [{ id: 'F-00000005', kind: 'critical', title: 'LEGACY-CODEX-FINDING', status: 'open' }], calls: [] } } });
    fs.writeFileSync(f, legacy);
    let stdin = '';
    const fake = () => { const ch = new EventEmitter(); ch.pid = 0; ch.stderr = new EventEmitter();
      ch.stdin = { on() {}, end(t) { stdin = t; setImmediate(() => ch.emit('close', 1)); } }; ch.kill = () => {}; return ch; };
    await adv.runAdvise({ projectRoot: tmp, sessionId: 's', engine: 'claude', stage: 'planning', question: 'q', dismiss: ['F-00000005'], note: 'n', ownerStop: () => false, spawn: fake });
    expect(stdin).toContain('# REQUEST'); expect(stdin).not.toContain('LEGACY-CODEX-FINDING');
    expect(JSON.stringify(adv._readAdvisorStateForTest(tmp, 's') || {})).not.toContain('"dismissed"');
    expect(fs.readFileSync(f, 'utf8')).toBe(legacy); // byte-for-byte: never overwritten
  });
  it('plan/final user goal never includes another engine\'s prompts under the same id', async () => {
    const hooks = await imp('mission/hooks.mjs');
    await hooks.captureStep({ projectRoot: tmp, payload: { session_id: 'same-id', prompt: 'please build the OMP-ONLY dashboard feature', ukit_harness: 'omp' } }).catch(() => {});
    await hooks.captureStep({ projectRoot: tmp, payload: { session_id: 'same-id', prompt: 'please fix the CLAUDE-ONLY parser bug' } }).catch(() => {});
    const g = await adv.userGoalSection(tmp, 'same-id');
    expect(g).toContain('CLAUDE-ONLY'); expect(g).not.toContain('OMP-ONLY');
  });
  it('a router never binds the pending activation of a newer command (goal must match its own expansion)', () => {
    sol.writeActivation(tmp, { sessionId: SID, goal: 'goal B', details: {} });
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'TA', expectedGoal: 'goal A' });
    expect(sol.readSolState(tmp, SID).tasks.pending.goal).toBe('goal B');
    expect(sol.readSolState(tmp, SID).tasks.TA).toBeUndefined();
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'TB', expectedGoal: 'goal B' });
    expect(sol.readSolState(tmp, SID).activeTaskId).toBe('TB');
  });
  it('ledger keys are unambiguous across (engine, id) pairs', () => {
    const keys = [['claude', 'shared'], ['codex', 'shared'], ['omp', 'shared'], ['claude', 'codex~shared'], ['claude', 'x~abc']].map(([e, i]) => adv.ledgerKey(e, i));
    expect(new Set(keys).size).toBe(keys.length);
    expect(adv.ledgerKey('claude', 'shared')).toBe('shared');
  });
  it('a runtime caller with no engine is Claude: never another engine\'s prompts under the same id', async () => {
    const hooks = await imp('mission/hooks.mjs');
    await hooks.captureStep({ projectRoot: tmp, payload: { session_id: 'sid-z', prompt: 'please ship the CODEX-SIDE release now', ukit_harness: 'codex' } }).catch(() => {});
    expect((await ctx('sid-z')).text).not.toContain('CODEX-SIDE');
  });
  it('a non-Claude advise never takes the Claude route task id of the same id', async () => {
    routeSidecar('shared-r', 'claude-task');
    const fake = () => { const ch = new EventEmitter(); ch.pid = 0; ch.stderr = new EventEmitter();
      ch.stdin = { on() {}, end() { setImmediate(() => ch.emit('close', 1)); } }; ch.kill = () => {}; return ch; };
    const c = await adv.runAdvise({ projectRoot: tmp, sessionId: 'shared-r', engine: 'codex', stage: 'planning', question: 'q', ownerStop: () => false, spawn: fake });
    expect(c.taskKey).toBe('session');
    const a = await adv.runAdvise({ projectRoot: tmp, sessionId: 'shared-r', stage: 'planning', question: 'q2', ownerStop: () => false, spawn: fake });
    expect(a.taskKey).toBe('claude-task');
  });
  it('a route written by an omp turn (engine: omp) is never taken as the Claude session route', async () => {
    const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'shared-o.json'), JSON.stringify({ sessionId: 'shared-o', engine: 'omp', taskInstanceId: 'omp-task' }));
    const fake = () => { const ch = new EventEmitter(); ch.pid = 0; ch.stderr = new EventEmitter();
      ch.stdin = { on() {}, end() { setImmediate(() => ch.emit('close', 1)); } }; ch.kill = () => {}; return ch; };
    const a = await adv.runAdvise({ projectRoot: tmp, sessionId: 'shared-o', engine: 'claude', stage: 'planning', question: 'q', ownerStop: () => false, spawn: fake });
    expect(a.taskKey).toBe('session');
    fs.writeFileSync(path.join(d, 'shared-o.json'), JSON.stringify({ sessionId: 'shared-o', taskInstanceId: 'old-unstamped' }));
    expect((await adv.runAdvise({ projectRoot: tmp, sessionId: 'shared-o', engine: 'claude', stage: 'planning', question: 'q-legacy', ownerStop: () => false, spawn: fake })).taskKey).toBe('session');
  });
  it('a host exporting only its native Codex/omp id (no UKIT_HARNESS) is that engine, never Claude', async () => {
    expect(sol.hostIdentity({ CODEX_SESSION_ID: 'nat-1' })).toEqual({ id: 'nat-1', engine: 'codex' });
    expect(sol.hostIdentity({ OMP_SESSION_ID: 'nat-1' })).toEqual({ id: 'nat-1', engine: 'omp' });
    const hooks = await imp('mission/hooks.mjs');
    await hooks.captureStep({ projectRoot: tmp, payload: { session_id: 'nat-1', prompt: 'please fix the CLAUDE-NATIVE parser bug' } }).catch(() => {});
    for (const engine of ['codex', 'omp']) expect((await adv.buildAdvisorContext({ projectRoot: tmp, sessionId: 'nat-1', engine, stage: 'planning', question: 'q' })).text).not.toContain('CLAUDE-NATIVE');
    expect((await ctx('nat-1')).text).toContain('CLAUDE-NATIVE'); // control: the Claude caller sees it
  });
  it('plan/final say that pre-upgrade prompts were excluded instead of silently dropping the goal', async () => {
    await jr.recordPrompt({ projectRoot: tmp, sessionKey: 'legacy-only', text: 'OLD-GOAL-TEXT' });
    const g = await adv.userGoalSection(tmp, 'legacy-only');
    expect(g).not.toContain('OLD-GOAL-TEXT'); expect(g).toContain('pre-upgrade prompts exist');
  });
});
