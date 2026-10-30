import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyTaskSemantics } from '../../src/core/executionContracts.js';
import { makeGitRepo } from '../fixtures/gitRepo.js';
import { analyzeTaskIntent, applyTaskSemantics, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const explicitPredicatePrompt = 'Verify the candidate. If yarn test passes, publish to npm.';

describe('publication readiness is not an unconditional prohibition', () => {
  it.each([
    'Do not publish while the new regression is RED. If source fixes are fully approved, release the next version.',
    'Publication must not occur before verified source remediation and candidate-bound owner authorization.',
  ])('keeps a prerequisite distinct from a prohibition: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(false);
  });
  it.each(['Do not publish the package.', 'Do not publish while testing, and never publish this package.'])('retains an explicit unconditional prohibition: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(true);
  });
});

async function predicateFixture(command = 'yarn test', ...statuses) {
  const exitCode = statuses.length ? statuses[0] : 0;
  const repo = makeGitRepo('ukit-owned-predicate-');
  repo.commitFile('src/a.js', 'export default 1;\n', 'candidate');
  const semantic = analyzeTaskIntent({ promptText: explicitPredicatePrompt }).semantic;
  const state = { sessionId: 'owned-predicate', taskInstanceId: 'predicate-task', requestKey: 'predicate-request',
    routingContext: { lastExplicitUserPromptText: explicitPredicatePrompt },
    routeSummary: { executionContract: applyTaskSemantics({}, semantic) } };
  fs.mkdirSync(path.join(repo.root, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(path.join(repo.root, '.claude/ukit/skill-router-state.json'), JSON.stringify(state));
  await recordExecutionReceipt({ projectRoot: repo.root, harness: 'claude-code', payload: {
    session_id: state.sessionId, tool_name: 'Bash', tool_input: { command },
    tool_response: { ...(exitCode === undefined ? {} : { exit_code: exitCode }), stdout: 'native fixture result' },
  } });
  const ledger = await readExecutionLedger(repo.root, { session_id: state.sessionId });
  return { repo, state, ledger };
}

 describe('explicit owned command predicates', () => {
  it('activates publication debt after the exact native predicate passes without granting authorization', async () => {
    const { repo, state, ledger } = await predicateFixture();
    try {
      const result = evaluateCompletion({ state, ledger, cwd: repo.root });
      expect(result.complete).not.toBe(true);
      expect(result.missingEvidence).toContain('release-publication');
      expect(result.missingEvidence).not.toContain('conditional-predicate');
      expect(state.routeSummary.executionContract.conditionalObligations[0].authorization).toBe('not-evaluated');
    } finally { repo.cleanup(); }
  });
  it('the ephemeral projection never mutates or re-keys the authoritative owner prompt', async () => {
    const { repo, state, ledger } = await predicateFixture();
    try {
      const snapshot = JSON.stringify(state);
      const key = evidencePromptKey(state);
      // Continuation budget is bound to the ORIGINAL prompt identity: a projected prompt must not reset it.
      const spent = { ...ledger, promptKey: key, continuationCount: 6, notified: true, continuationRequestKey: 'older-router-key' };
      const result = evaluateCompletion({ state: { ...state, requestKey: 'rekeyed-by-router' }, ledger: spent, cwd: repo.root });
      expect(result.capped).toBe(true);
      expect(result.missingEvidence).toContain('release-publication');
      expect(JSON.stringify(state)).toBe(snapshot);
      expect(state.routingContext.lastExplicitUserPromptText).toBe(explicitPredicatePrompt);
      expect(state.routingContext.ephemeralProjection).toBeUndefined();
      expect(evidencePromptKey(state)).toBe(key);
    } finally { repo.cleanup(); }
  });
  it('an untaken branch (exact predicate failed) carries no publication debt and grants no authorization', async () => {
    const { repo, state, ledger } = await predicateFixture('yarn test', 1);
    try {
      const result = evaluateCompletion({ state, ledger, cwd: repo.root });
      expect(result.missingEvidence || []).not.toContain('release-publication');
      expect(result.missingEvidence || []).not.toContain('conditional-predicate');
      expect(state.routeSummary.executionContract.conditionalObligations[0].authorization).toBe('not-evaluated');
    } finally { repo.cleanup(); }
  });
  it('a non-explicit predicate stays unresolved even with a passing generic verification receipt', async () => {
    const { repo, state, ledger } = await predicateFixture('yarn test');
    try {
      const vague = 'Verify the candidate. If the full verifier passes, publish to npm.';
      state.routingContext.lastExplicitUserPromptText = vague;
      state.routeSummary.executionContract = applyTaskSemantics({}, analyzeTaskIntent({ promptText: vague }).semantic);
      expect(evaluateCompletion({ state, ledger, cwd: repo.root }).missingEvidence).toEqual(['conditional-predicate']);
    } finally { repo.cleanup(); }
  });
  it.each([
    ['unrelated command', 'yarn test:unit', 0],
    ['masked command', 'yarn test | tail -1', 0],
    ['missing native status', 'yarn test', undefined],
  ])('does not resolve from %s', async (_name, command, exitCode) => {
    const { repo, state, ledger } = await predicateFixture(command, exitCode);
    try { expect(evaluateCompletion({ state, ledger, cwd: repo.root }).missingEvidence).toContain('conditional-predicate'); }
    finally { repo.cleanup(); }
  });
  it('a workspace without Git can never prove predicate currency', async () => {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-nogit-predicate-'));
    try {
      const semantic = analyzeTaskIntent({ promptText: explicitPredicatePrompt }).semantic;
      const state = { sessionId: 'owned-predicate', taskInstanceId: 'predicate-task', requestKey: 'predicate-request',
        routingContext: { lastExplicitUserPromptText: explicitPredicatePrompt },
        routeSummary: { executionContract: applyTaskSemantics({}, semantic) } };
      fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
      fs.writeFileSync(path.join(root, 'a.js'), 'x');
      fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(state));
      await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { session_id: state.sessionId, tool_name: 'Bash',
        tool_input: { command: 'yarn test' }, tool_response: { exit_code: 0, stdout: 'native fixture result' } } });
      const ledger = await readExecutionLedger(root, { session_id: state.sessionId });
      const result = evaluateCompletion({ state, ledger, cwd: root });
      expect(result.missingEvidence).toContain('conditional-predicate');
      expect(result.missingEvidence).not.toContain('release-publication');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it('a gitignored build artifact is outside workspace currency by design, but tracked and untracked sources are inside it', async () => {
    const { repo, state, ledger } = await predicateFixture();
    try {
      fs.writeFileSync(path.join(repo.root, '.gitignore'), 'dist/\n');
      repo.git(['add', '.gitignore']); repo.git(['commit', '-q', '-m', 'ignore dist']);
      // .gitignore itself moved HEAD after the receipt, so re-record the predicate at the new HEAD.
      await recordExecutionReceipt({ projectRoot: repo.root, harness: 'claude-code', payload: { session_id: state.sessionId, tool_name: 'Bash',
        tool_input: { command: 'yarn test' }, tool_response: { exit_code: 0, stdout: 'native fixture result' } } });
      const fresh = await readExecutionLedger(repo.root, { session_id: state.sessionId });
      fs.mkdirSync(path.join(repo.root, 'dist'));
      fs.writeFileSync(path.join(repo.root, 'dist/out.js'), 'generated');
      expect(evaluateCompletion({ state, ledger: fresh, cwd: repo.root }).missingEvidence).not.toContain('conditional-predicate');
      fs.writeFileSync(path.join(repo.root, 'new-source.js'), 'x');
      expect(evaluateCompletion({ state, ledger: fresh, cwd: repo.root }).missingEvidence).toContain('conditional-predicate');
    } finally { repo.cleanup(); }
  });
  it.each(['task', 'session', 'tracked', 'untracked'])('rejects %s currency or ownership drift', async (drift) => {
    const { repo, state, ledger } = await predicateFixture();
    try {
      if (drift === 'task') state.taskInstanceId = 'foreign-task';
      if (drift === 'session') state.sessionId = 'foreign-session';
      if (drift === 'tracked') fs.writeFileSync(path.join(repo.root, 'src/a.js'), 'changed');
      if (drift === 'untracked') fs.writeFileSync(path.join(repo.root, 'new.js'), 'changed');
      expect(evaluateCompletion({ state, ledger, cwd: repo.root }).missingEvidence).toContain('conditional-predicate');
    } finally { repo.cleanup(); }
  });
});

import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion, evidencePromptKey } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const prompt = 'Implement source code and git push. Run yarn release:verify. If verification PASS release and publish. If verification FAIL do not publish.';
const hook = path.resolve('template_project/.claude/hooks/skill-router.sh');
const catalog = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');

describe('conditional release native receipt lifecycle', () => {
  it.each([
    ['failed preflight', 'yarn release:verify', 1, true],
    ['passed preflight', 'yarn release:verify', 0, false],
    ['arbitrary failure', 'yarn test', 1, false],
    ['masked failure', 'yarn release:verify | tail -1', 1, false],
    ['missing exit status', 'yarn release:verify', undefined, false],
  ])('%s', async (_name, command, exitCode, noGo) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-release-no-go-'));
    try {
      fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
      fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# debugging');
      fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
      fs.copyFileSync(catalog, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
      fs.cpSync(path.resolve('template_project/.claude/ukit/runtime'), path.join(root, '.claude/ukit/runtime'), { recursive: true });
      const r = spawnSync(hook, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: 'conditional', prompt }), encoding: 'utf8' });
      expect(r.status).toBe(0);
      const state = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json')));
      expect(state.routeSummary.executionContract.releasePolicy).toEqual({ kind: 'conditional-release', preflight: 'yarn release:verify' });
      const receipt = async (tool_name, tool_input, tool_response) => recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { session_id: 'conditional', tool_name, tool_input, tool_response } });
      await receipt('Write', { file_path: path.join(root, 'src/a.js') }, 'ok');
      await receipt('Bash', { command }, { ...(exitCode === undefined ? {} : { exit_code: exitCode }), stdout: 'fixture preflight result' });
      const ledger = await readExecutionLedger(root, { session_id: 'conditional' });
      const result = evaluateCompletion({ state, ledger, cwd: root });
      expect(result.releaseOutcome === 'RELEASE_NO_GO').toBe(noGo);
      expect(result.complete).not.toBe(true);
      expect(evaluateCompletion({ state, ledger, cwd: root })).toEqual(result);
      if (noGo) {
        expect(result.continue).toBe(false);
        expect(result.reason).toContain('No release was completed');
        expect(evaluateCompletion({ state: { ...state, taskInstanceId: 'new-task' }, ledger, cwd: root }).releaseOutcome).toBeUndefined();
        const contract = state.routeSummary.executionContract;
        expect(evaluateCompletion({ state: { ...state, routeSummary: { ...state.routeSummary, executionContract: { ...contract, releasePolicy: null } } }, ledger, cwd: root }).releaseOutcome).toBeUndefined();
        expect(evaluateCompletion({ state, ledger: { ...ledger, writeSucceeded: false, bankedWrites: {}, directWrite: false }, cwd: root }).releaseOutcome).toBeUndefined();
      }
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it('native FP6 routing retains an unresolved predicate without unconditional publication debt', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-release-predicate-'));
    try {
      fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
      fs.copyFileSync(catalog, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
      fs.cpSync(path.resolve('template_project/.claude/ukit/runtime'), path.join(root, '.claude/ukit/runtime'), { recursive: true });
      const conditionalPrompt = 'Verify the release pipeline end to end. If the full verifier passes, publish to npm.';
      const routed = spawnSync(hook, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root },
        input: JSON.stringify({ session_id: 'predicate', prompt: conditionalPrompt }), encoding: 'utf8' });
      expect(routed.status).toBe(0);
      const state = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json')));
      const contract = state.routeSummary.executionContract;
      expect(contract.publication).not.toBe(true);
      expect(contract.conditionalObligations).toEqual([expect.objectContaining({ category: 'publication', activation: 'pending' })]);
      expect(contract.completionEvidence).toEqual(['verification-evidence']);
      const result = evaluateCompletion({ state, ledger: {} , cwd: root });
      expect(result.complete).toBe(false);
      expect(result.missingEvidence).toEqual(['conditional-predicate']);
      expect(result.reason).not.toContain('npm view');
      // Execute the shipped coordinator/ledger boundary, not only the pure evaluator.
      fs.cpSync(path.resolve('template_project/.claude/ukit/runtime'), path.join(root, '.claude/ukit/runtime'), { recursive: true });
      fs.copyFileSync(path.resolve('template_project/.claude/ukit/index/publication-intent.mjs'), path.join(root, '.claude/ukit/index/publication-intent.mjs'));
      const stopped = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/stop-coordinator.mjs'), '--evaluate-stop'], {
        cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8',
        input: JSON.stringify({ session_id: 'predicate', hook_event_name: 'Stop' }), timeout: 20000,
      });
      expect(stopped.status).toBe(0);
      const terminal = JSON.parse(stopped.stdout);
      // The evaluator's continue flag is internal lifecycle state; at the Claude
      // hook boundary continue:false stops the host and can suppress an independent
      // actionable Stop blocker. Preserve the incomplete outcome without that control.
      expect(result.continue).toBe(false);
      expect(terminal).toMatchObject({ outcome: 'blocked', complete: false });
      expect(terminal.continue).not.toBe(false);
      expect(terminal.decision).not.toBe('block');
      expect(terminal.systemMessage).toContain('conditional obligation unresolved');
      expect(terminal.systemMessage).not.toContain('npm view');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it('a new task does not inherit deferred consequences from the prior task', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-release-predicate-rekey-'));
    try {
      fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
      fs.copyFileSync(catalog, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
      fs.cpSync(path.resolve('template_project/.claude/ukit/runtime'), path.join(root, '.claude/ukit/runtime'), { recursive: true });
      const route = (text) => {
        const result = spawnSync(hook, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root },
          input: JSON.stringify({ session_id: 'predicate', prompt: text }), encoding: 'utf8' });
        expect(result.status).toBe(0);
        return JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json')));
      };
      const first = route('Verify the release pipeline end to end. If the full verifier passes, publish to npm.');
      expect(first.routeSummary.executionContract.conditionalObligations).toHaveLength(1);
      const second = route('Implement the parser in src/parser.js and verify it.');
      expect(second.taskInstanceId).not.toBe(first.taskInstanceId);
      expect(second.routeSummary.executionContract.conditionalObligations).toBeUndefined();
      expect(second.routeSummary.executionContract.completionEvidence).toContain('write-evidence');
      expect(evaluateCompletion({ state: second, ledger: {}, cwd: root }).missingEvidence).not.toContain('conditional-predicate');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it('no prose-only waiver and no policy for unconditional release', () => {
    expect(classifyTaskSemantics({ promptText: 'Implement code and git push then publish unconditionally; yarn release:verify failed NO-GO' }).releasePolicy).toBeUndefined();
  });
});
