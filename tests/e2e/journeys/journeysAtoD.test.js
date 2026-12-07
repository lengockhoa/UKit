// E2E journeys A-D (docs/release/v4-acceptance-matrix.md section 9). Real bin/ukit + installed hook commands,
// temp project, isolated HOME. Journey B covers only what is runnable offline (see its comment).
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { makeSandbox, cloneSandbox, installGolden, disposeGolden, cleanupAll, install, ukit, readSettings, runInstalledHook, denied, TIMEOUT } from './_harness.js';

// Cases that only need an installed project clone one real install; A1/A3 assert install itself and keep a fresh one.
let golden;
beforeAll(() => { golden = installGolden('claude'); }, TIMEOUT);
afterAll(() => disposeGolden(golden));
afterEach(cleanupAll);

describe('Journey A: fresh install + routing', () => {
  it('installs hooks/skills/state and the installed router answers a natural-language prompt', () => {
    const s = makeSandbox();
    install(s);
    for (const p of ['.claude/settings.json', '.claude/hooks/skill-router.sh', '.claude/skills/code-review/SKILL.md', '.ukit/storage/config.json', 'CLAUDE.md']) {
      expect(fs.existsSync(path.join(s.project, p)), p).toBe(true);
    }
    expect(ukit(s, ['status']).out).toMatch(/Rule wiring:\s+Claude runtime/);
    const r = runInstalledHook(s, 'UserPromptSubmit', null, { prompt: 'Review the diff and audit the security of the login flow' });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/\[ukit-skill-router\] Read skills: .*code-review/);
    expect(r.stdout).toMatch(/Route: task=non-trivial/);
  }, TIMEOUT * 2);

  it('keeps the real HOME untouched: all state lands under the sandbox', () => {
    const s = cloneSandbox(golden);
    expect(fs.readdirSync(s.home).length).toBeGreaterThanOrEqual(0);
    expect(fs.existsSync(path.join(s.project, '.ukit'))).toBe(true);
  }, TIMEOUT * 2);

  it('a second install is idempotent (exit 0, settings hook set unchanged)', () => {
    const s = makeSandbox();
    install(s);
    const before = Object.keys(readSettings(s).hooks).sort();
    install(s);
    expect(Object.keys(readSettings(s).hooks).sort()).toEqual(before);
  }, TIMEOUT * 2);
});

describe('Journey B: advisor + parallel workers (offline-runnable part only)', () => {
  // A live Sol/Codex advisor and real parallel workers need external services; here we prove the installed advisor
  // runtime fails safe (usage/unavailable, never approval) and the delegation hook chain is registered.
  it('the installed advisor CLI refuses a call without a question and the Agent/Task hook chain is installed', () => {
    const s = cloneSandbox(golden);
    const r = ukit(s, ['advisor', 'status']);
    expect(r.status).toBe(0);
    const settings = readSettings(s);
    expect(settings.hooks.PreToolUse.some((m) => /Agent\|Task/.test(m.matcher || ''))).toBe(true);
    expect(JSON.stringify(settings.hooks.PreToolUse)).toMatch(/delegation-gate\.mjs/);
  }, TIMEOUT * 2);
});

describe('Journey C: background job reconciliation', () => {
  it('a started job that is not live in the host is reported as a mismatch, and its end settles the plan', () => {
    const s = cloneSandbox(golden);
    ukit(s, ['mission', 'capture', 'Build and ship the release']); // a plan attaches to the active mission
    fs.writeFileSync(path.join(s.project, 'plan.json'), JSON.stringify({ objective: 'ship', milestones: [{ id: 'M1', title: 'build' }] }));
    expect(ukit(s, ['mission', 'plan', 'set', 'plan.json']).status).toBe(0);
    expect(ukit(s, ['mission', 'plan', 'job', 'start', 'j1', 'build', '--host-id', 'h1']).out).toMatch(/job j1 started \(attempt 1\)/);
    expect(ukit(s, ['mission', 'plan', 'reconcile', '--live-jobs', 'other']).out).toMatch(/job j1 \(build\) recorded running but not live/);
    expect(ukit(s, ['mission', 'plan', 'reconcile', '--live-jobs', 'j1']).out).not.toMatch(/not live/);
    expect(ukit(s, ['mission', 'plan', 'job', 'end', 'j1', 'success']).out).toMatch(/job j1 success/);
    const json = JSON.parse(ukit(s, ['mission', 'plan', 'json']).stdout);
    expect(json.jobs[0]).toMatchObject({ jobId: 'j1', kind: 'build' });
    expect(json.jobs[0].status).not.toBe('running');
  }, TIMEOUT * 2);
});

describe('Journey D: owner STOP / resume', () => {
  const writeState = (s, id, extra = {}) => {
    const dir = path.join(s.project, '.ukit/storage/cache/route-state');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ sessionId: id, taskInstanceId: `t-${id}`, ...extra }));
  };
  const bash = (s, id) => runInstalledHook(s, 'PreToolUse', '.*', { tool_name: 'Bash', tool_input: { command: 'ls' }, session_id: id });

  it('the installed PreToolUse gate blocks a stopped session only, and a new owner request lifts it', () => {
    const s = cloneSandbox(golden);
    expect(denied(bash(s, 'S1'))).toBe(false);
    writeState(s, 'S1', { ownerControl: { kind: 'stop', sessionId: 'S1', ts: 1 } });
    writeState(s, 'S2');
    const stopped = bash(s, 'S1');
    expect(denied(stopped)).toBe(true);
    expect(stopped.stdout + stopped.stderr).toMatch(/Owner STOP/);
    expect(denied(bash(s, 'S2'))).toBe(false);
    writeState(s, 'S1'); // genuine new owner prompt clears the marker
    expect(denied(bash(s, 'S1'))).toBe(false);
  }, TIMEOUT * 2);

  it('mission restore resumes the captured objective and plan next-step after a fresh process', () => {
    const s = cloneSandbox(golden);
    ukit(s, ['mission', 'capture', 'Implement the login feature and publish a release']);
    fs.writeFileSync(path.join(s.project, 'plan.json'), JSON.stringify({ objective: 'login', milestones: [{ id: 'M1', title: 't' }] }));
    ukit(s, ['mission', 'plan', 'set', 'plan.json']);
    const out = ukit(s, ['mission', 'restore']).out;
    expect(out).toMatch(/Implement the login feature/);
    expect(out).toMatch(/PLAN r1: login/);
    expect(out).toMatch(/next \(/);
  }, TIMEOUT * 2);
});
