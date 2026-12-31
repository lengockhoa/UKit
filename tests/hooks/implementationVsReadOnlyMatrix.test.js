import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// P1-A (second closure): after the P1 repair the Stop gate answered "released a read-only stop: this
// prompt asked for an answer or a plan, not a change" to a prompt that said "This is an IMPLEMENTATION
// task ... Implement the authorized fixes". Negation must scope only to the forbidden action.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const P1_PROMPT = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'p1-implementation-prompt.txt'), 'utf8');

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-p1a2-'));
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function route(prompt) {
  execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_DEADLINE_MS: "30000" }, input: JSON.stringify({ session_id: 's', prompt }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
}
const kind = (s) => s.routeSummary?.executionContract?.taskKind;

const READ_ONLY = [
  'Chỉ debug và phân tích.',
  'Audit the source and propose a fix direction, but do not implement it.',
  'Viết báo cáo forensic về lý do OMP bị treo.',
  'Explain why this code fails.',
  'Review the implementation without changing files.',
  'Do not modify source code.',
  'Không sửa code, chỉ phân tích.',
];
const MUTATING = [
  'Analyze the bug and implement the fix.',
  'Debug, modify source, run tests.',
  'Implement the authorized fixes.',
  'Sửa code và kiểm chứng.',
  'Fix all confirmed defects, commit verified changes.',
  'Phân tích nguyên nhân, sau đó sửa code.',
  'Review existing code and apply necessary fixes.',
  'Investigate, implement, test and commit.',
  'Do not release, but implement the fix.',
  'Không publish, nhưng vẫn phải sửa code.',
  'Implement the fix without restarting production services.',
  'This is an IMPLEMENTATION task. Do not modify BAGuide. Implement the authorized fixes.',
];

describe('implementation vs read-only classification matrix', () => {
  it.each(READ_ONLY)('READ_ONLY: %s', (p) => {
    const s = route(p);
    expect(s.routingContext.mutationOrder, 'mutationOrder').toBe(false);
    expect(kind(s) ?? 'READ_ONLY', 'no contract == no obligations').toBe('READ_ONLY');
  });
  it.each(MUTATING)('MUTATING: %s', (p) => {
    const s = route(p);
    expect(s.routingContext.mutationOrder, 'mutationOrder').toBe(true);
    expect(kind(s)).not.toBe('READ_ONLY');
  });

  it.each(['Continue the previous implementation task.', 'continue with the same work', 'tiếp tục thôi', 'Tiếp tục đi nhé', 'continue please', 'go on'])('continuation inherits the earlier implementation order: %s', (p) => {
    expect(route('Fix the login bug and run the tests.').routingContext.mutationOrder).toBe(true);
    const s = route(p);
    expect(s.routingContext.mutationOrder).toBe(true);
    expect(kind(s)).not.toBe('READ_ONLY');
  });

  it('the exact P1 repair prompt is an implementation task and the Stop gate does not release it', () => {
    const s = route(P1_PROMPT);
    expect(s.routingContext.mutationOrder).toBe(true);
    expect(s.routingContext.planOnly).not.toBe(true);
    expect(kind(s)).not.toBe('READ_ONLY');
    const gated = { ...s, routeSummary: { ...s.routeSummary, executionMode: 'local-fix', executionContract: { ...(s.routeSummary?.executionContract ?? {}), completionEvidence: ['write-evidence', 'verification-evidence'] } } };
    const r = evaluateCompletion({ state: gated, ledger: {} });
    expect(r.complete).not.toBe(true);
    expect(r.missingEvidence).toEqual(expect.arrayContaining(['write-evidence']));
    expect(String(r.reason || '')).not.toMatch(/released a read-only stop/i);
  });

  it('a real write keeps the gate even after a negated list; evidence satisfies it', () => {
    const s = route('Do not release, but implement the fix.');
    const gated = { ...s, routeSummary: { ...s.routeSummary, executionMode: 'local-fix', executionContract: { ...(s.routeSummary?.executionContract ?? {}), completionEvidence: ['write-evidence', 'verification-evidence'] } } };
    expect(evaluateCompletion({ state: gated, ledger: {} }).missingEvidence).toEqual(expect.arrayContaining(['write-evidence']));
  });
});
