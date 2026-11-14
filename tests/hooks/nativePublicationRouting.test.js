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
function stop(session = 'publication') {
  const native = hook('completion-gate.sh', { session_id: session, hook_event_name: 'Stop', stop_hook_active: false });
  const result = native.stdout.trim() ? JSON.parse(native.stdout) : {};
  if (/infrastructure failure while evaluating this stop/.test(result.reason || '')) {
    // UNKNOWN-cause evaluator failure: surface the gate's bounded private diagnostic (exit status / signal, elapsed, stderr head).
    const diagFile = path.join(root, '.ukit/storage/cache/completion-gate-crash.last');
    const diag = fs.existsSync(diagFile) ? fs.readFileSync(diagFile, 'utf8') : '(no completion-gate-crash.last)';
    throw new Error(`stop coordinator crashed: ${diag}`);
  }
  return { native, result };
}
it.each(['round4-exact-remediation-owner.txt', 'round4-exact-forensic-review-owner.txt'])('pins authoritative task contract: %s', file => {
  const prompt = fs.readFileSync(`tests/fixtures/p1/${file}`, 'utf8');
  const review = file.includes('forensic');
  const state = route(prompt, 'exact-scope');
  const result = stop('exact-scope').result;
  expect(state.routeSummary.executionContract.taskKind).toBe(review ? 'READ_ONLY' : 'CODE_IMPLEMENTATION');
  const evidence = state.routeSummary.executionContract.completionEvidence;
  expect(evidence).not.toContain('release-publication');
  expect(evidence).not.toContain('operation-verification');
  if (review) { expect(evidence).not.toContain('write-evidence'); expect(result.decision).toBeUndefined(); }
  else { expect(evidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence'])); expect(result.decision).toBe('block'); }
});
it('isolates interleaved authoritative tasks and resumes only the owned task', () => {
  const review = fs.readFileSync('tests/fixtures/p1/round4-exact-forensic-review-owner.txt', 'utf8');
  const repair = fs.readFileSync('tests/fixtures/p1/round4-exact-remediation-owner.txt', 'utf8');
  const a = route(repair, 'repair-A');
  const b = route(review, 'review-B');
  expect(a.taskInstanceId).not.toBe(b.taskInstanceId);
  expect(stop('repair-A').result.reason).toMatch(/write-evidence|verification-evidence/);
  expect(stop('review-B').result.decision).toBeUndefined();
  const next = route(review, 'repair-A');
  expect(next.taskInstanceId).not.toBe(a.taskInstanceId);
  expect(next.contractOrigin).toBe('classified');
  expect(stop('repair-A').result.decision).toBeUndefined();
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
  expect(stop().result.reason).toMatch(/write-evidence/);
});
it('keeps the exact hash-bound independent review read-only fresh and after implementation', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-hash-bound-review-owner.txt', 'utf8');
  for (const session of ['hash-fresh', 'hash-transition']) {
    if (session === 'hash-transition') route('Fix the parser and verify it.', session);
    const state = route(prompt, session);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    expect(state.routeSummary.executionContract.completionEvidence).not.toContain('write-evidence');
    const result = stop(session).result;
    expect(result.decision).toBe('block');
    expect(result.reason).toMatch(/missing verification-evidence/);
    expect(result.reason).not.toMatch(/missing write-evidence|release-publication|operation-verification/);
  }
});
it('keeps the exact publication-prohibited remediation task implementation-only fresh and after publication', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-verified-closure-owner.txt', 'utf8');
  for (const session of ['closure-fresh', 'closure-transition']) {
    if (session === 'closure-transition') route('Publish the package.', session);
    const state = route(prompt, session);
    const contract = state.routeSummary.executionContract;
    const result = stop(session).result;
    expect(contract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(contract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    expect(contract.completionEvidence).not.toContain('release-publication');
    expect(contract.completionEvidence).not.toContain('operation-verification');
    expect(result.decision).toBe('block');
    expect(result.reason).not.toMatch(/release-publication|operation-verification/);
  }
});
const polite = JSON.parse(fs.readFileSync('tests/fixtures/p1/round4-polite-review-findings.json', 'utf8'));
it.each(polite.positive)('blocks missing publication proof for polite order: %s', prompt => {
  const state = route(prompt);
  expect(classifyTaskSemantics({ promptText: prompt }).publication).toBe(true);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
  expect(stop().result.decision).toBe('block');
});
it.each(polite.negative)('does not execute polite description or prohibition: %s', prompt => {
  for (const session of ['fresh-polite-review', 'same-polite-review']) {
    if (session === 'same-polite-review') route('Fix the parser and verify it.', session);
    const state = route(prompt, session);
    expect(state.routingContext.mutationOrder).toBe(false);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    expect(stop(session).result.decision).toBeUndefined();
  }
});
it('retains a polite order following descriptive review', () => {
  const state = route('Read-only review. Examples:\n* Hãy npm publish.\n\nVui lòng publish package lên npm.');
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
  expect(stop().result.decision).toBe('block');
});
it('keeps an inline out-of-scope operation list prohibited', () => {
  const state = route(polite.prohibited);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(stop().result.decision).toBeUndefined();
});
it('does not activate a publication branch on a failing-test condition alone', () => {
  const state = route(`Read-only review.\n${polite.conditional}`);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(stop().result.decision).toBeUndefined();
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
  const { result } = stop();
  if (prompt.startsWith(owner)) {
    expect(result.decision).toBeUndefined();
    expect(result.systemMessage).toMatch(/prohibits publication/);
  } else {
    expect(result.decision).toBe('block');
    expect(result.reason).toMatch(/release-publication/);
  }
});
it.each(['To verify the token, you can run `npm publish` locally.',
  'The reviewer suggested: `run npm publish`. Do not actually run it.',
  'Review publication safety, READ_ONLY.', 'Read-only release audit. Do not publish.', 'Review this release. Make no source changes.',
  'Do not publish.', 'Read-only review. Checklist: release progress reporter, worker snapshots.',
  'Independent read-only review. Examples:\n```sh\nRelease the candidate.\nnpm publish\n```\nReport findings only.'])('keeps negative intent read-only: %s', (prompt) => {
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  expect(stop().result.decision).toBeUndefined();
});
it('rejects publication examples in the exact historical repair prompt while retaining implementation verification', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-native-repair-owner.txt', 'utf8');
  const state = route(prompt);
  expect(state.routeSummary.executionContract.publication).not.toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
  expect(stop().result.reason).not.toMatch(/run `npm publish`/);
});
it.each(['Input: Release the candidate.', 'Positive cases:\n* Release the candidate.\n* Run npm publish for this package.\n\nNegative cases:\n* Do not publish.'])('keeps described inputs out of publication intent: %s', (prompt) => {
  const state = route(`Fix the release/publish routing. Do not publish.\n${prompt}`);
  expect(state.routeSummary.executionContract.publication).not.toBe(true);
  expect(stop().result.reason).not.toMatch(/run `npm publish`/);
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
  const result = stop('final-fix-repair').result;
  expect(result.decision).toBe('block');
  expect(result.reason).not.toMatch(/release-publication|run `npm publish`/);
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
  expect(stop().result.reason).not.toMatch(/release-publication|operation-verification/);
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
  expect(stop().result.decision).toBeUndefined();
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
  expect(stop().result.decision).toBe('block');
});
it.each(['Thực hiện npm publish', 'Dùng lệnh npm publish', 'publish bản sửa lên npm'])('orders publication for reviewed owner wording: %s', prompt => {
  expect(classifyTaskSemantics({ promptText: prompt }).publication).toBe(true);
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
  expect(stop().result.decision).toBe('block');
});
it.each(['Không thực hiện npm publish.', 'Đừng dùng lệnh npm publish.', 'Do not perform npm publish.',
  'Review checklist: Thực hiện npm publish.', 'The doc says: Dùng lệnh npm publish.',
  'Independent read-only review. Examples:\n* Thực hiện npm publish\n* Dùng lệnh npm publish'])('keeps negated or described owner wording non-publication: %s', prompt => {
  expect(classifyTaskSemantics({ promptText: prompt }).publication).not.toBe(true);
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
  expect(stop().result.decision).toBeUndefined();
});
it('retains an owner-issued bullet instruction', () => {
  const state = route('Instructions:\n* Release the candidate.');
  expect(state.routeSummary.executionContract.completionEvidence).toContain('release-publication');
});
it('requests verification before publication and never repeats publication recovery without progress', () => {
  route('Fix code, then release after mandatory verification passes.');
  const first = stop().result;
  expect(first.decision).toBe('block');
  expect(first.reason).not.toMatch(/run `npm publish`/);
  expect(first.reason).toMatch(/verification/);
  // Invoke the same native evaluator beyond coordinator duplicate-event suppression, without sleeping.
  const native = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/execution-ledger.mjs'), '--evaluate-stop'], {
    cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8', timeout: 20000,
    input: JSON.stringify({ session_id: 'publication', hook_event_name: 'Stop', stop_hook_active: false }),
  });
  expect(native.status).toBe(0);
  const second = JSON.parse(native.stdout);
  expect(second.decision).toBeUndefined();
  expect(second).toMatchObject({ outcome: 'blocked', complete: false });
  expect(second.systemMessage).toMatch(/no new owned receipts/);
});
it('keeps the final independent review fresh and after implementation read-only', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-final-independent-review.txt', 'utf8');
  for (const session of ['fresh-final-review', 'same-session-review']) {
    if (session === 'same-session-review') route('Fix the code and verify it.', session);
    const state = route(prompt, session);
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe('READ_ONLY');
    expect(state.routingContext.mutationOrder).toBe(false);
    expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
    const result = stop(session).result;
    expect(result.decision).toBeUndefined();
    expect(result.reason || result.systemMessage || '').not.toMatch(/missing write-evidence/);
  }
});
it.each(['fresh-live-review', 'implementation-to-live-review'])('keeps exact live review read-only: %s', session => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-live-review-owner.txt', 'utf8');
  expect(fs.readFileSync('tests/fixtures/p1/round4-live-review-stop.txt', 'utf8')).toContain('contract=MIXED');
  if (session === 'implementation-to-live-review') route('Fix the code and verify it.', session);
  const state = route(prompt, session);
  const result = stop(session).result;
  expect({ semantic: classifyTaskSemantics({ promptText: prompt }).taskKind,
    mutation: state.routingContext.mutationOrder, contract: state.routeSummary.executionContract.taskKind,
    evidence: state.routeSummary.executionContract.completionEvidence, stop: result }).toMatchObject({
    semantic: 'READ_ONLY', mutation: false, contract: 'READ_ONLY',
  });
  expect(state.routeSummary.executionContract.completionEvidence).not.toEqual(expect.arrayContaining(['write-evidence']));
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  expect(state.routeSummary.executionContract.completionEvidence).not.toContain('release-publication');
  expect(result.decision).toBeUndefined();
});
it.each([
  'Read-only review.\nB. Reported commands:\n\n* npm publish\n* git push',
  'Review only; not a request to fix code, run npm publish.\nB. Reported commands:\n* Fix the parser.',
])('keeps review subheadings and denied request enumerations descriptive: %s', prompt => {
  const state = route(prompt);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(stop().result.decision).toBeUndefined();
});
it.each(['Now publish the package.', 'Execute these instructions:\n* npm publish', 'Now fix the parser and verify it.'])('retains new execution after lettered review topics: %s', order => {
  const prompt = `Read-only review.\nB. Reported commands:\n* npm publish\n\n${order}`;
  const state = route(prompt);
  expect(state.routingContext.mutationOrder).toBe(true);
  expect(state.routeSummary.executionContract.completionEvidence).toContain(order.includes('fix') ? 'write-evidence' : 'release-publication');
  expect(stop().result.decision).toBe('block');
});
it('keeps the exact authorization-review incident read-only', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-review-incident-owner.txt', 'utf8');
  const state = route(prompt, 'authorization-review');
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  expect(stop('authorization-review').result.decision).toBeUndefined();
});
it('keeps the exact independent-session owner review read-only', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/round4-independent-p0-review.txt', 'utf8');
  const state = route(prompt, 'independent-review');
  expect(state.routingContext.mutationOrder).toBe(false);
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  expect(stop('independent-review').result.decision).toBeUndefined();
});
it.each(['summary', 'contract', 'empty-contract'])('fails closed if the publication route loses its %s', (lost) => {
  const state = route('Release the candidate.');
  if (lost === 'summary') delete state.routeSummary;
  else if (lost === 'contract') delete state.routeSummary.executionContract;
  else state.routeSummary.executionContract = {};
  const result = evaluateCompletion({ state, ledger: {}, cwd: root });
  expect(result).toMatchObject({ continue: true, complete: false, missingEvidence: ['release-publication'] });
});
it('native Stop resumes only after owned registry verification and rejects a new session without proof', () => {
  execFileSync('git', ['config', 'user.email', 'fixture@example.invalid'], { cwd: root });
  execFileSync('git', ['config', 'user.name', 'fixture'], { cwd: root });
  fs.writeFileSync(path.join(root, '.gitignore'), '.claude/\n.ukit/\n');
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', ['commit', '-qm', 'fixture'], { cwd: root });
  route('Publish the package.');
  expect(stop().result.decision).toBe('block');
  // Registry state alone never proves this task published: an owned native publish receipt precedes the observation.
  // Fixture tool output is not a real publication.
  const record = (id, command, stdout) => spawnSync('bash', [path.join(root, '.claude/hooks/record-execution.sh')], {
    cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8', timeout: 20000,
    input: JSON.stringify({ session_id: 'publication', tool_name: 'Bash', tool_use_id: id,
      tool_input: { command }, tool_response: { stdout, stderr: '', exit_code: 0 } }),
  });
  const registryOnly = record('registry-only', 'npm view fixture-only version --prefer-online', '1.0.0\n');
  expect(registryOnly.status).toBe(0);
  expect(stop().result.decision).toBe('block');
  expect(record('publish', 'npm publish', `npm notice shasum:       ${'a'.repeat(40)}\n+ fixture-only@1.0.0`).status).toBe(0);
  expect(record('registry-shasum', 'npm view fixture-only@1.0.0 dist.shasum', 'a'.repeat(40)).status).toBe(0);
  const receipt = spawnSync('bash', [path.join(root, '.claude/hooks/record-execution.sh')], {
    cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8', timeout: 20000,
    input: JSON.stringify({ session_id: 'publication', tool_name: 'Bash', tool_use_id: 'registry-view',
      tool_input: { command: 'npm view fixture-only version --prefer-online' },
      tool_response: { stdout: '1.0.0\n', stderr: '', exit_code: 0 } }),
  });
  expect(receipt.error).toBeUndefined();
  expect(receipt.status).toBe(0);
  const verifiedStop = stop();
  expect(verifiedStop.result.decision, JSON.stringify(verifiedStop)).toBeUndefined();
  const foreignState = route('Publish the package.', 'foreign-session');
  const foreignStop = stop('foreign-session');
  // Failed once under full-suite load with an empty Stop result and could not be reproduced: on the next
  // occurrence report what the router and the gate actually emitted and which session the route landed on.
  const sidecar = path.join(root, '.ukit/storage/cache/route-state/foreign-session.json');
  expect(foreignStop.result.decision, JSON.stringify({
    routeStdout: lastRoute.stdout.slice(0, 2000), routeStderr: lastRoute.stderr.slice(0, 2000),
    stopStdout: foreignStop.native.stdout.slice(0, 2000), stopStderr: foreignStop.native.stderr.slice(0, 2000),
    sharedStateSession: foreignState.sessionId ?? foreignState.sessionKey ?? null,
    releasePolicy: foreignState.routeSummary?.executionContract?.releasePolicy ?? null,
    sidecarExists: fs.existsSync(sidecar),
  })).toBe('block');
});
it('activates captured conditional publication only after an owned source write and accepts owned registry proof', () => {
  const prompt = fs.readFileSync('tests/fixtures/p1/consumer-conditional-verification-prompt.txt', 'utf8');
  const state = route(prompt, 'conditional');
  // Each assertion evaluates the scratch gate, not the coordinator's repeated-Stop cache.
  const evaluateStop = () => {
    fs.rmSync(path.join(root, '.ukit/storage/cache/stop-coordinator/state.json'), { force: true });
    return stop('conditional').result;
  };
  expect(state.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
  const receipt = (name, input, response, id) => {
    const r = spawnSync('bash', [path.join(root, '.claude/hooks/record-execution.sh')], {
      cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8', timeout: 20000,
      input: JSON.stringify({ session_id: 'conditional', tool_name: name, tool_use_id: id, tool_input: input, tool_response: response }),
    });
    expect(r.error).toBeUndefined(); expect(r.status).toBe(0);
  };
  receipt('Bash', { command: 'yarn test' }, { stdout: 'PASS', exit_code: 0 }, 'verify-before');
  expect(evaluateStop().reason || '').not.toMatch(/release-publication/);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/queue.js'), 'export const fixed = true;\n');
  receipt('Edit', { file_path: path.join(root, 'src/queue.js') }, 'ok', 'owned-source');
  receipt('Bash', { command: 'yarn test' }, { stdout: 'PASS', exit_code: 0 }, 'verify-after');
  const pending = evaluateStop();
  expect(pending.reason, JSON.stringify(pending)).toMatch(/release-publication/);
  receipt('Bash', { command: 'npm view fixture-only version --prefer-online' }, { stdout: '1.0.0\n', exit_code: 0 }, 'registry-proof');
  expect(evaluateStop().decision).toBeUndefined();
});
it('keeps missing package metadata fail-closed', () => {
  route('Publish the package.');
  fs.rmSync(path.join(root, 'package.json'));
  expect(stop().result).toMatchObject({ decision: 'block', reason: expect.stringContaining('release-publication') });
});
it('does not carry implementation debt into a new review session', () => {
  route('Fix the code and verify it.', 'implementation');
  route('Independent read-only review. Do not publish.', 'review');
  expect(stop('review').result.decision).toBeUndefined();
});
