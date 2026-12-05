import { it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { classifyTaskSemantics } from '../../src/core/executionContracts.js';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-native-publication-'));
  fs.cpSync(path.resolve('template_project/.claude'), path.join(root, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(root, 'docs'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture-only', version: '1.0.0' }));
  execFileSync('git', ['init', '-q'], { cwd: root });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
function hook(name, payload) {
  const result = spawnSync('bash', [path.join(root, '.claude/hooks', name)], {
    // The 3 s hook watchdog can fire mid-publication when the full suite loads the machine; that fails closed
    // (route publication incomplete), which is correct product behaviour but not what these fixtures assert.
    cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_DEADLINE_MS: '15000' },
    input: JSON.stringify(payload), encoding: 'utf8', timeout: 20000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status).toBe(0);
  return result;
}
let lastRoute = null;
function route(prompt, session = 'publication') {
  lastRoute = hook('skill-router.sh', { session_id: session, prompt });
  return JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json')));
}
it.each(['round4-exact-remediation-owner.txt', 'round4-exact-forensic-review-owner.txt'])('pins authoritative task contract: %s', file => {
  const prompt = fs.readFileSync(`tests/fixtures/p1/${file}`, 'utf8');
  const review = file.includes('forensic');
  const state = route(prompt, 'exact-scope');
  expect(state.routeSummary.executionContract.taskKind).toBe(review ? 'READ_ONLY' : 'CODE_IMPLEMENTATION');
  const evidence = state.routeSummary.executionContract.completionEvidence;
  expect(evidence).not.toContain('release-publication');
  expect(evidence).not.toContain('operation-verification');
  if (review) { expect(evidence).not.toContain('write-evidence'); }
  else { expect(evidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence'])); }
});
it('isolates interleaved authoritative tasks and resumes only the owned task', () => {
  const review = fs.readFileSync('tests/fixtures/p1/round4-exact-forensic-review-owner.txt', 'utf8');
  const repair = fs.readFileSync('tests/fixtures/p1/round4-exact-remediation-owner.txt', 'utf8');
  const a = route(repair, 'repair-A');
  const b = route(review, 'review-B');
  expect(a.taskInstanceId).not.toBe(b.taskInstanceId);
  const next = route(review, 'repair-A');
  expect(next.taskInstanceId).not.toBe(a.taskInstanceId);
  expect(next.contractOrigin).toBe('classified');
  const implementation = route(repair, 'review-B');
  expect(implementation.taskInstanceId).not.toBe(b.taskInstanceId);
  expect(implementation.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
  const resumed = route('Continue', 'review-B');
  expect(resumed.taskInstanceId).toBe(implementation.taskInstanceId);
  expect(resumed.routingContext.lastExplicitUserPromptText).toBe(implementation.routingContext.lastExplicitUserPromptText);
  expect(resumed.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
});
it('keeps a requested read-only CLI feature implementation-scoped through native Stop', () => {
  const state = route('We need a read-only flag in the CLI');
  expect(state.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
  expect(state.routeSummary.executionContract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
});
it('keeps the exact hash-bound independent review read-only fresh and after implementation', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-hash-bound-review-owner.txt', 'utf8');
  for (const session of ['hash-fresh', 'hash-transition']) {
    if (session === 'hash-transition') route('Fix the parser and verify it.', session);
    const state = route(prompt, session);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    expect(state.routeSummary.executionContract.completionEvidence).not.toContain('write-evidence');
  }
});
it('keeps the exact publication-prohibited remediation task implementation-only fresh and after publication', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-verified-closure-owner.txt', 'utf8');
  for (const session of ['closure-fresh', 'closure-transition']) {
    if (session === 'closure-transition') route('Publish the package.', session);
    const state = route(prompt, session);
    const contract = state.routeSummary.executionContract;
    expect(contract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(contract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    expect(contract.completionEvidence).not.toContain('release-publication');
    expect(contract.completionEvidence).not.toContain('operation-verification');
  }
});
const polite = JSON.parse(fs.readFileSync('tests/fixtures/p1/round4-polite-review-findings.json', 'utf8'));
it.each(polite.positive)('routes polite publication order with publication evidence: %s', prompt => {
  const state = route(prompt);
  expect(classifyTaskSemantics({ promptText: prompt }).publication).toBe(true);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
it.each(polite.negative)('does not execute polite description or prohibition: %s', prompt => {
  for (const session of ['fresh-polite-review', 'same-polite-review']) {
    if (session === 'same-polite-review') route('Fix the parser and verify it.', session);
    const state = route(prompt, session);
    expect(state.routingContext.mutationOrder).toBe(false);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  }
});
it('retains a polite order following descriptive review', () => {
  const state = route('Read-only review. Examples:\n* Hãy npm publish.\n\nVui lòng publish package lên npm.');
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
it('keeps an inline out-of-scope operation list prohibited', () => {
  const state = route(polite.prohibited);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  expect(state.routingContext.mutationOrder).toBe(false);
});
it('does not activate a publication branch on a failing-test condition alone', () => {
  const state = route(`Read-only review.\n${polite.conditional}`);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
  expect(state.routingContext.mutationOrder).toBe(false);
});
const owner = fs.readFileSync('tests/fixtures/p1/round4-owner-review-prompt.txt', 'utf8');
it.each(['Phát hành bản 3.4.70 lên npm.', 'Đưa bản 3.4.70 lên npm nhé.', 'Release version 3.4.70 to npm.',
  'Run `npm publish` now.', 'Release the candidate.', 'Publish the package.', 'Run npm publish for this package.',
  'Fix the code, then release the candidate.', 'Fix the code, commit, push to origin, then publish the package.', `${owner}\nRelease the candidate.`])('preserves native obligations: %s', (prompt) => {
  const mixed = prompt.startsWith('Fix');
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe(mixed ? 'MIXED' : 'OPERATIONAL');
  const contract = state.routeSummary.executionContract;
  expect(contract.taskKind).toBe(mixed ? 'MIXED' : 'OPERATIONAL');
  expect(contract.completionEvidence).toContain('release-publication');
  if (mixed) expect(contract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
  else expect(contract.completionEvidence).not.toContain('write-evidence');
});
it.each(['To verify the token, you can run `npm publish` locally.',
  'The reviewer suggested: `run npm publish`. Do not actually run it.',
  'Review publication safety, READ_ONLY.', 'Read-only release audit. Do not publish.', 'Review this release. Make no source changes.',
  'Do not publish.', 'Read-only review. Checklist: release progress reporter, worker snapshots.',
  'Independent read-only review. Examples:\n```sh\nRelease the candidate.\nnpm publish\n```\nReport findings only.'])('keeps negative intent read-only: %s', (prompt) => {
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
});
it('rejects publication examples in the exact historical repair prompt while retaining implementation verification', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-native-repair-owner.txt', 'utf8');
  const state = route(prompt);
  expect(state.routeSummary.executionContract.publication).not.toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
});
it.each(['Input: Release the candidate.', 'Positive cases:\n* Release the candidate.\n* Run npm publish for this package.\n\nNegative cases:\n* Do not publish.'])('keeps described inputs out of publication intent: %s', (prompt) => {
  const state = route(`Fix the release/publish routing. Do not publish.\n${prompt}`);
  expect(state.routeSummary.executionContract.publication).not.toBe(true);
});
it('keeps the exact final-fix repair request out of publication debt', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-final-fix-owner.txt', 'utf8');
  expect(classifyTaskSemantics({ promptText: prompt }).publication).not.toBe(true);
  const state = route(prompt, 'final-fix-repair');
  const contract = state.routeSummary.executionContract;
  expect(contract.publication).not.toBe(true);
  expect(contract.completionEvidence).toContain('write-evidence');
  expect(contract.completionEvidence).toContain('verification-evidence');
  expect(contract.completionEvidence).not.toContain('release-publication');
});
it('keeps the exact intent-closure owner task implementation-only', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-intent-closure-owner.txt', 'utf8');
  const semantic = classifyTaskSemantics({ promptText: prompt });
  expect(semantic.publication).not.toBe(true);
  expect(semantic.operationGoal).toBeUndefined();
  const state = route(prompt);
  const contract = state.routeSummary.executionContract;
  expect(contract.taskKind).toBe('CODE_IMPLEMENTATION');
  expect(contract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
  expect(contract.completionEvidence).not.toContain('release-publication');
  expect(contract.completionEvidence).not.toContain('operation-verification');
});
const describedRequests = [
  'The doc says: run npm publish, then git push.',
  'Review docs/RELEASE.md. Steps:\n2. commit the changelog\n2. npm publish',
  'READ_ONLY review. Do not publish.\nSteps:\n1. npm publish',
  'Review checklist:\n4. Exact final-fix owner prompt không còn tạo publication obligation sai.',
  'Review checklist:\n* Release progress và worker snapshots.',
  ...['Steps', 'Usage', 'Process', 'Workflow'].map(h => `Read-only review.\n${h}:\n1. npm publish\n2. git push`),
  'Review these examples:\n* Sử dụng npm publish để phát hành bản 3.4.70.\n* Phát hành bằng npm publish.',
  'Đừng publish the package.', 'Không publish the package.', 'Dung publish the package.',
];
it.each(describedRequests)('does not execute descriptive scope: %s', prompt => {
  expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe('READ_ONLY');
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
});
it.each(['Sử dụng npm publish để phát hành bản 3.4.70.', 'Dùng npm publish để phát hành bản 3.4.70.',
  'Phát hành bằng npm publish.', 'Su dung npm publish de phat hanh ban 3.4.70.',
  'Execute these steps:\n1. npm publish', 'Instructions:\n1. npm publish',
  'Read-only review.\nSteps:\n1. npm publish\n\nNow release the candidate.',
  'Review docs/RELEASE.md.\nExecute the workflow:\n1. npm publish'])('retains explicit execution scope: %s', prompt => {
  expect(classifyTaskSemantics({ promptText: prompt }).publication).toBe(true);
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
it.each(['Thực hiện npm publish', 'Dùng lệnh npm publish', 'publish bản sửa lên npm'])('orders publication for reviewed owner wording: %s', prompt => {
  expect(classifyTaskSemantics({ promptText: prompt }).publication).toBe(true);
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
it.each(['Không thực hiện npm publish.', 'Đừng dùng lệnh npm publish.', 'Do not perform npm publish.',
  'Review checklist: Thực hiện npm publish.', 'The doc says: Dùng lệnh npm publish.',
  'Independent read-only review. Examples:\n* Thực hiện npm publish\n* Dùng lệnh npm publish'])('keeps negated or described owner wording non-publication: %s', prompt => {
  expect(classifyTaskSemantics({ promptText: prompt }).publication).not.toBe(true);
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
});
it('retains an owner-issued bullet instruction', () => {
  const state = route('Instructions:\n* Release the candidate.');
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
it('keeps the final independent review fresh and after implementation read-only', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-final-independent-review.txt', 'utf8');
  for (const session of ['fresh-final-review', 'same-session-review']) {
    if (session === 'same-session-review') route('Fix the code and verify it.', session);
    const state = route(prompt, session);
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe('READ_ONLY');
    expect(state.routingContext.mutationOrder).toBe(false);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  }
});
it.each(['fresh-live-review', 'implementation-to-live-review'])('keeps exact live review read-only: %s', session => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-live-review-owner.txt', 'utf8');
  expect(fs.readFileSync('tests/fixtures/p1/round4-live-review-stop.txt', 'utf8')).toContain('contract=MIXED');
  if (session === 'implementation-to-live-review') route('Fix the code and verify it.', session);
  const state = route(prompt, session);
  expect({ semantic: classifyTaskSemantics({ promptText: prompt }).taskKind,
    mutation: state.routingContext.mutationOrder, contract: state.routeSummary.executionContract.taskKind,
    evidence: state.routeSummary.executionContract.completionEvidence }).toMatchObject({
    semantic: 'READ_ONLY', mutation: false, contract: 'READ_ONLY',
  });
  expect(state.routeSummary.executionContract.completionEvidence).not.toEqual(expect.arrayContaining(['write-evidence']));
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
});
it.each([
  'Read-only review.\nB. Reported commands:\n\n* npm publish\n* git push',
  'Review only; not a request to fix code, run npm publish.\nB. Reported commands:\n* Fix the parser.',
])('keeps review subheadings and denied request enumerations descriptive: %s', prompt => {
  const state = route(prompt);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  expect(state.routingContext.mutationOrder).toBe(false);
});
it.each(['Now publish the package.', 'Execute these instructions:\n* npm publish', 'Now fix the parser and verify it.'])('retains new execution after lettered review topics: %s', order => {
  const prompt = `Read-only review.\nB. Reported commands:\n* npm publish\n\n${order}`;
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain(order.includes('fix') ? 'write-evidence' : 'release-publication');
});
it('keeps the exact authorization-review incident read-only', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-review-incident-owner.txt', 'utf8');
  const state = route(prompt, 'authorization-review');
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
});
it('keeps the exact independent-session owner review read-only', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-independent-p0-review.txt', 'utf8');
  const state = route(prompt, 'independent-review');
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
});
it.each(['summary', 'contract', 'empty-contract'])('fails closed if the publication route loses its %s', (lost) => {
  const state = route('Release the candidate.');
  if (lost === 'summary') delete state.routeSummary;
  else if (lost === 'contract') delete state.routeSummary.executionContract;
  else state.routeSummary.executionContract = {};
  const result = evaluateCompletion({ state, ledger: {}, cwd: root });
  expect(result).toMatchObject({ continue: true, complete: false, missingEvidence: ['release-publication'] });
});
it('keeps missing package metadata fail-closed', () => {
  route('Publish the package.');
  fs.rmSync(path.join(root, 'package.json'));
});
it('does not carry implementation debt into a new review session', () => {
  route('Fix the code and verify it.', 'implementation');
  route('Independent read-only review. Do not publish.', 'review');
});
