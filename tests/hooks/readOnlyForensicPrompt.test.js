import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { classifyTaskSemantics as classifyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { classifyTaskSemantics as classifySrc } from '../../src/core/executionContracts.js';

// P1-A — the BAGuide forensic audit prompt ("READ-ONLY FORENSIC INVESTIGATION ... Do not implement fixes,
// modify source code, restart services ...") was routed MIXED/service-runtime with mutationOrder:true, so the
// Stop gate demanded write-evidence, verification-evidence and operation-verification for a report-only turn.
// Root cause: negation reached only the FIRST item of a comma-separated enumeration, and noun uses of verbs
// ("write/verification advisory", "each proposed fix", "whether retries may create ...") counted as orders.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const FORENSIC = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'forensic-audit-prompt.txt'), 'utf8');

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-p1a-'));
  fs.cpSync(path.join(ROOT, 'template_project/.claude'), path.join(tmp, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'docs'));
  execFileSync('git', ['init', '-q'], { cwd: tmp });
  fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ name: 'fixture-only', version: '1.0.0' }));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function route(prompt, sessionId = 'sess-p1a') {
  execFileSync(HOOK, [], {
    cwd: tmp,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmp },
    input: JSON.stringify({ session_id: sessionId, prompt }),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  return JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
}

const READ_ONLY_PROMPTS = {
  'English variant': 'Audit why the sessions stalled and report the findings. Read-only. Do not implement fixes, modify source code, restart services or create commits.',
  'Vietnamese variant': 'Chỉ debug và đưa tôi đánh giá phân tích. Không sửa file, không triển khai.',
  'Vietnamese report variant': 'Hãy điều tra nguyên nhân treo của OMP và viết báo cáo. Chỉ đọc, không sửa, không chạy lại release.',
  'noun uses of verbs': 'Investigate the logs. Classify the failures and say whether retries may create duplicate work. Report each proposed fix without applying it. Do not change anything.',
};

describe('Round4 owner review-only routing', () => {
  const prompt = fs.readFileSync(path.join(ROOT, 'tests/fixtures/p1/round4-owner-review-prompt.txt'), 'utf8');

  it('classifies the exact owner prompt without treating release progress reporter as a release order', () => {
    for (const classify of [classifyInstalled, classifySrc]) {
      expect(classify({ promptText: prompt }).taskKind).toBe('READ_ONLY');
    }
  });

  it('replaces earlier implementation debt in the same session at the router and Stop boundary', () => {
    const first = route('Implement the guard fix and verify it.', 'round4-owner');
    expect(first.routingContext.mutationOrder).toBe(true);
    const state = route(prompt, 'round4-owner');
    expect(state.routingContext.mutationOrder).toBe(false);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    const result = evaluateCompletion({ state, ledger: {} });
    expect(result.continue).toBe(false);
    expect(result.missingEvidence ?? []).not.toContain('write-evidence');
  });

  it.each(['Release the candidate.', 'Publish the package.', 'Fix the reporter source and verify it.'])(
    'does not erase a real trailing order: %s', (order) => {
      for (const classify of [classifyInstalled, classifySrc]) {
        expect(classify({ promptText: `${prompt}\n${order}` }).taskKind).not.toBe('READ_ONLY');
      }
      const state = route(`${prompt}\n${order}`);
      expect(state.routingContext.mutationOrder).toBe(true);
      expect(state.routeSummary.executionContract.taskKind).not.toBe('READ_ONLY');
      const publication = /^(?:Release|Publish)/.test(order);
      const evaluated = evaluateCompletion({ state, ledger: {}, cwd: tmp });
      if (publication) expect(evaluated).toMatchObject({ continue: false, complete: false, outcome: 'blocked' });
      else expect(evaluated.continue).toBe(true);
      const output = execFileSync(path.join(tmp, '.claude/hooks/completion-gate.sh'), [], {
        cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp }, encoding: 'utf8',
        input: JSON.stringify({ session_id: 'sess-p1a', hook_event_name: 'Stop', stop_hook_active: false }),
      });
      // v3.9 gate: publication prohibited -> advisory release; implementation order without evidence -> block.
      const verdict = output.trim() ? JSON.parse(output) : {};
      if (publication) expect(verdict.decision).not.toBe('block');
      else expect(verdict.decision).toBe('block');
    });
});

