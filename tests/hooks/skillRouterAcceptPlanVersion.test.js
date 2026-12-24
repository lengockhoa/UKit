// v4 M3 S3 hook path: accept policy wired into skill-router.sh (cached accepted decision)
// + planVersion on the emitted route and the audit entry. 12 cases, hook-spawning (app-heavy budget).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { applyRouteDecisionAccept, writeAcceptCachedResult, hasAcceptCachedResult } from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const HOOK = path.join(ROOT, 'template_project/.claude/hooks/skill-router.sh');
const UKIT_SRC = path.join(ROOT, 'template_project/.claude/ukit');
const PROMPT = 'Fix this writeFileAtomic EACCES bug';
const BASE_CFG = { routing: { routeSchema: { stage: 'default' } } };

let dir;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-accept-hook-'));
  fs.mkdirSync(path.join(dir, '.claude', 'skills', 'debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'skills', 'debugging-toolkit', 'SKILL.md'), '# debugging-toolkit\n');
  fs.cpSync(UKIT_SRC, path.join(dir, '.claude', 'ukit'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x"}\n');
});
// detached --decision-shadow children may still be writing under dir -> retry the removal
afterEach(() => {
  for (let i = 0; ; i += 1) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch (e) {
      if (i >= 30) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); // let detached writers finish
    }
  }
});

