// Behaviour shift detection and deployment identity in the capability registry. ~7 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as reg from '../../template_project/.claude/ukit/codemode/registry.mjs';

let root;
const T0 = 1_700_000_000_000;
const KEY = reg.modelKeyOf({ integration: 'claude', reportedModel: 'model-a', alias: 'sonnet' });
const rec = (category, n = 1) => { for (let i = 0; i < n; i += 1) reg.recordCapability(root, KEY, { category, now: T0 + i }); };
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-regb-'))); fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true }); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

describe('behaviour shift', () => {
  it('too little evidence is never a shift', () => {
    rec(null, 3);
    expect(reg.behaviourShift(root, KEY, { now: T0 + 10 })).toMatchObject({ shifted: false, reason: 'thin-evidence' });
  });
  it('a steady model is stable', () => {
    rec(null, 12);
    expect(reg.behaviourShift(root, KEY, { now: T0 + 20 })).toMatchObject({ shifted: false, reason: 'stable' });
  });
  it('a drop in argument validity is a shift', () => {
    rec(null, 6); rec('invalid-args', 6);
    expect(reg.behaviourShift(root, KEY, { now: T0 + 20 })).toMatchObject({ shifted: true, fields: ['args'] });
  });
  it('a drop in result-shape validity (model-output) is a shift', () => {
    rec(null, 6); rec('model-output', 6);
    expect(reg.behaviourShift(root, KEY, { now: T0 + 20 }).fields).toContain('result-shape');
  });
  it('syntax failures are in the window too', () => {
    rec(null, 6); rec('syntax', 6);
    expect(reg.behaviourShift(root, KEY, { now: T0 + 20 }).fields).toContain('syntax');
  });
  it('infrastructure failures are not model behaviour', () => {
    rec(null, 6); rec('unavailable', 6);
    expect(reg.behaviourShift(root, KEY, { now: T0 + 20 }).shifted).toBe(false);
  });
});

describe('deployment identity and result shape rate', () => {
  it('a new deployment id behind the same alias and model counts as a change; hiding it does not', () => {
    const o = (deployment, now) => reg.observeModel({ projectRoot: root, sessionId: 's1', integration: 'claude', reportedModel: 'model-a', alias: 'sonnet', deployment, now });
    o('dep-1', T0);
    expect(o('dep-1', T0 + 1).changed).toBe(false);
    expect(o(null, T0 + 2).changed).toBe(false);
    expect(o('dep-2', T0 + 3)).toMatchObject({ changed: true });
  });
  it('summarize exposes the deployment and resultShapeRate', () => {
    reg.observeModel({ projectRoot: root, sessionId: 's1', integration: 'claude', reportedModel: 'model-a', alias: 'sonnet', deployment: 'dep-1', now: T0 });
    rec(null, 3); rec('model-output', 1);
    expect(reg.summarize(reg.getEntry(root, KEY, { now: T0 + 10 }))).toMatchObject({ deployment: 'dep-1', resultShapeRate: 0.75 });
  });
});