describe('P1-A forensic read-only prompt', () => {
  it('real forensic prompt: no mutation order, READ_ONLY contract, no write/operation obligations', () => {
    const state = route(FORENSIC);
    expect(state.routingContext.mutationOrder).toBe(false);
    const contract = state.routeSummary.executionContract;
    expect(contract.taskKind).toBe('READ_ONLY');
    expect(contract.operationGoal).toBeUndefined();
    expect(contract.completionEvidence).not.toContain('write-evidence');
    expect(contract.completionEvidence).not.toContain('operation-verification');
  });

  it('real forensic prompt: Stop gate releases a report-only turn without fabricated evidence', () => {
    const state = route(FORENSIC);
    const r = evaluateCompletion({ state, ledger: {} });
    expect(r.continue).toBe(false);
    expect(r.missingEvidence ?? []).not.toContain('write-evidence');
    expect(r.missingEvidence ?? []).not.toContain('operation-verification');
  });

  it.each(Object.entries(READ_ONLY_PROMPTS))('%s is not a mutation order', (_name, prompt) => {
    const state = route(prompt);
    expect(state.routingContext.mutationOrder).toBe(false);
    expect(state.routeSummary?.executionContract?.taskKind ?? 'READ_ONLY').toBe('READ_ONLY');
  });

  it('src and installed classifiers agree on the forensic prompt', () => {
    for (const classify of [classifyInstalled, classifySrc]) {
      const r = classify({ promptText: FORENSIC });
      expect(r.taskKind).toBe('READ_ONLY');
      expect(r.operationGoal).toBeUndefined();
    }
  });
});

describe('P1-A mixed analysis + implementation keeps its obligations', () => {
  it.each([
    'Investigate the stall root cause, then fix the guard and add regression tests.',
    'Điều tra nguyên nhân rồi sửa lỗi và thêm test.',
    'Do not touch the docs. Fix the login bug and restart the api service.',
    'Audit the failures. Do not implement fixes yet. Afterwards implement the guard change.',
  ])('still mutating: %s', (prompt) => {
    const state = route(prompt);
    expect(state.routingContext.mutationOrder).toBe(true);
    expect(state.routeSummary?.executionContract?.taskKind).not.toBe('READ_ONLY');
    const r = evaluateCompletion({ state, ledger: {}, cwd: tmp });
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toEqual(expect.arrayContaining(['write-evidence']));
  });

  it('a real service restart order is not erased by an earlier negated list', () => {
    for (const classify of [classifyInstalled, classifySrc]) {
      const r = classify({ promptText: 'Do not modify source code, but restart the api service and verify it responds.' });
      expect(r.taskKind).toBe('OPERATIONAL');
    }
  });

  it('negation does not leak to the next sentence', () => {
    for (const classify of [classifyInstalled, classifySrc]) {
      const r = classify({ promptText: 'Do not implement the dashboard. Fix the login bug in src/auth.js.' });
      expect(r.taskKind).toBe('CODE_IMPLEMENTATION');
    }
  });
});

describe('P1-A obligations do not leak from an earlier task', () => {
  it('a read-only prompt in the same session after an implementation prompt starts clean', () => {
    const first = route('implement the export feature', 'sess-leak');
    expect(first.routingContext.mutationOrder).toBe(true);
    const second = route(FORENSIC, 'sess-leak');
    expect(second.routingContext.mutationOrder).toBe(false);
    expect(second.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    expect(evaluateCompletion({ state: second, ledger: {} }).continue).toBe(false);
  });

  it('an actual write attempt keeps the normal gate even for a read-only prompt', () => {
    const state = route(FORENSIC, 'sess-write');
    const r = evaluateCompletion({ state, ledger: { writeAttempted: true } });
    expect(r.gateRelease).not.toBe('no-mutation-order');
  });
});