function setConfig(cfg) {
  fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify(cfg));
}
// The hook's 3 s self-deadline (skill-router-core.mjs) exits before the audit entry is staged when the
// machine is loaded (release:verify); these cases assert accept/planVersion behaviour, not the watchdog.
const HOOK_DEADLINE = '20000';
function runHook(extraEnv = {}) {
  // fresh route state per run so the hook never takes the reuse/debounce path
  for (const f of ['skill-router-state.json', 'route-cache.json']) fs.rmSync(path.join(dir, '.claude', 'ukit', f), { force: true });
  for (const f of ['route-audit.json', 'compact-pressure.json']) fs.rmSync(path.join(dir, '.ukit', 'storage', 'cache', f), { force: true });
  execFileSync(HOOK, [], {
    cwd: dir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: dir, UKIT_HOOK_DEADLINE_MS: HOOK_DEADLINE, UKIT_DECISION_CLI_PATH: path.join(dir, 'no-such-cli.mjs'), ...extraEnv },
    input: JSON.stringify({ prompt: PROMPT }),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const state = JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
  return { state, summary: state.routeSummary, audit: readAuditEntry() };
}
// Strict read of the folded audit file (no sidecar fallback: an entry that never folds must fail).
// A short wait only absorbs a merge that finishes just after the hook process exits.
function readAuditEntry() {
  const auditPath = path.join(dir, '.ukit', 'storage', 'cache', 'route-audit.json');
  const deadline = Date.now() + 2000;
  while (!fs.existsSync(auditPath) && Date.now() < deadline) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
  return JSON.parse(fs.readFileSync(auditPath, 'utf8')).entries[0];
}
const cached = (value, confidence = 0.95) => ({
  status: 'accepted', contractVersion: 'decision-contract-1', observedModel: 'gpt-6-luna',
  answers: [{ decisionKey: 'route.intent-kind.v1', value, confidence, validationStatus: 'valid' }],
});
const ENABLED = { ...BASE_CFG, decisionPlane: { stage: 'canary', accept: { enabled: true } } };

describe('skill-router hook: planVersion', () => {
  it('attaches planVersion to the emitted route and the audit entry', () => {
    setConfig(BASE_CFG);
    const { summary, audit } = runHook();
    expect(summary.executionContract.planVersion).toBe(2);
    expect(audit.planVersion).toBe(2);
  });

  it('persists the canonical buildExecutionPlan output (native + verification), not an inline copy', async () => {
    setConfig(BASE_CFG);
    const { summary } = runHook();
    const { buildExecutionPlan } = await import('../../template_project/.claude/ukit/index/route-resolver.mjs');
    const plan = buildExecutionPlan({ executionMode: summary.executionMode, promptText: PROMPT });
    expect(summary.executionContract.native).toBeTruthy();
    expect(summary.executionContract.completionEvidence).toEqual(plan.completionEvidence);
    expect(summary.executionContract.completionEvidence).toContain('verification-evidence');
  });
});

describe('skill-router hook: accept path', () => {
  it('default off, disabled accept, and shadow stage give an identical route', () => {
    const run = (cfg) => { setConfig(cfg); return JSON.stringify(runHook().summary); };
    const canary = { ...BASE_CFG, decisionPlane: { stage: 'canary' } };
    const shadow = { ...BASE_CFG, decisionPlane: { stage: 'shadow' } };
    expect(run({ ...canary, decisionPlane: { stage: 'canary', accept: { enabled: false } } })).toBe(run(canary));
    writeAcceptCachedResult(dir, PROMPT, cached('review'));
    expect(run({ ...BASE_CFG, decisionPlane: { stage: 'shadow', accept: { enabled: true } } })).toBe(run(shadow));
    expect(JSON.parse(run(BASE_CFG)).decisionPlane).toBeUndefined();
  });

  it('enabled + cached accepted decision changes intent.kind and records the receipt', () => {
    setConfig(BASE_CFG);
    const before = runHook().summary.intent.kind;
    const target = before === 'investigation' ? 'review' : 'investigation';
    setConfig(ENABLED);
    writeAcceptCachedResult(dir, PROMPT, cached(target));
    const { summary } = runHook();
    expect(summary.intent.kind).toBe(target);
    expect(summary.decisionPlane.accept).toMatchObject({
      applied: true, previousValue: before, appliedValue: target, observedModel: 'gpt-6-luna',
    });
  });

  it('enabled without a cached decision keeps the deterministic value and records the reason', () => {
    setConfig(BASE_CFG);
    const before = runHook().summary.intent.kind;
    setConfig(ENABLED);
    const { summary } = runHook();
    expect(summary.intent.kind).toBe(before);
    expect(summary.decisionPlane.accept).toMatchObject({ applied: false, reason: 'unavailable' });
  });

  it('low-confidence cached decision is not applied', () => {
    setConfig(BASE_CFG);
    const before = runHook().summary.intent.kind;
    setConfig(ENABLED);
    writeAcceptCachedResult(dir, PROMPT, cached(before === 'review' ? 'investigation' : 'review', 0.3));
    const { summary } = runHook();
    expect(summary.intent.kind).toBe(before);
    expect(summary.decisionPlane.accept).toMatchObject({ applied: false, reason: 'low-confidence' });
  });
});

// V5-03/14: a cache miss asks the gateway inline within the hook deadline -> applied the same turn.
function fakeCli(body) {
  const file = path.join(dir, 'fake-decision-cli.mjs');
  fs.writeFileSync(file, body);
  return file;
}
const HOOK_INLINE = { ...ENABLED, decisionPlane: { ...ENABLED.decisionPlane, accept: { enabled: true, hookInline: true, hookInlineMs: 10000 } } }; // a busy machine needs longer than the 1.5 s default
describe('skill-router hook: same-turn inline accept', () => {
  // V5-03 #460: default hook path is cache-only (measured A/B); the inline ask is opt-in.
  it('default config: a cache miss never asks the gateway inside the hook', () => {
    setConfig(ENABLED);
    const marker = path.join(dir, 'inline-default-called');
    const cli = fakeCli(`let s = ''; process.stdin.on('data', (d) => { s += d; }); process.stdin.on('end', async () => { if (/"batchId":"route-accept-(?!detached-)/.test(s)) (await import('node:fs')).writeFileSync(${JSON.stringify(marker)}, '1'); process.stdout.write('{}'); });`);
    const { summary } = runHook({ UKIT_DECISION_CLI_PATH: cli });
    expect(summary.decisionPlane.accept).toMatchObject({ applied: false, reason: 'unavailable' });
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('a timely gateway answer on a cache miss changes intent.kind in the same turn and is cached', () => {
    setConfig(BASE_CFG);
    const before = runHook().summary.intent.kind;
    const target = before === 'investigation' ? 'review' : 'investigation';
    setConfig(HOOK_INLINE);
    const cli = fakeCli(`process.stdin.resume(); process.stdin.on('end', () => process.stdout.write(${JSON.stringify(JSON.stringify(cached(target)))}));`);
    const { summary } = runHook({ UKIT_DECISION_CLI_PATH: cli });
    expect(summary.intent.kind).toBe(target);
    expect(summary.decisionPlane.accept).toMatchObject({ applied: true, previousValue: before, appliedValue: target });
    const cache = JSON.parse(fs.readFileSync(path.join(dir, '.ukit', 'storage', 'cache', 'accept-decisions.json'), 'utf8'));
    expect(Object.values(cache.entries)[0].answers[0].value).toBe(target);
  });

  it('a gateway slower than the inline budget keeps the deterministic route (hook still returns)', () => {
    setConfig(BASE_CFG);
    const before = runHook().summary.intent.kind;
    setConfig({ ...ENABLED, decisionPlane: { ...ENABLED.decisionPlane, accept: { enabled: true, hookInline: true, hookInlineMs: 2000 } } });
    const pidFile = path.join(dir, 'slow-cli.pid');
    const cli = fakeCli(`(await import('node:fs')).appendFileSync(${JSON.stringify(pidFile)}, process.pid + '\\n'); setTimeout(() => process.stdout.write(${JSON.stringify(JSON.stringify(cached('review')))}), 60000);`);
    const t0 = Date.now();
    const { summary } = runHook({ UKIT_DECISION_CLI_PATH: cli });
    expect(Date.now() - t0).toBeLessThan(30000);
    expect(summary.intent.kind).toBe(before);
    expect(summary.decisionPlane.accept).toMatchObject({ applied: false, reason: 'unavailable' });
    // the inline child (first pid; a detached --decision-shadow pass may append a later one) was killed at its deadline
    const pid = Number(fs.readFileSync(pidFile, 'utf8').split('\n')[0]);
    expect(() => process.kill(pid, 0)).toThrow();
  });

  it('a PreToolUse payload (tool_name set) never asks the gateway inline', () => {
    setConfig(HOOK_INLINE);
    const marker = path.join(dir, 'inline-called');
    // Only the inline ask (batchId route-accept-<ts>) counts; the detached --decision-shadow child
    // (route-shadow-* and its accept refresh route-accept-detached-*) legitimately calls the same CLI
    // and may finish before this assertion under load.
    const cli = fakeCli(`let s = ''; process.stdin.on('data', (d) => { s += d; }); process.stdin.on('end', async () => { if (/"batchId":"route-accept-(?!detached-)/.test(s)) (await import('node:fs')).writeFileSync(${JSON.stringify(marker)}, '1'); process.stdout.write('{}'); });`);
    try {
      execFileSync(HOOK, [], {
        cwd: dir,
        env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: dir, UKIT_HOOK_DEADLINE_MS: HOOK_DEADLINE, UKIT_DECISION_CLI_PATH: cli },
        input: JSON.stringify({ prompt: PROMPT, hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'package.json') } }),
        encoding: 'utf8',
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch { /* exit code is irrelevant here; only the marker matters */ }
    expect(fs.existsSync(marker)).toBe(false);
  });

  it('an explicit abstain is cached as definitive (no second ask) but never applied', async () => {
    setConfig(BASE_CFG);
    const before = runHook().summary.intent.kind;
    setConfig(ENABLED);
    const abstained = { status: 'abstained', contractVersion: 'decision-contract-1', observedModel: 'gpt-6-luna', answers: [] };
    const cli = fakeCli(`process.stdin.resume(); process.stdin.on('end', () => process.stdout.write(${JSON.stringify(JSON.stringify(abstained))}));`);
    const { summary } = runHook({ UKIT_DECISION_CLI_PATH: cli });
    expect(summary.intent.kind).toBe(before);
    expect(summary.decisionPlane.accept.applied).toBe(false);
    // the answer is cached by the detached pass, after the hook has returned
    for (const end = Date.now() + 30_000; !hasAcceptCachedResult(dir, PROMPT) && Date.now() < end;) await new Promise((r) => { setTimeout(r, 50); });
    expect(hasAcceptCachedResult(dir, PROMPT)).toBe(true);
  }, 60_000);
});

describe('applyRouteDecisionAccept: high-risk guard', () => {
  it('never relaxes a high-risk route to informational', () => {
    const summary = { intent: { kind: 'mutation' }, riskFloor: { floor: 'high-risk', codes: [] } };
    const outcome = applyRouteDecisionAccept({
      rootDir: dir, config: ENABLED, routeSummary: summary, promptText: PROMPT, cachedResult: cached('informational'),
    });
    expect(outcome.applied).toBe(false);
    expect(summary.intent.kind).toBe('mutation');
    expect(summary.decisionPlane.accept.reason).toBe('guard-blocked');
  });

  it('applies the same answer on a non-high-risk route', () => {
    const summary = { intent: { kind: 'mutation' } };
    applyRouteDecisionAccept({
      rootDir: dir, config: ENABLED, routeSummary: summary, promptText: PROMPT, cachedResult: cached('informational'),
    });
    expect(summary.intent.kind).toBe('informational');
  });
});
