// 3-tier orchestration: the main (orchestrator) tier is resolved from the host-selected model and
// drives buildTierLane — Tier 3 main dispatches implementation to Tier 2 workers, keeps tiny work
// inline, and unknown/legacy mains keep the original behavior.
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const load = () => import('../../template_project/.claude/ukit/index/route-task.mjs');
const TIERS = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'template_project/ukit/storage/config.json'), 'utf8'));

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-main-tier-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

function writeJson(rel, value) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value));
}

describe('classifyModelTier', () => {
  it('maps aliases, ids, roles and config tier names; unknown stays null', async () => {
    const { classifyModelTier } = await load();
    expect(classifyModelTier('opus')).toBe('smart');
    expect(classifyModelTier('claude-opus-5', TIERS)).toBe('smart');
    expect(classifyModelTier('unic-smart')).toBe('smart');
    expect(classifyModelTier('unic/unic-code:high')).toBe('code');
    expect(classifyModelTier('sonnet')).toBe('code');
    expect(classifyModelTier('haiku')).toBe('lite');
    expect(classifyModelTier('slow')).toBe('smart');
    expect(classifyModelTier('gpt-5')).toBeNull();
    expect(classifyModelTier('')).toBeNull();
    expect(classifyModelTier(undefined)).toBeNull();
  });
});

describe('resolveMainTier', () => {
  it('Claude Code precedence: env > settings.local.json > settings.json > orchestratorModel', async () => {
    const { resolveMainTier } = await load();
    writeJson('.claude/settings.json', { model: 'opus' });
    expect(resolveMainTier({ rootDir: root, config: TIERS, env: {} })).toEqual({ tier: 'smart', source: '.claude/settings.json' });
    writeJson('.claude/settings.local.json', { model: 'sonnet' });
    expect(resolveMainTier({ rootDir: root, config: TIERS, env: {} })).toEqual({ tier: 'code', source: '.claude/settings.local.json' });
    expect(resolveMainTier({ rootDir: root, config: TIERS, env: { ANTHROPIC_MODEL: 'claude-opus-5' } }))
      .toEqual({ tier: 'smart', source: 'env:ANTHROPIC_MODEL' });
  });

  it('falls back to orchestration.orchestratorModel (shipped default: Opus = smart), then unknown', async () => {
    const { resolveMainTier } = await load();
    expect(resolveMainTier({ rootDir: root, config: TIERS, env: {} })).toEqual({ tier: 'smart', source: 'orchestration.orchestratorModel' });
    expect(resolveMainTier({ rootDir: root, config: null, env: {} })).toEqual({ tier: null, source: 'unknown' });
  });

  it('OMP reads only the bridge-recorded session model; role wins over model id', async () => {
    const { resolveMainTier } = await load();
    writeJson('.claude/settings.json', { model: 'sonnet' }); // must be ignored under omp
    writeJson('.ukit/storage/cache/session-main-model.json', { harness: 'omp', session: 'main', model: 'unic-smart', role: 'slow', selected: true });
    expect(resolveMainTier({ rootDir: root, config: TIERS, sessionId: 'main', env: { UKIT_HARNESS: 'omp' } }).tier).toBe('smart');
    writeJson('.ukit/storage/cache/session-main-model.json', { harness: 'omp', session: 'main', model: 'unic-code', selected: false, reason: 'resumed-session' });
    expect(resolveMainTier({ rootDir: root, config: TIERS, sessionId: 'main', env: { UKIT_HARNESS: 'omp' } })).toEqual({ tier: 'code', source: 'omp-session' });
  });

  it('OMP foreign, legacy and missing owner records stay unknown without Claude fallback', async () => {
    const { resolveMainTier } = await load();
    writeJson('.claude/settings.json', { model: 'opus' });
    const options = { rootDir: root, config: TIERS, env: { UKIT_HARNESS: 'omp', ANTHROPIC_MODEL: 'opus' } };
    for (const record of [
      { harness: 'omp', session: 'other-main', model: 'unic-smart', role: 'slow' },
      { harness: 'omp', model: 'unic-smart', role: 'slow' },
      { harness: 'claude-code', session: 'main', model: 'opus' },
    ]) {
      writeJson('.ukit/storage/cache/session-main-model.json', record);
      expect(resolveMainTier({ ...options, sessionId: 'main' })).toEqual({ tier: null, source: 'unknown' });
    }
    writeJson('.ukit/storage/cache/session-main-model.json', { harness: 'omp', session: 'main', model: 'unic-smart' });
    expect(resolveMainTier(options)).toEqual({ tier: null, source: 'unknown' });
  });

  it('codex never guesses a main tier', async () => {
    const { resolveMainTier } = await load();
    writeJson('.claude/settings.json', { model: 'opus' });
    expect(resolveMainTier({ rootDir: root, config: TIERS, env: { UKIT_HARNESS: 'codex' } }).tier).toBeNull();
  });
});

