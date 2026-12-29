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
});
