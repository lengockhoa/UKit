// Round 4 P1: READ_ONLY vs MIXED/IMPLEMENTATION intent ownership. A request that declares itself read-only and
// carries no real order must not owe write/operation proof just because it DESCRIBES a git stash, a worklog edit
// or confirmed fixes; a real instruction (imperative or modal, outside quotes/fences) keeps the full debt.
// Both classifier copies (src + installed mirror) are held to the same table, through the real Completion Gate.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classifyTaskSemantics as classifySrc, applyTaskSemantics as applySrc } from '../../src/core/executionContracts.js';
import { classifyTaskSemantics as classifyInstalled, applyTaskSemantics as applyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

import { loadHookClassifier } from '../helpers/hookClassifier.mjs';
const { classifyTaskSemantics: classifyHook } = loadHookClassifier();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURE = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'round3-readonly-audit-prompt.txt'), 'utf8');
const CLI = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');

const READ_ONLY = [
  ['the actual Round 3 audit prompt', FIXTURE],
  ['English audit describing the edit it would take', 'READ-ONLY audit. Review how the router escalates tiers. The fix would be to change resolveModelTier so risk no longer bumps the tier; describe the edit needed but do not apply it.'],
  ['Vietnamese audit describing a stash and a fix', 'Đây là phiên audit chỉ đọc. Phân tích luồng route; mô tả cách sửa resolveModelTier (git stash trước đó đã được dùng) nhưng không sửa code, không deploy.'],
  ['audit that mentions a deploy that already failed', 'Read-only investigation of the deploy pipeline. Summarize why the last deploy failed; the proposed fix is to restart the worker, which you must not run.'],
  ['quoted (blockquote) implementation instruction inside an audit', 'Audit the repo (read-only). The task said:\n> Implement the cache layer in src/cache.js\nDo not act on that quoted instruction; just report whether it was done.'],
  ['fenced instruction inside an audit', 'Audit the repo, read-only.\n```\nPlease fix src/a.js and commit\n```\nReport only.'],
];
const IMPLEMENTATION = [
  ['Vietnamese feature name', 'Cần tính năng chỉ đọc trong CLI'],
  ['flag name', 'We need a --read-only option in the CLI'],
  ['quoted feature name', 'We need a "read-only" flag in the CLI'],
  ['configuration name', 'We need a read-only configuration option'],
  ['explicit new implementation', 'Implement a retry helper in src/b.js and add tests'],
  ['inspect-and-modify', 'Inspect the failing test and fix the bug in src/a.js'],
  ['read-only audit FIRST, then an ordered change', 'Do a read-only audit first, then fix src/a.js'],
  ['a feature that is itself called read-only (mode)', 'Add a read-only mode to the config loader'],
  ['a feature that is itself called read-only (flag)', 'We need a read-only flag in the CLI'],
  ['audit that also orders the edit (modal)', 'Read-only audit of the loader. You should also fix the null check in src/a.js.'],
];
const OPERATIONAL = [
  ['restart a service', 'Restart the api service and verify health'],
  ['production redeploy', 'Redeploy production after checking the logs'],
  ['audit followed by an ordered deploy', 'Read-only audit of the deploy script. Then deploy the fix to production.'],
];

for (const [copy, classify] of [['src', classifySrc], ['installed mirror', classifyInstalled], ['embedded hook', classifyHook]]) {
  describe(`task kind — ${copy}`, () => {
    it.each(READ_ONLY)('READ_ONLY: %s', (_, prompt) => { expect(classify({ promptText: prompt }).taskKind).toBe('READ_ONLY'); });
    it.each(IMPLEMENTATION)('CODE_IMPLEMENTATION: %s', (_, prompt) => { expect(classify({ promptText: prompt }).taskKind).toBe('CODE_IMPLEMENTATION'); });
    it.each(OPERATIONAL)('OPERATIONAL: %s', (_, prompt) => { expect(classify({ promptText: prompt }).taskKind).toBe('OPERATIONAL'); });
    it('code change + service restart is MIXED', () => {
      expect(classify({ promptText: 'Fix the null check in src/a.js and restart the api service' }).taskKind).toBe('MIXED');
    });
  });
}

describe('Completion Gate owes what the request ordered — and no more', () => {
  const gateFor = (apply, classify, prompt, base = ['write-evidence', 'verification-evidence']) => {
    const state = { taskInstanceId: 'task-gate', routeSummary: { executionMode: 'local-fix',
      executionContract: apply({ completionEvidence: base }, classify({ promptText: prompt })) },
      routingContext: { lastExplicitUserPromptText: prompt } };
    return { state, result: evaluateCompletion({ state, ledger: {}, cwd: os.tmpdir() }) };
  };
  for (const [copy, classify, apply] of [['src', classifySrc, applySrc], ['installed mirror', classifyInstalled, applyInstalled]]) {
    it(`${copy}: read-only audits require no write or operation evidence`, () => {
      for (const [, prompt] of READ_ONLY) {
        const { state, result } = gateFor(apply, classify, prompt);
        const required = state.routeSummary.executionContract.completionEvidence;
        for (const item of ['write-evidence', 'verification-evidence', 'operation-verification']) expect(required, prompt.slice(0, 40)).not.toContain(item);
        expect(result.missingEvidence ?? [], prompt.slice(0, 40)).not.toEqual(expect.arrayContaining(['write-evidence']));
      }
    });
    it(`${copy}: real implementation still owes write + verification; MIXED also owes operation proof`, () => {
      for (const [, prompt] of IMPLEMENTATION) {
        const { state } = gateFor(apply, classify, prompt);
        expect(state.routeSummary.executionContract.completionEvidence, prompt).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
      }
      const mixed = 'Fix the null check in src/a.js and restart the api service';
      const { state, result } = gateFor(apply, classify, mixed);
      expect(state.routeSummary.executionContract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'operation-verification']));
      expect(result.continue).toBe(true);
      expect(result.missingEvidence).toEqual(expect.arrayContaining(['write-evidence', 'operation-verification']));
    });
  }
});

describe('continuation of an implementation task keeps identity and contract (real CLI)', () => {
  let tmp;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-intent-'));
    for (const d of ['.claude/skills', '.claude/ukit/index', 'src']) fs.mkdirSync(path.join(tmp, d), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'src', 'a.js'), 'x\n');
    fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const route = (...args) => {
    execFileSync('node', [CLI, '--root', tmp, '--session-id', 'intent-sess', ...args], { cwd: tmp, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, HOME: path.join(tmp, '.h'), USERPROFILE: path.join(tmp, '.h') } });
    return JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
  };
  it('"continue" after an implementation request is the same task and still CODE_IMPLEMENTATION', () => {
    const first = route('Fix the bug in src/a.js');
    const cont = route('continue');
    expect(cont.taskInstanceId).toBe(first.taskInstanceId);
    expect(cont.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(cont.routeSummary.executionContract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
  });
  it('the real Round 3 audit prompt routes READ_ONLY end to end, owing no write evidence', () => {
    const s = route(FIXTURE);
    expect(s.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    expect(s.routeSummary.executionContract.completionEvidence).not.toContain('write-evidence');
    expect(s.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  });
});
