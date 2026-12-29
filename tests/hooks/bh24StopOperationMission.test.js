import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateMissionGate, normalizeEvaluatorStdout } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-opmission-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const say = (prompt) => captureStep({ projectRoot: root, payload: { prompt, session_id: 's1', ukit_harness: 'claude' } });
const stop = (extra = {}) => evaluateMissionGate({ merged: { decision: null, ...extra }, projectRoot: root, payload: { session_id: 's1' } });
const proven = { gateRelease: 'native-operation-verified', operationClosable: true };
const provenCommit = { ...proven, provenGit: ['commit'] };

describe('a natively verified operation closes its mission order', () => {
  it('reads the silent operation release of the completion evaluator', () => {
    expect(normalizeEvaluatorStdout('{"gateRelease":"native-operation-verified","operationClosable":true}')).toEqual({ kind: 'complete', ...proven });
    expect(normalizeEvaluatorStdout('')).toEqual({ kind: 'complete' });
  });

  it('does not block a commit order the completion gate has proven', async () => {
    await say('commit the current changes');
    expect((await stop(proven)).decision).toBeNull();
    expect((await stop()).decision).toBeNull();
  });

  it('still blocks without that proof', async () => {
    await say('commit the current changes');
    expect((await stop()).decision).toBe('block');
  });

  it('still blocks a proof from another tree or a turn that also wrote', async () => {
    await say('commit the current changes');
    expect((await stop({ gateRelease: 'native-operation-verified' })).decision).toBe('block');
  });

  it('keeps an earlier unfinished order open', async () => {
    await say('add a CSV export to the report page');
    await say('commit the current changes');
    expect((await stop(proven)).decision).toBe('block');
  });

  const passed = () => {
    const dir = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger');
    fs.mkdirSync(dir, { recursive: true });
    const ts = new Date().toISOString();
    fs.writeFileSync(path.join(dir, 's1.json'), JSON.stringify({ receipts: [{ kind: 'verification', success: true, command: 'npm test', verdict: { kind: 'test-verified', ts } }] }));
  };

  it('closes "commit and run the tests" once both are done', async () => {
    await say('commit the current changes and run the tests');
    expect((await stop(provenCommit)).decision).toBe('block');
    passed();
    expect((await stop(provenCommit)).decision).toBeNull();
  });

  it('keeps an order with more than git and a test run open', async () => {
    await say('commit, run the tests and email the report to Bob');
    passed();
    expect((await stop(provenCommit)).decision).toBe('block');
  });

  it('closes a Vietnamese "commit và push" with a polite tail', async () => {
    await say('commit và push giúp tôi');
    expect((await stop({ ...proven, provenGit: ['commit', 'push'] })).decision).toBeNull();
  });

  it.each([
    'commit only after the tests pass', 'commit and add a test', 'commit xong thi chay migration',
    'commit xong thi xoa nhanh cu', 'commit neu test pass', 'commit after you fix the bug',
  ])('a commit does not close the order that asked for more: %s', async (order) => {
    await say(order);
    expect((await stop(provenCommit)).decision).toBe('block');
  });

  it.each(['Commit the current changes', 'commit thay đổi hiện tại'])('closes the finished plain order "%s"', async (order) => {
    await say(order);
    expect((await stop(provenCommit)).decision).toBeNull();
  });
});
