// @test-size small
// Owner direction (2026-12-11): the main session defaults to Opus (Tier 3). It orchestrates and
// decides; working models are chosen per lane automatically (coding -> Tier 2 worker, smart judgment
// stays on the main). Guards the shipped defaults on every surface and the resulting lane choice.
import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildTierLane, resolveMainTier, TIER_WORKER_AGENT } from '../../template_project/.claude/ukit/index/tier-lane.mjs';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const repoPath = (p) => path.join(REPO, p);

const readJson = (p) => JSON.parse(fs.readFileSync(repoPath(p), 'utf8'));
const SHIPPED = readJson('template_project/ukit/storage/config.json');

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-opus-main-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('Opus is the default main (orchestrator) model', () => {
  it('every shipped surface defaults the main session to Opus', () => {
    expect(readJson('template_project/.claude/settings.json').model).toBe('opus');
    expect(SHIPPED.orchestration.orchestratorModel).toBe('claude-opus-5');
    expect(buildDefaultRuntimeConfig().orchestration.orchestratorModel).toBe('claude-opus-5');
    // .codex/settings.json is a rendered template (not strict JSON before render): match the field text.
    const codex = fs.readFileSync(repoPath('template_project/.codex/settings.json'), 'utf8');
    expect(codex).toMatch(/"modelField": "orchestration\.orchestratorModel",\s*"defaultModel": "claude-opus-5"/);
  });

  it('a fresh Claude Code project resolves the main tier to smart from the shipped settings.json', () => {
    fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
    fs.copyFileSync(repoPath('template_project/.claude/settings.json'), path.join(root, '.claude', 'settings.json'));
    expect(resolveMainTier({ rootDir: root, config: SHIPPED, env: {} })).toEqual({ tier: 'smart', source: '.claude/settings.json' });
  });

  it('an owner pin in settings.local.json still wins over the Opus default', () => {
    fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude', 'settings.json'), JSON.stringify({ model: 'opus' }));
    fs.writeFileSync(path.join(root, '.claude', 'settings.local.json'), JSON.stringify({ model: 'sonnet' }));
    expect(resolveMainTier({ rootDir: root, config: SHIPPED, env: {} }).tier).toBe('code');
  });

  it('with the Opus main, a coding lane is handed to a code-tier worker and verified by the main', () => {
    const lane = buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'allow-qualified-sidecar' });
    expect(lane).toMatchObject({ executorTier: 'code', delegationRequired: true });
    expect(lane.instruction).toContain(TIER_WORKER_AGENT.code);
    expect(lane.instruction).toMatch(/verify its diff yourself/);
  });

  it('with the Opus main, smart judgment stays on the main and tiny lite work is an instruction to a lite worker (5.3.4)', () => {
    expect(buildTierLane({ modelTier: 'smart', mainTier: 'smart' })).toMatchObject({ executorTier: 'smart', instruction: null });
    const tiny = buildTierLane({ modelTier: 'lite', mainTier: 'smart', delegationPolicy: 'disallow' });
    expect(tiny).toMatchObject({ executorTier: 'lite' });
    expect(tiny.instruction).toMatch(/lite-tier worker/);
    expect(tiny.delegationRequired).toBeUndefined();
  });

  it('repeated failure escalates to Opus analysis, implementation still goes to a code worker', () => {
    const lane = buildTierLane({ modelTier: 'code', escalatedTier: 'smart', mainTier: 'smart', delegationPolicy: 'allow-qualified-sidecar' });
    expect(lane).toMatchObject({ tier: 'smart', executorTier: 'code', delegationRequired: true });
    expect(lane.instruction).toMatch(/root-cause analysis yourself/);
  });
});
