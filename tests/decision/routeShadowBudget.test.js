// Route shadow is observation-only: default OFF, opt-in, budgeted, cooled down,
// never inline. Request counting = spawnImpl invocations (one spawn = one
// decision-model batch). Data isolated in a temp root; no live provider.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveDecisionFamilyStage } from '../../src/index/routeResolver.js';
import { resolveReviewStage } from '../../template_project/.claude/ukit/index/review-verdict.mjs';
import { resolveSidecarStage } from '../../template_project/.claude/ukit/index/sidecar-decision.mjs';
import { resolveLessonStage } from '../../src/learning/lessonClass.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const load = () => import('../../template_project/.claude/ukit/index/route-task.mjs');
const ROUTE = { execution: { rigor: 'R2' }, nextActionType: 'implement', executionMode: 'direct', intent: { kind: 'bugfix' } };
const T0 = Date.UTC(2026, 10, 29, 10, 0, 0);
let root;

beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-shadow-')); });
afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

function counter(result = { status: 'accepted', answers: [] }) {
  const c = { calls: 0, opts: [] };
  c.spawnImpl = (_n, _a, opts) => {
    c.calls += 1; c.opts.push(opts);
    return { status: 0, stdout: JSON.stringify(typeof result === 'function' ? result() : result) };
  };
  return c;
}
async function run(config, c, extra = {}) {
  const { runRouteDecisionShadow } = await load();
  return runRouteDecisionShadow({
    rootDir: root, config, routeSummary: ROUTE, spawnImpl: c.spawnImpl,
    appendDecisionImpl: async () => {}, now: () => T0, ...extra,
  });
}
const plane = (routeShadow) => ({ decisionPlane: { enabled: true, stage: 'default', ...(routeShadow ? { routeShadow } : {}) } });

describe('route shadow: default config makes zero calls', () => {
  it('shipped default config has routeShadow disabled', () => {
    expect(buildDefaultRuntimeConfig().decisionPlane.routeShadow.enabled).toBe(false);
  });

  it('stage=default/shadow with no routeShadow key: 0 calls, even over many prompts', async () => {
    const c = counter();
    for (let i = 0; i < 10; i += 1) {
      expect(await run(plane(), c, { now: () => T0 + i })).toBeNull();
    }
    expect(c.calls).toBe(0);
  });

  it('routeShadow.enabled=false and malformed values: 0 calls', async () => {
    const c = counter();
    for (const rs of [{ enabled: false }, { enabled: 'yes' }, { enabled: 1 }, null]) {
      expect(await run(plane(rs), c)).toBeNull();
    }
    expect(c.calls).toBe(0);
  });

  it('decisionPlane.enabled=false overrides opt-in: 0 calls', async () => {
    const c = counter();
    await run({ decisionPlane: { enabled: false, stage: 'shadow', routeShadow: { enabled: true } } }, c);
    expect(c.calls).toBe(0);
  });
});

