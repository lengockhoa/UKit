import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateCompletion, promptOrdersNpmPublish, recordExecutionReceipt, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const prompt = fs.readFileSync(new URL('../fixtures/p1/pilot-approved-conditional-release-prompt.txt', import.meta.url), 'utf8');
const state = (text = prompt, id = 'pilot') => ({
  taskInstanceId: id,
  routingContext: { lastExplicitUserPromptText: text },
  routeSummary: { executionMode: 'find-cause', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['verification-evidence'] } },
});
const verified = { taskInstanceId: 'pilot', verificationSucceeded: true, targetedVerificationSucceeded: true };

function gate(ledger, text = prompt, id = 'pilot') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pilot-release-'));
  try {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@test/pilot', version: '1.0.0' }));
    return evaluateCompletion({ state: state(text, id), ledger, cwd: root });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

describe('pilot defect-contingent release, not unconditional publication', () => {
  it('the exact wrapped pilot prompt is not an unconditional publish order', () => {
    expect(promptOrdersNpmPublish(state())).toBe(false);
  });
  it.each([[[]], [[{ kind: 'write', success: true, file: 'docs/analysis/report.md' }]]])('preflight/no bug/report only does not owe publication: %j', (receipts) => {
    expect(gate({ ...verified, substantiveWrite: receipts.length > 0, receipts }).missingEvidence).not.toContain('release-publication');
  });
  it.each(['src/runtime.js', 'packages/site/src/docs/render.js'])('an owned runtime fix activates the authorized release branch: %s', (file) => {
    expect(gate({ ...verified, substantiveWrite: true, receipts: [{ kind: 'write', success: true, file }] }).missingEvidence).toContain('release-publication');
  });
  it('tests alone or foreign-task source writes do not activate repair publication', () => {
    expect(gate({ ...verified, substantiveWrite: true, receipts: [{ kind: 'write', success: true, file: 'tests/runtime.test.js' }] }).missingEvidence).not.toContain('release-publication');
    expect(gate({ ...verified, taskInstanceId: 'previous', substantiveWrite: true, receipts: [{ kind: 'write', success: true, file: 'src/runtime.js' }] }).missingEvidence).not.toContain('release-publication');
  });
  it.each([
    'If a UKit bug is found, fix and verify it,\nthen run npm publish.',
    'Nếu phát hiện bug UKit, sửa và kiểm chứng,\nrelease npm.',
    'Nếu gặp bug UKit, sửa, verify, release npm.',
  ])('conditional repair does not become unconditional at a line wrap: %s', (text) => {
    expect(promptOrdersNpmPublish(state(text))).toBe(false);
    expect(gate({ ...verified, receipts: [] }, text).missingEvidence).not.toContain('release-publication');
    expect(gate({ ...verified, substantiveWrite: true, receipts: [{ kind: 'write', success: true, file: 'src/a.js' }] }, text).missingEvidence).toContain('release-publication');
  });
  it('hashed write-bank keys are not file paths and cannot turn a report into runtime code', () => {
    expect(gate({ ...verified, substantiveWrite: true, bankedWrites: { aabbccddeeff0011: true }, receipts: [] }).missingEvidence).not.toContain('release-publication');
    expect(gate({ ...verified, substantiveWrite: true, conditionalRuntimeWrite: true, receipts: [] }).missingEvidence).toContain('release-publication');
  });
  it.each(['src/a.js', 'docs/analysis/report.md'])('native receipt bank survives same-task rekey without treating hashes as paths: %s', async (file) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pilot-bank-'));
    try {
      const route = { ...state(), sessionId: 'bank-session', requestKey: 'first' };
      fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
      fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(route));
      const rec = (name, input) => recordExecutionReceipt({ projectRoot: root, payload: { session_id: 'bank-session', tool_name: name, tool_input: input, tool_response: { exitCode: 0 }, hook_event_name: 'PostToolUse' } });
      await rec('Write', { file_path: path.join(root, file) });
      route.requestKey = 'second';
      fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(route));
      await rec('Read', { file_path: path.join(root, 'package.json') });
      const ledger = await readExecutionLedger(root, { session_id: 'bank-session' });
      expect(ledger.conditionalRuntimeWrite === true).toBe(file.startsWith('src/'));
      expect(Object.keys(ledger.bankedWrites)).toHaveLength(1);
      expect(gate({ ...ledger, receipts: [], verificationSucceeded: true }).missingEvidence.includes('release-publication')).toBe(file.startsWith('src/'));
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it('a separate direct publish order is not erased with the conditional branch', () => {
    expect(gate(verified, `${prompt}\n\nRun npm publish.`).missingEvidence).toContain('release-publication');
  });
  it('direct publication keeps registry verification even without a fix', () => {
    expect(gate(verified, 'Run npm publish.').missingEvidence).toContain('release-publication');
  });
  it('a new non-release task does not inherit a completed release obligation/proof', () => {
    const old = { ...verified, taskInstanceId: 'old', operationBank: { release: { state: { success: true, operation: { domain: 'release', complete: true, state: 'published:@test/pilot@1.0.0' } } } } };
    expect(gate(old, 'Inspect the preflight report.', 'new').missingEvidence).not.toContain('release-publication');
    expect(gate(old, 'Run npm publish.', 'new').missingEvidence).toContain('release-publication');
  });
});
