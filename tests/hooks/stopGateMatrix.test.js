// @test-size small
// Restored v3.9 Stop completion gate through the REAL hook scripts (skill-router.sh -> completion-gate.sh).
import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { cloneTree } from '../helpers/fastFixture.js';

let golden;
const roots = [];
beforeAll(() => {
  golden = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stopmatrix-golden-'));
  fs.cpSync(path.resolve('template_project/.claude'), path.join(golden, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(golden, 'package.json'), JSON.stringify({ name: 'fixture-only', version: '1.0.0' }));
  execFileSync('git', ['init', '-q'], { cwd: golden });
});
afterAll(() => fs.rmSync(golden, { recursive: true, force: true }));
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

const fresh = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stopmatrix-'));
  roots.push(root);
  cloneTree(golden, root);
  return root;
};
const hook = (root, name, payload) => spawnSync('bash', [path.join(root, '.claude/hooks', name)], {
  cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(payload), encoding: 'utf8', timeout: 60000,
});
const route = (root, prompt, sid = 'S') => hook(root, 'skill-router.sh', { prompt, session_id: sid });
const stop = (root, extra = {}, sid = 'S') => {
  const r = hook(root, 'completion-gate.sh', { session_id: sid, hook_event_name: 'Stop', stop_hook_active: false, ...extra });
  const out = (r.stdout || '').trim();
  return { status: r.status, out, json: out ? JSON.parse(out) : {} };
};
const IMPL = 'Fix the bug in src/a.js and add a regression test, then verify it.';

describe('Stop gate block matrix', () => {
  it('blocks an implement/fix route that has no mutation evidence', () => {
    const root = fresh();
    route(root, IMPL);
    const r = stop(root);
    expect(r.status).toBe(0);
    expect(r.json.decision).toBe('block');
    expect(r.json.reason).toMatch(/write-evidence|completion gate/i);
  });

  it('a second Stop at an unchanged state hands back once, then releases silently (no infinite loop)', () => {
    const root = fresh();
    route(root, IMPL);
    expect(stop(root).json.decision).toBe('block');
    const decisions = [];
    for (let i = 0; i < 8; i += 1) decisions.push(stop(root, { stop_hook_active: true }).json.decision || 'release');
    expect(decisions).toContain('release');
    expect(decisions.at(-1)).toBe('release');
  });
});

describe('Stop gate release matrix', () => {
  it('releases a read-only question', () => {
    const root = fresh();
    route(root, 'Giải thích giúp mình hàm parseArgs trong src/a.js hoạt động thế nào?');
    expect(stop(root).json.decision).not.toBe('block');
  });

  it('releases a read-only review/audit request', () => {
    const root = fresh();
    route(root, 'Review the diff in src/a.js and report findings only, do not change anything.');
    expect(stop(root).json.decision).not.toBe('block');
  });

  it('releases when there is no routed task at all', () => {
    expect(stop(fresh()).json.decision).not.toBe('block');
  });

  it('releases on an owner STOP even with an unmet implement route', () => {
    const root = fresh();
    route(root, IMPL);
    expect(stop(root).json.decision).toBe('block');
    const dir = path.join(root, '.ukit/storage/cache/route-state');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'S.json');
    const prior = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { sessionId: 'S' };
    fs.writeFileSync(file, JSON.stringify({ ...prior, ownerControl: { kind: 'stop', sessionId: 'S', ts: Date.now() } }));
    const stateFile = path.join(root, '.claude/ukit/skill-router-state.json');
    if (fs.existsSync(stateFile)) {
      const st = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      fs.writeFileSync(stateFile, JSON.stringify({ ...st, ownerControl: { kind: 'stop', sessionId: 'S', ts: Date.now() } }));
    }
    expect(stop(root).json.decision).not.toBe('block');
  });

  it('subagent stops are released by registration: only Stop is wired, SubagentStop/TaskCompleted/TeammateIdle are not (v3.9)', () => {
    const settings = JSON.parse(fs.readFileSync(path.resolve('template_project/.claude/settings.json'), 'utf8'));
    expect(Object.keys(settings.hooks).filter((e) => /^(Stop|SubagentStop|TaskCompleted|TeammateIdle)$/.test(e))).toEqual(['Stop']);
  });

  it('a corrupt stop payload crashes the gate boundedly: early runs fail closed, a later run releases within the crash cap', () => {
    const root = fresh();
    route(root, IMPL);
    // Bounded crash budget (MAX_GATE_CRASHES=3): early corrupt stops are blocked (fail-closed); the gate releases by the fourth at most.
    const gate = () => spawnSync('bash', [path.join(root, '.claude/hooks/completion-gate.sh')], {
      cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: '{not json', encoding: 'utf8', timeout: 60000,
    });
    const blocked = (r) => /"decision"\s*:\s*"block"/.test(r.stdout || '');
    const r1 = gate(); const r2 = gate(); const r3 = gate(); const r4 = gate();
    expect([r1, r2, r3, r4].map((r) => r.status)).toEqual([0, 0, 0, 0]);
    expect(blocked(r1)).toBe(true);
    expect(blocked(r2)).toBe(true);
    expect(blocked(r4)).toBe(false);
  });

  it('hand-back block: fires on an implementation turn, releases on question / explain / no-route turns', () => {
    const msg = { last_assistant_message: 'Bạn chạy `yarn build` là được.' };
    const q = fresh(); route(q, 'Lệnh nào để build project?');
    expect(stop(q, msg).json.decision).not.toBe('block');
    const e = fresh(); route(e, 'Giải thích hàm parseArgs trong src/cli.js làm gì');
    expect(stop(e, msg).json.decision).not.toBe('block');
    const n = fresh();
    expect(stop(n, { last_assistant_message: 'Bạn có thể chạy `yarn test`.' }).json.decision).not.toBe('block');
  });
});