describe('buildTierLane', () => {
  it('unknown / non-smart main: code lane inline, smart lane gets Tier 3 direction then implements inline', async () => {
    const { buildTierLane } = await load();
    for (const mainTier of [null, 'code', 'lite']) {
      expect(buildTierLane({ modelTier: 'code', mainTier }).instruction).toBeNull();
      const smart = buildTierLane({ modelTier: 'smart', mainTier, executionMode: 'review-release' });
      expect(smart.instruction).toMatch(/read-only smart-tier agent \(code-reviewer\)/);
      expect(smart).toMatchObject({ directionTier: 'smart', executorTier: mainTier });
      expect(buildTierLane({ modelTier: 'smart', mainTier, executionMode: 'map-impact' }).instruction).toMatch(/ukit-deep-reasoner/);
    }
    expect(buildTierLane({ modelTier: 'lite', mainTier: 'code' }).instruction).toMatch(/Hand this task to an agent bound to the lite tier \(ukit-small-task-maintainer for file chores, a built-in general-purpose worker without `model` for git\/shell chores/);
  });

  it('Tier 2 main: tiny-fix (lite, disallow) stays inline — no worker spawn for a one-line edit', async () => {
    const { buildTierLane } = await load();
    const lane = buildTierLane({ modelTier: 'lite', mainTier: 'code', delegationPolicy: 'disallow', executionMode: 'tiny-fix' });
    expect(lane.instruction).toBeNull();
    expect(lane.executorTier).toBe('code');
  });

  it('risk-floor escalation is not worded as repeated failure evidence', async () => {
    const { buildTierLane } = await load();
    const lane = buildTierLane({ modelTier: 'code', escalatedTier: 'smart', mainTier: 'code', delegationPolicy: 'allow-specialized-debug-lane', executionMode: 'find-cause', escalationReason: 'risk-floor: level=high sources=prompt file=null' });
    expect(lane.instruction).not.toMatch(/Repeated failure/);
    expect(lane.instruction).toMatch(/Risk signals in this task escalated it/);
  });

  it('Tier 2 main: escalated code→smart asks the deep reasoner for the diagnosis, main implements', async () => {
    const { buildTierLane } = await load();
    const lane = buildTierLane({ modelTier: 'code', escalatedTier: 'smart', mainTier: 'code', delegationPolicy: 'allow-specialized-debug-lane', executionMode: 'find-cause' });
    expect(lane.instruction).toMatch(/Repeated failure evidence escalated this task/);
    expect(lane.instruction).toMatch(/ukit-deep-reasoner/);
    expect(lane.executorTier).toBe('code');
  });

  it('smart main: the smart lane stays inline; local-fix and tiny-fix carry a hand-off instruction without delegationRequired', async () => {
    const { buildTierLane } = await load();
    expect(buildTierLane({ modelTier: 'smart', mainTier: 'smart' }).instruction).toBeNull();
    const fix = buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'disallow', executionMode: 'local-fix' });
    expect(fix.instruction).toMatch(/code-tier worker \(feature-implementer\)/);
    expect(fix.instruction).toMatch(/owns the final result/);
    expect(fix.delegationRequired).toBeUndefined();
    const chore = buildTierLane({ modelTier: 'lite', mainTier: 'smart', delegationPolicy: 'disallow', executionMode: 'tiny-fix' });
    expect(chore.instruction).toMatch(/lite-tier worker \(ukit-small-task-maintainer.*general-purpose/);
    expect(chore.instruction).toMatch(/in parallel/);
    expect(chore.delegationRequired).toBeUndefined();
  });

  it('smart main dispatches permissive code lanes to the Tier 2 worker with a brief', async () => {
    const { buildTierLane } = await load();
    const shared = buildTierLane({ modelTier: 'code', mainTier: 'smart', mainTierSource: '.claude/settings.json', delegationPolicy: 'allow-qualified-sidecar', executionMode: 'shared-edit' });
    expect(shared.instruction).toMatch(/code-tier worker \(feature-implementer\)/);
    expect(shared.instruction).toMatch(/acceptance criteria/);
    expect(shared).toMatchObject({ mainTier: 'smart', mainTierSource: '.claude/settings.json', defaultLane: false });
    expect(buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'allow-specialized-debug-lane', executionMode: 'find-cause' }).instruction)
      .toMatch(/bug-debugger/);
    const build = buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'disallow-by-default', executionMode: 'local-build' });
    expect(build.instruction).toMatch(/^Hand this implementation to a code-tier worker \(feature-implementer\)/);
    expect(build.delegationRequired).toBeUndefined();
  });
});

describe('effort binding on dispatch (complexity evidence only)', () => {
  it('adds the native dispatch effort hint only on complexity evidence and a dispatch', async () => {
    const { buildTierLane } = await load();
    const hi = buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'allow-qualified-sidecar', executionMode: 'shared-edit', complexityHigh: true });
    expect(hi.instruction).toMatch(/pass effort="high"/);
    expect(hi.effort).toBe('high');
    const lo = buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'allow-qualified-sidecar', executionMode: 'shared-edit' });
    expect(lo.instruction).not.toMatch(/effort=/);
    expect(lo.effort).toBeUndefined();
  });

  it('inline lane never fakes a mid-session effort change: records the need as dispatch-only', async () => {
    const { buildTierLane } = await load();
    const lane = buildTierLane({ modelTier: 'smart', mainTier: 'smart', complexityHigh: true });
    expect(lane.instruction).toBeNull();
    expect(lane).toMatchObject({ effort: 'high', effortBinding: 'dispatch-param-only' });
  });
});

describe('orchestration audit telemetry', () => {
  it('records requested vs host-evidenced values; effective model/effort are UNKNOWN without evidence', async () => {
    const { buildOrchestrationAudit } = await load();
    const lane = { tier: 'code', mainTier: 'smart', mainTierSource: '.claude/settings.json', instruction: 'x', effort: 'high', effortBinding: 'dispatch-param-only' };
    expect(buildOrchestrationAudit({ tierLane: lane }, {})).toEqual({
      mainTier: 'smart', mainTierSource: '.claude/settings.json', requestedTier: 'code', lane: 'dispatch-worker',
      requestedEffort: 'high', effortBinding: 'dispatch-param-only', effectiveEffort: 'UNKNOWN', effectiveModel: 'UNKNOWN',
    });
    expect(buildOrchestrationAudit({ tierLane: lane }, { CLAUDE_EFFORT: 'medium' }).effectiveEffort).toBe('medium');
    expect(buildOrchestrationAudit({}, {})).toBeNull();
  });
});
