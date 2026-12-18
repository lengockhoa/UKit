// V5-02/V5-04: Codex has no hooks; dispatches are recovered from its session rollouts (fixtures only, temp CODEX_HOME).
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { parseRolloutText, reconcileCodex, listRollouts } from '../../template_project/.claude/ukit/runtime/mission/codex-rollout.mjs';
import { dispatchStart, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const FIX = fs.readFileSync(new URL('../fixtures/codex/rollout-spawn.jsonl', import.meta.url), 'utf8');
let home; let env;
beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-home-')); env = { CODEX_HOME: home, HOME: home }; });
afterEach(() => { cleanRoots(); fs.rmSync(home, { recursive: true, force: true }); });

const put = (day, name, cwd, text = FIX) => {
  const dir = path.join(home, 'sessions', '2026', '12', day);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), text.replaceAll('__CWD__', cwd));
};
const disp = (c) => goalStatus(c.projectRoot, c.missionId, 'codex')?.dispatches || [];

describe('parseRolloutText', () => {
  it('finds spawn calls, pairs explicit terminal outputs, skips unknown records', () => {
    const r = parseRolloutText(FIX.replaceAll('__CWD__', '/x'));
    expect(r.meta).toEqual({ id: 'sess-1', cwd: '/x' });
    expect(r.calls.map((c) => c.callId)).toEqual(['call_A', 'call_B']);
    expect(r.calls[0]).toMatchObject({ agent: 'worker', brief: 'Fix the parser', end: { status: 'completed' } });
    expect(r.calls[1].brief).toBe('Review the diff');
    expect(r.calls[1].end).toBeUndefined();
    expect(r.skipped).toBeGreaterThanOrEqual(4);
  });
  it('is tolerant of empty and garbage input', () => {
    expect(parseRolloutText('')).toMatchObject({ meta: null, calls: [] });
    expect(parseRolloutText(undefined).calls).toEqual([]);
    expect(parseRolloutText('[1]\n{"type":"response_item"}\n').calls).toEqual([]);
  });
});

describe('reconcileCodex', () => {
  it('records missing dispatch start/end once; a second run changes nothing', async () => {
    const c = await setup('codex');
    put('09', 'rollout-2026-12-09T10-00-00-a.jsonl', c.projectRoot);
    const r1 = await reconcileCodex({ projectRoot: c.projectRoot, env });
    expect(r1).toMatchObject({ ok: true, matched: 1, started: 2, ended: 1 });
    const d = disp(c);
    expect(d).toHaveLength(2);
    expect(d.find((x) => x.toolUseId === 'cx-call_A').status).not.toBe('running');
    expect(d.find((x) => x.toolUseId === 'cx-call_B').status).toBe('running');
    const r2 = await reconcileCodex({ projectRoot: c.projectRoot, env });
    expect(r2).toMatchObject({ started: 0, ended: 0 });
    expect(disp(c)).toHaveLength(2);
  });
  it('ignores rollouts of other projects', async () => {
    const c = await setup('codex');
    put('09', 'rollout-2026-12-09T10-00-00-a.jsonl', path.join(os.tmpdir(), 'some-other-project'));
    const r = await reconcileCodex({ projectRoot: c.projectRoot, env });
    expect(r).toMatchObject({ ok: true, files: 1, matched: 0, started: 0 });
    expect(disp(c)).toHaveLength(0);
  });
  it('honours --since', async () => {
    const c = await setup('codex');
    put('09', 'rollout-2026-12-09T10-00-00-a.jsonl', c.projectRoot);
    const r = await reconcileCodex({ projectRoot: c.projectRoot, env, since: '2026-12-09T10:00:03.500Z' });
    expect(r.started).toBe(0);
    const r2 = await reconcileCodex({ projectRoot: c.projectRoot, env, since: '2026-12-09T10:00:02.500Z' });
    expect(r2.started).toBe(1);
    expect((await reconcileCodex({ projectRoot: c.projectRoot, env, since: 'garbage' })).reason).toBe('bad-since');
  });
  it('does not override a dispatch the agent already recorded by hand', async () => {
    const c = await setup('codex');
    await dispatchStart({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'codex', engine: 'codex', toolUseId: 'cx-call_A', description: 'manual' });
    put('09', 'rollout-2026-12-09T10-00-00-a.jsonl', c.projectRoot);
    const r = await reconcileCodex({ projectRoot: c.projectRoot, env });
    expect(r.started).toBe(1);
    expect(disp(c).filter((x) => x.toolUseId === 'cx-call_A')).toHaveLength(1);
  });
  it('is bounded: newest N files only and oversize files skipped', async () => {
    const c = await setup('codex');
    put('01', 'rollout-2026-12-01T00-00-00-a.jsonl', c.projectRoot);
    put('09', 'rollout-2026-12-09T10-00-00-b.jsonl', c.projectRoot);
    expect(listRollouts(home, 1)).toHaveLength(1);
    expect(listRollouts(home, 1)[0]).toContain(`${path.sep}09${path.sep}`);
    const r = await reconcileCodex({ projectRoot: c.projectRoot, env, maxBytes: 10 });
    expect(r).toMatchObject({ oversize: 2, matched: 0 });
  });
  it('never throws on a missing CODEX_HOME', async () => {
    const c = await setup('codex');
    const r = await reconcileCodex({ projectRoot: c.projectRoot, env: { CODEX_HOME: path.join(home, 'nope') } });
    expect(r).toMatchObject({ ok: true, files: 0 });
  });
});

describe('ukit mission CLI', () => {
  it('reconcile-codex and restore both recover dispatches', async () => {
    const c = await setup('codex');
    put('09', 'rollout-2026-12-09T10-00-00-a.jsonl', c.projectRoot);
    const saved = { CODEX_HOME: process.env.CODEX_HOME, HOME: process.env.HOME };
    process.env.CODEX_HOME = home; process.env.HOME = home;
    try {
      const lines = [];
      await runMission({ projectRoot: c.projectRoot, argv: ['reconcile-codex'], log: (l) => lines.push(l) });
      expect(lines.join('\n')).toMatch(/recorded 2 new dispatch/);
      await runMission({ projectRoot: c.projectRoot, argv: ['restore'], log: () => {} });
      expect(disp(c)).toHaveLength(2);
    } finally {
      for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    }
  });
});
