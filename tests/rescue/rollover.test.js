import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RESCUE = path.resolve('template_project/.claude/ukit/runtime/rescue');
const imp = (n) => import(pathToFileURL(path.join(RESCUE, n)).href);
const { planRollover, executeRollover, BOOTSTRAP_PROMPT } = await imp('rollover.mjs');
const rs = await imp('recovery-state.mjs');
const lease = await imp('lease.mjs');
const { rescueStopGate } = await import(pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/stop-coordinator.mjs')).href);
const { runRescue } = await import('../../src/cli/commands/rescue.js');

const roots = [];
function mk({ bundle = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-rollover-'));
  roots.push(root);
  const dir = path.join(root, '.ukit', 'storage', 'rescue');
  fs.mkdirSync(dir, { recursive: true });
  if (bundle) {
    const bp = path.join(dir, 'bundle-abcd1234.md');
    fs.writeFileSync(bp, 'BUNDLE TEXT');
    fs.writeFileSync(path.join(dir, 'latest.json'), JSON.stringify({ bundlePath: bp, sha256: 'x', createdAt: 1, sessionId: 's' }));
  }
  return root;
}
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

const overflow = { cls: 1, action: 'rollover', retryable: false };
const liveLease = (epoch = 1) => ({ epoch, holderSessionId: 'h', expiresAt: Date.now() + 60000 });
const fakeSpawn = () => { const calls = []; const fn = (cmd, args, opts) => { calls.push({ cmd, args, opts }); return { pid: 4242, unref() {}, on() {} }; }; fn.calls = calls; return fn; };
const base = (root, extra = {}) => ({ projectRoot: root, config: {}, state: { state: 'RECOVERING', breaker: {} }, lease: liveLease(), autonomy: { level: 'vibecode' }, failure: overflow, ...extra });

describe('rollover planner (Phase 13 case 6: session cannot be resumed)', () => {
  it('balanced + auto -> notice only, no spawn', async () => {
    const root = mk();
    const plan = await planRollover(base(root, { autonomy: { level: 'balanced' } }));
    expect(plan.action).toBe('notice');
    expect(plan.notice).toContain('claude --session-id');
    expect(plan.notice).toContain('bundle-abcd1234.md');
    const spawn = fakeSpawn();
    expect((await executeRollover(plan, { spawn, projectRoot: root })).spawned).toBe(false);
    expect(spawn.calls).toHaveLength(0);
  });

  it('owner STOP -> none', async () => {
    const root = mk();
    expect((await planRollover(base(root, { ownerStop: true }))).action).toBe('none');
    expect((await planRollover(base(root, { state: { state: 'PAUSED_OWNER_STOP' } }))).reason).toBe('owner-stop');
  });

  it('breaker open -> none', async () => {
    const root = mk();
    const state = { state: 'RECOVERING', breaker: { fp1: { openUntil: Date.now() + 100000 } } };
    expect((await planRollover(base(root, { state, fingerprint: 'fp1' }))).reason).toBe('breaker-open');
  });

  it('auth class -> none and BLOCKED, event emitted', async () => {
    const root = mk();
    const plan = await planRollover(base(root, { failure: { cls: 0, action: 'block' } }));
    expect(plan.action).toBe('none');
    expect(plan.blocked).toBe(true);
    await executeRollover(plan, { spawn: fakeSpawn(), projectRoot: root });
    const ev = fs.readFileSync(path.join(root, '.ukit/storage/rescue/events.jsonl'), 'utf8');
    expect(ev).toContain('RECOVERY_BLOCKED');
  });

  it('lease not held -> notice; non-eligible class -> none', async () => {
    const root = mk();
    expect((await planRollover(base(root, { lease: null }))).reason).toBe('lease-not-held');
    expect((await planRollover(base(root, { failure: { action: 'wait' } }))).action).toBe('none');
  });
});

describe('rollover executor (Phase 13 case 24 multiple rollovers; Scenario B)', () => {
  it('vibecode -> exactly one spawn per epoch with exact argv, then none; new epoch spawns again', async () => {
    const root = mk();
    const spawn = fakeSpawn();
    const uuid = '11111111-1111-4111-8111-111111111111';
    const plan = await planRollover(base(root, { uuid, config: { rescue: { maxTurns: 7 } } }));
    expect(plan.action).toBe('spawn');
    expect(plan.argv).toEqual(['claude', '-p', '--session-id', uuid, '--append-system-prompt', 'BUNDLE TEXT', '--max-turns', '7', '--output-format', 'stream-json', '--verbose', BOOTSTRAP_PROMPT]);
    expect(plan.notice).toBe(`UKit rescue: continue in a fresh session with: claude --resume ${uuid}`);
    const r1 = await executeRollover(plan, { spawn, projectRoot: root });
    expect(r1.spawned).toBe(true);
    expect(spawn.calls).toHaveLength(1);
    expect(spawn.calls[0].cmd).toBe('claude');
    expect(spawn.calls[0].opts.detached).toBe(true);
    expect(spawn.calls[0].opts.stdio[0]).toBe('ignore');
    expect(typeof spawn.calls[0].opts.stdio[1]).toBe('number');
    expect(fs.existsSync(path.join(root, `.ukit/storage/rescue/rollover-${uuid}.jsonl`))).toBe(true);
    // same epoch again: no second spawn
    expect((await executeRollover(plan, { spawn, projectRoot: root })).spawned).toBe(false);
    expect((await planRollover(base(root))).reason).toBe('already-rolled-over-this-epoch');
    expect(spawn.calls).toHaveLength(1);
    // next epoch
    const p2 = await planRollover(base(root, { lease: liveLease(2) }));
    expect(p2.action).toBe('spawn');
  });

  it('rescue.autoRollover on forces spawn at balanced; off blocks at vibecode', async () => {
    const root = mk();
    expect((await planRollover(base(root, { autonomy: { level: 'balanced' }, config: { rescue: { autoRollover: 'on' } } }))).action).toBe('spawn');
    expect((await planRollover(base(root, { config: { rescue: { autoRollover: 'off' } } }))).action).toBe('notice');
    expect((await planRollover(base(root, { autonomy: { level: 'balanced' }, config: { orchestration: { permissionMode: 'unattended' } } }))).action).toBe('spawn');
  });

  it('events emitted in order, state advances to ROLLED_OVER', async () => {
    const root = mk();
    await rs.transition({ root, from: 'HEALTHY', to: 'COMPACT_FAILED', eventId: 'e1' });
    await rs.transition({ root, from: 'COMPACT_FAILED', to: 'RECOVERING', eventId: 'e2' });
    const st = await rs.readState({ root });
    const l = await lease.acquire({ root, holderSessionId: 'h' });
    const plan = await planRollover(base(root, { state: st, lease: { epoch: l.epoch, expiresAt: l.expiresAt } }));
    await executeRollover(plan, { spawn: fakeSpawn(), projectRoot: root });
    const types = fs.readFileSync(path.join(root, '.ukit/storage/rescue/events.jsonl'), 'utf8').trim().split('\n').map((x) => JSON.parse(x).type);
    expect(types).toEqual(['SESSION_ROLLOVER_STARTED', 'SESSION_ROLLOVER_SUCCEEDED']);
    expect((await rs.readState({ root })).state).toBe('ROLLED_OVER');
  });
});

describe('Scenario E: owner STOP stays blocked after rollover; no Stop loop (Phase 13 case 14 resumes correct task)', () => {
  it('rescueStopGate releases in RECOVERING/ROLLOVER_PENDING and owner STOP wins -> PAUSED_OWNER_STOP', async () => {
    const root = mk();
    await rs.transition({ root, from: 'HEALTHY', to: 'COMPACT_FAILED', eventId: 'a' });
    await rs.transition({ root, from: 'COMPACT_FAILED', to: 'RECOVERING', eventId: 'b' });
    expect(await rescueStopGate({ projectRoot: root })).toBe('RECOVERING');
    expect(await rescueStopGate({ projectRoot: root, ownerStop: true })).toBeNull();
    expect((await rs.readState({ root })).state).toBe('PAUSED_OWNER_STOP');
    expect(await rescueStopGate({ projectRoot: root })).toBeNull();
    expect((await planRollover(base(root, { state: await rs.readState({ root }) }))).action).toBe('none');
  });
  it('fails open on missing state', async () => {
    expect(await rescueStopGate({ projectRoot: '/nonexistent/zzz' })).toBeNull();
  });
});

describe('Phase 13 case 28 / CLI: ukit rescue', () => {
  it('status / resume / reset-breaker work without bundle runtime', async () => {
    const root = mk();
    const out = [];
    await runRescue({ projectRoot: root, argv: ['status'], log: (x) => out.push(x) });
    expect(out.join('\n')).toMatch(/rescue state: HEALTHY/);
    expect(out.join('\n')).toMatch(/breaker: closed/);
    const o2 = [];
    await runRescue({ projectRoot: root, argv: ['resume'], log: (x) => o2.push(x) });
    expect(o2[0]).toMatch(/^claude --(resume|session-id) /);
    const o3 = [];
    await runRescue({ projectRoot: root, argv: ['reset-breaker'], log: (x) => o3.push(x) });
    expect(o3[0]).toMatch(/breaker/);
  });
});
