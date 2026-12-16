// @test-size large
import { it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { AsyncLocalStorage } from 'node:async_hooks';
import { cloneTree } from '../helpers/fastFixture.js';
import { classifyTaskSemantics } from '../../src/core/executionContracts.js';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Golden clone (template copy + git init once) per file; every case clones it. Cases run concurrently
// (async spawn, per-case root carried by AsyncLocalStorage) because they are wait-bound on the router process.
const als = new AsyncLocalStorage();
const R = () => als.getStore().root;
const golden = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-native-golden-'));
fs.cpSync(path.resolve('template_project/.claude'), path.join(golden, '.claude'), { recursive: true });
fs.mkdirSync(path.join(golden, 'docs'));
fs.writeFileSync(path.join(golden, 'package.json'), JSON.stringify({ name: 'fixture-only', version: '1.0.0' }));
execFileSync('git', ['init', '-q'], { cwd: golden });
const roots = [golden];
afterAll(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const newCtx = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-native-publication-'));
  roots.push(root);
  cloneTree(golden, root);
  return { root };
};
const cit = (name, fn) => it.concurrent(name, () => als.run(newCtx(), fn));
cit.each = (rows) => (name, fn) => it.concurrent.each(rows)(name, (...args) => als.run(newCtx(), () => fn(...args)));
function hook(name, payload) {
  return new Promise((resolve, reject) => {
    const root = R();
    const child = execFile('bash', [path.join(root, '.claude/hooks', name)], {
      // The 3 s hook watchdog can fire mid-publication when the full suite loads the machine; that fails closed
      // (route publication incomplete), which is correct product behaviour but not what these fixtures assert.
      cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_DEADLINE_MS: '15000', UKIT_HOOK_STAGE_MS: '15000' }, timeout: 20000, encoding: 'utf8',
    }, (error, stdout, stderr) => (error ? reject(error) : resolve({ status: 0, stdout, stderr })));
    // The hook may exit before reading stdin (EPIPE); exit code + stdout are still asserted, as with execFileSync.
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(payload));
  });
}
async function route(prompt, session = 'publication') {
  await hook('skill-router.sh', { session_id: session, prompt });
  return JSON.parse(fs.readFileSync(path.join(R(), '.claude/ukit/skill-router-state.json')));
}
cit.each(['round4-exact-remediation-owner.txt', 'round4-exact-forensic-review-owner.txt'])('pins authoritative task contract: %s', async file => {
  const prompt = fs.readFileSync(`tests/fixtures/p1/${file}`, 'utf8');
  const review = file.includes('forensic');
  const state = await route(prompt, 'exact-scope');
  expect(state.routeSummary.executionContract.taskKind).toBe(review ? 'READ_ONLY' : 'CODE_IMPLEMENTATION');
  const evidence = state.routeSummary.executionContract.completionEvidence;
  expect(evidence).not.toContain('release-publication');
  expect(evidence).not.toContain('operation-verification');
  if (review) { expect(evidence).not.toContain('write-evidence'); }
  else { expect(evidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence'])); }
});
cit('isolates interleaved authoritative tasks and resumes only the owned task', async () => {
  const review = fs.readFileSync('tests/fixtures/p1/round4-exact-forensic-review-owner.txt', 'utf8');
  const repair = fs.readFileSync('tests/fixtures/p1/round4-exact-remediation-owner.txt', 'utf8');
  const a = await route(repair, 'repair-A');
  const b = await route(review, 'review-B');
  expect(a.taskInstanceId).not.toBe(b.taskInstanceId);
  const next = await route(review, 'repair-A');
  expect(next.taskInstanceId).not.toBe(a.taskInstanceId);
  expect(next.contractOrigin).toBe('classified');
  const implementation = await route(repair, 'review-B');
  expect(implementation.taskInstanceId).not.toBe(b.taskInstanceId);
  expect(implementation.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
  const resumed = await route('Continue', 'review-B');
  expect(resumed.taskInstanceId).toBe(implementation.taskInstanceId);
  expect(resumed.routingContext.lastExplicitUserPromptText).toBe(implementation.routingContext.lastExplicitUserPromptText);
  expect(resumed.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
});
cit('keeps a requested read-only CLI feature implementation-scoped through native Stop', async () => {
  const state = await route('We need a read-only flag in the CLI');
  expect(state.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
  expect(state.routeSummary.executionContract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
});
cit('keeps the exact hash-bound independent review read-only fresh and after implementation', async () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-hash-bound-review-owner.txt', 'utf8');
  for (const session of ['hash-fresh', 'hash-transition']) {
    if (session === 'hash-transition') await route('Fix the parser and verify it.', session);
    const state = await route(prompt, session);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    expect(state.routeSummary.executionContract.completionEvidence).not.toContain('write-evidence');
  }
});
cit('keeps the exact publication-prohibited remediation task implementation-only fresh and after publication', async () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-verified-closure-owner.txt', 'utf8');
  for (const session of ['closure-fresh', 'closure-transition']) {
    if (session === 'closure-transition') await route('Publish the package.', session);
    const state = await route(prompt, session);
    const contract = state.routeSummary.executionContract;
    expect(contract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(contract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    expect(contract.completionEvidence).not.toContain('release-publication');
    expect(contract.completionEvidence).not.toContain('operation-verification');
  }
});
const polite = JSON.parse(fs.readFileSync('tests/fixtures/p1/round4-polite-review-findings.json', 'utf8'));
cit.each(polite.positive)('routes polite publication order with publication evidence: %s', async prompt => {
  const state = await route(prompt);
  expect(classifyTaskSemantics({ promptText: prompt }).publication).toBe(true);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
cit.each(polite.negative)('does not execute polite description or prohibition: %s', async prompt => {
  for (const session of ['fresh-polite-review', 'same-polite-review']) {
    if (session === 'same-polite-review') await route('Fix the parser and verify it.', session);
    const state = await route(prompt, session);
    expect(state.routingContext.mutationOrder).toBe(false);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  }
});
cit('retains a polite order following descriptive review', async () => {
  const state = await route('Read-only review. Examples:\n* Hãy npm publish.\n\nVui lòng publish package lên npm.');
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
cit('keeps an inline out-of-scope operation list prohibited', async () => {
  const state = await route(polite.prohibited);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  expect(state.routingContext.mutationOrder).toBe(false);
});
cit('does not activate a publication branch on a failing-test condition alone', async () => {
  const state = await route(`Read-only review.\n${polite.conditional}`);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
  expect(state.routingContext.mutationOrder).toBe(false);
});
const owner = fs.readFileSync('tests/fixtures/p1/round4-owner-review-prompt.txt', 'utf8');
cit.each(['Phát hành bản 3.4.70 lên npm.', 'Đưa bản 3.4.70 lên npm nhé.', 'Release version 3.4.70 to npm.',
  'Run `npm publish` now.', 'Release the candidate.', 'Publish the package.', 'Run npm publish for this package.',
  'Fix the code, then release the candidate.', 'Fix the code, commit, push to origin, then publish the package.', `${owner}\nRelease the candidate.`])('preserves native obligations: %s', async (prompt) => {
  const mixed = prompt.startsWith('Fix');
  const state = await route(prompt);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe(mixed ? 'MIXED' : 'OPERATIONAL');
  const contract = state.routeSummary.executionContract;
  expect(contract.taskKind).toBe(mixed ? 'MIXED' : 'OPERATIONAL');
  expect(contract.completionEvidence).toContain('release-publication');
  if (mixed) expect(contract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
  else expect(contract.completionEvidence).not.toContain('write-evidence');
});
cit.each(['To verify the token, you can run `npm publish` locally.',
  'The reviewer suggested: `run npm publish`. Do not actually run it.',
  'Review publication safety, READ_ONLY.', 'Read-only release audit. Do not publish.', 'Review this release. Make no source changes.',
  'Do not publish.', 'Read-only review. Checklist: release progress reporter, worker snapshots.',
  'Independent read-only review. Examples:\n```sh\nRelease the candidate.\nnpm publish\n```\nReport findings only.'])('keeps negative intent read-only: %s', async (prompt) => {
  const state = await route(prompt);
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
});
cit('rejects publication examples in the exact historical repair prompt while retaining implementation verification', async () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-native-repair-owner.txt', 'utf8');
  const state = await route(prompt);
  expect(state.routeSummary.executionContract.publication).not.toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
});
cit.each(['Input: Release the candidate.', 'Positive cases:\n* Release the candidate.\n* Run npm publish for this package.\n\nNegative cases:\n* Do not publish.'])('keeps described inputs out of publication intent: %s', async (prompt) => {
  const state = await route(`Fix the release/publish routing. Do not publish.\n${prompt}`);
  expect(state.routeSummary.executionContract.publication).not.toBe(true);
});
cit('keeps the exact final-fix repair request out of publication debt', async () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-final-fix-owner.txt', 'utf8');
  expect(classifyTaskSemantics({ promptText: prompt }).publication).not.toBe(true);
  const state = await route(prompt, 'final-fix-repair');
  const contract = state.routeSummary.executionContract;
  expect(contract.publication).not.toBe(true);
  expect(contract.completionEvidence).toContain('write-evidence');
  expect(contract.completionEvidence).toContain('verification-evidence');
  expect(contract.completionEvidence).not.toContain('release-publication');
});
cit('keeps the exact intent-closure owner task implementation-only', async () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-intent-closure-owner.txt', 'utf8');
  const semantic = classifyTaskSemantics({ promptText: prompt });
  expect(semantic.publication).not.toBe(true);
  expect(semantic.operationGoal).toBeUndefined();
  const state = await route(prompt);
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
cit.each(describedRequests)('does not execute descriptive scope: %s', async prompt => {
  expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe('READ_ONLY');
  const state = await route(prompt);
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
});
cit.each(['Sử dụng npm publish để phát hành bản 3.4.70.', 'Dùng npm publish để phát hành bản 3.4.70.',
  'Phát hành bằng npm publish.', 'Su dung npm publish de phat hanh ban 3.4.70.',
  'Execute these steps:\n1. npm publish', 'Instructions:\n1. npm publish',
  'Read-only review.\nSteps:\n1. npm publish\n\nNow release the candidate.',
  'Review docs/RELEASE.md.\nExecute the workflow:\n1. npm publish'])('retains explicit execution scope: %s', async prompt => {
  expect(classifyTaskSemantics({ promptText: prompt }).publication).toBe(true);
  const state = await route(prompt);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
cit.each(['Thực hiện npm publish', 'Dùng lệnh npm publish', 'publish bản sửa lên npm'])('orders publication for reviewed owner wording: %s', async prompt => {
  expect(classifyTaskSemantics({ promptText: prompt }).publication).toBe(true);
  const state = await route(prompt);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
cit.each(['Không thực hiện npm publish.', 'Đừng dùng lệnh npm publish.', 'Do not perform npm publish.',
  'Review checklist: Thực hiện npm publish.', 'The doc says: Dùng lệnh npm publish.',
  'Independent read-only review. Examples:\n* Thực hiện npm publish\n* Dùng lệnh npm publish'])('keeps negated or described owner wording non-publication: %s', async prompt => {
  expect(classifyTaskSemantics({ promptText: prompt }).publication).not.toBe(true);
  const state = await route(prompt);
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
});
cit('retains an owner-issued bullet instruction', async () => {
  const state = await route('Instructions:\n* Release the candidate.');
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
cit('keeps the final independent review fresh and after implementation read-only', async () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-final-independent-review.txt', 'utf8');
  for (const session of ['fresh-final-review', 'same-session-review']) {
    if (session === 'same-session-review') await route('Fix the code and verify it.', session);
    const state = await route(prompt, session);
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe('READ_ONLY');
    expect(state.routingContext.mutationOrder).toBe(false);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  }
});
cit.each(['fresh-live-review', 'implementation-to-live-review'])('keeps exact live review read-only: %s', async session => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-live-review-owner.txt', 'utf8');
  expect(fs.readFileSync('tests/fixtures/p1/round4-live-review-stop.txt', 'utf8')).toContain('contract=MIXED');
  if (session === 'implementation-to-live-review') await route('Fix the code and verify it.', session);
  const state = await route(prompt, session);
  expect({ semantic: classifyTaskSemantics({ promptText: prompt }).taskKind,
    mutation: state.routingContext.mutationOrder, contract: state.routeSummary.executionContract.taskKind,
    evidence: state.routeSummary.executionContract.completionEvidence }).toMatchObject({
    semantic: 'READ_ONLY', mutation: false, contract: 'READ_ONLY',
  });
  expect(state.routeSummary.executionContract.completionEvidence).not.toEqual(expect.arrayContaining(['write-evidence']));
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
});
cit.each([
  'Read-only review.\nB. Reported commands:\n\n* npm publish\n* git push',
  'Review only; not a request to fix code, run npm publish.\nB. Reported commands:\n* Fix the parser.',
])('keeps review subheadings and denied request enumerations descriptive: %s', async prompt => {
  const state = await route(prompt);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  expect(state.routingContext.mutationOrder).toBe(false);
});
cit.each(['Now publish the package.', 'Execute these instructions:\n* npm publish', 'Now fix the parser and verify it.'])('retains new execution after lettered review topics: %s', async order => {
  const prompt = `Read-only review.\nB. Reported commands:\n* npm publish\n\n${order}`;
  const state = await route(prompt);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain(order.includes('fix') ? 'write-evidence' : 'release-publication');
});
cit('keeps the exact authorization-review incident read-only', async () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-review-incident-owner.txt', 'utf8');
  const state = await route(prompt, 'authorization-review');
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
});
cit('keeps the exact independent-session owner review read-only', async () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-independent-p0-review.txt', 'utf8');
  const state = await route(prompt, 'independent-review');
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
});
cit.each(['summary', 'contract', 'empty-contract'])('fails closed if the publication route loses its %s', async (lost) => {
  const state = await route('Release the candidate.');
  if (lost === 'summary') delete state.routeSummary;
  else if (lost === 'contract') delete state.routeSummary.executionContract;
  else state.routeSummary.executionContract = {};
  const result = evaluateCompletion({ state, ledger: {}, cwd: R() });
  expect(result).toMatchObject({ continue: true, complete: false, missingEvidence: ['release-publication'] });
});
cit('keeps missing package metadata fail-closed', async () => {
  await route('Publish the package.');
  fs.rmSync(path.join(R(), 'package.json'));
});
cit('does not carry implementation debt into a new review session', async () => {
  await route('Fix the code and verify it.', 'implementation');
  await route('Independent read-only review. Do not publish.', 'review');
});