describe('route shadow: opt-in is bounded', () => {
  it('inline (helper / Codex) path never blocks: skipped unless inline is also opted in', async () => {
    const c = counter();
    expect(await run(plane({ enabled: true }), c, { inline: true })).toBeNull();
    expect(c.calls).toBe(0);
    await run(plane({ enabled: true, inline: true }), c, { inline: true });
    expect(c.calls).toBe(1);
  });

  it('detached path: calls <= maxPerDay, then budget-exhausted without spawning', async () => {
    const c = counter();
    const cfg = plane({ enabled: true, maxPerDay: 3 });
    const outcomes = [];
    for (let i = 0; i < 10; i += 1) outcomes.push(await run(cfg, c, { now: () => T0 + i * 1000 }));
    expect(c.calls).toBe(3);
    expect(outcomes[3].fallbackCode).toBe('budget-exhausted');
    expect(outcomes[9].fallbackCode).toBe('budget-exhausted');
  });

  it('budget resets on the next UTC day', async () => {
    const c = counter();
    const cfg = plane({ enabled: true, maxPerDay: 1 });
    await run(cfg, c);
    await run(cfg, c, { now: () => T0 + 1000 });
    expect(c.calls).toBe(1);
    await run(cfg, c, { now: () => T0 + 86_400_000 });
    expect(c.calls).toBe(2);
  });

  it('a held budget lock fails closed (no call); a stale one is taken over (F-6d7e9623)', async () => {
    const c = counter();
    const cfg = plane({ enabled: true, maxPerDay: 1 });
    const dir = path.join(root, '.ukit', 'storage', 'cache');
    await fs.mkdir(dir, { recursive: true });
    const lock = path.join(dir, 'route-shadow-guard.json.lock');
    await fs.writeFile(lock, 'held');
    expect((await run(cfg, c)).fallbackCode).toBe('budget-lock');
    expect(c.calls).toBe(0);
    const past = new Date(Date.now() - 60_000); await fs.utimes(lock, past, past);
    await run(cfg, c);
    expect(c.calls).toBe(1);
    await expect(fs.access(lock)).rejects.toThrow();
  });

  it('a lock owned by another claimer is never removed by this one; maxPerDay holds across 20 claims', async () => {
    const c = counter();
    const cfg = plane({ enabled: true, maxPerDay: 2 });
    const outcomes = await Promise.all(Array.from({ length: 20 }, (_, i) => run(cfg, c, { now: () => T0 + i })));
    expect(c.calls).toBeLessThanOrEqual(2);
    expect(outcomes.filter((o) => o?.fallbackCode === 'budget-exhausted' || o?.fallbackCode === 'budget-lock').length).toBe(20 - c.calls);
    // A fresh lock written by someone else survives this process's claim attempt.
    const lock = path.join(root, '.ukit', 'storage', 'cache', 'route-shadow-guard.json.lock');
    await fs.writeFile(lock, 'other-owner');
    await run(cfg, c);
    expect(await fs.readFile(lock, 'utf8')).toBe('other-owner');
  });

  it('maxPerDay=0 means no calls even when enabled', async () => {
    const c = counter();
    await run(plane({ enabled: true, maxPerDay: 0 }), c);
    expect(c.calls).toBe(0);
  });

  it('hard timeout is enforced with SIGKILL and clamped to routeShadow.timeoutMs', async () => {
    const c = counter();
    await run({ decisionPlane: { enabled: true, stage: 'shadow', timeoutMs: 60000, routeShadow: { enabled: true, timeoutMs: 1500 } } }, c, { timeoutCapMs: 8000 });
    expect(c.opts[0].timeout).toBe(2500);
    expect(c.opts[0].killSignal).toBe('SIGKILL');
  });
});

describe('route shadow: provider rejection cooldown (no retry storm)', () => {
  it.each(['endpoint-rejected', 'auth-rejected', 'gateway-error'])('%s -> cooldown, 0 calls until it elapses', async (code) => {
    const c = counter({ status: 'unsupported', fallbackCode: code, answers: [] });
    const cfg = plane({ enabled: true, maxPerDay: 1000, rejectCooldownMs: 60_000 });
    await run(cfg, c);
    expect(c.calls).toBe(1);
    for (let i = 1; i <= 20; i += 1) {
      const r = await run(cfg, c, { now: () => T0 + i * 1000 });
      expect(r.fallbackCode).toBe('cooldown');
    }
    expect(c.calls).toBe(1);
    await run(cfg, c, { now: () => T0 + 61_000 });
    expect(c.calls).toBe(2);
  });

  it('a transient failure (timeout) does not start the rejection cooldown', async () => {
    const c = counter({ status: 'timeout', fallbackCode: 'deadline-exceeded', answers: [] });
    const cfg = plane({ enabled: true, maxPerDay: 1000 });
    await run(cfg, c); await run(cfg, c, { now: () => T0 + 1 });
    expect(c.calls).toBe(2);
  });
});

describe('stage defaults for learn / review / workflow decision families', () => {
  const def = () => buildDefaultRuntimeConfig();
  it('learn: off by default (no inheritance of the global stage by design) and opt-in via families.learn', () => {
    expect(resolveLessonStage(def())).toBe('off');
    expect(resolveLessonStage({ decisionPlane: { families: { learn: { stage: 'shadow' } } } })).toBe('shadow');
  });
  it('review and workflow(sidecar): inherit the global stage; family override wins; enabled=false kills both', () => {
    expect(resolveReviewStage(def())).toBe('default');
    expect(resolveSidecarStage(def())).toBe('default');
    const cfg = { decisionPlane: { enabled: true, stage: 'shadow', families: { review: { stage: 'off' } } } };
    expect(resolveReviewStage(cfg)).toBe('off');
    expect(resolveSidecarStage(cfg)).toBe('shadow');
    const off = { decisionPlane: { enabled: false, stage: 'default' } };
    expect(resolveReviewStage(off)).toBe('off');
    expect(resolveSidecarStage(off)).toBe('off');
    expect(resolveDecisionFamilyStage(off, 'workflow')).toBe('off');
  });
});
