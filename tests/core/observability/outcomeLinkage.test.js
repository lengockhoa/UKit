import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// A3 (C100 O8) — outcome.observed carries agent/model/provider linkage. Fields are nullable and
// additive: an unsupplied value is null (UNKNOWN), never 0 and never inferred from a model name.
// Both the package-source builder and the installed mirror must agree.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SRC = await import(pathToFileURL(path.join(ROOT, 'src/core/observability/emit/sessionBoot.js')).href);
const MIRROR = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/observability-emit.mjs')).href);

const LINKAGE_KEYS = ['agentId', 'parentAgentId', 'agentType', 'model', 'provider'];
let tmpDir;
beforeEach(() => { tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'a3-linkage-')); });
afterEach(() => { fs.rmSync(tmpDir, { recursive: true, force: true }); });

describe.each([['src', SRC], ['mirror', MIRROR]])('outcome linkage (%s builder)', (_name, mod) => {
  it('defaults every linkage field to null when nothing is supplied', () => {
    const { payload } = mod.buildOutcomeObservedRecord({ outcome: { verdict: 'VERIFIED' }, projectRoot: tmpDir, payload: { session_id: 's1' } });
    for (const key of LINKAGE_KEYS) expect(payload[key]).toBeNull();
  });

  it('takes the explicit outcome value first, then the hook payload', () => {
    const fromPayload = mod.buildOutcomeObservedRecord({
      outcome: { verdict: 'VERIFIED' },
      projectRoot: tmpDir,
      payload: { session_id: 's1', agent_id: 'a-1', parent_agent_id: 'p-1', agent_type: 'feature-implementer', model: 'm-x' },
    }).payload;
    expect(fromPayload).toMatchObject({ agentId: 'a-1', parentAgentId: 'p-1', agentType: 'feature-implementer', model: 'm-x', provider: null });
    const explicit = mod.buildOutcomeObservedRecord({
      outcome: { verdict: 'VERIFIED', agentId: 'a-2', provider: 'gw-1', model: 'm-y' },
      projectRoot: tmpDir,
      payload: { session_id: 's1', agent_id: 'a-1', model: 'm-x' },
    }).payload;
    expect(explicit).toMatchObject({ agentId: 'a-2', provider: 'gw-1', model: 'm-y' });
  });

  it('ignores non-string, empty and whitespace values and bounds length', () => {
    const { payload } = mod.buildOutcomeObservedRecord({
      outcome: { verdict: 'FAILED', agentId: 42, model: '   ', provider: 'p'.repeat(500) },
      projectRoot: tmpDir,
      payload: { session_id: 's1', agent_id: { x: 1 }, model: '' },
    });
    expect(payload.agentId).toBeNull();
    expect(payload.model).toBeNull();
    expect(payload.provider).toHaveLength(96);
  });

  it('never changes the pre-existing outcome fields', () => {
    const { payload } = mod.buildOutcomeObservedRecord({ outcome: { verdict: 'BLOCKED', source: 't' }, projectRoot: tmpDir, payload: { session_id: 's1' } });
    expect(payload).toMatchObject({ verdict: 'BLOCKED', source: 't', enforcement: 'enforced' });
    expect(payload.outcomeId).toMatch(/^oc-/);
  });
});

describe('outcome linkage parity', () => {
  it('src and mirror produce the same linkage values for the same input', () => {
    const input = { outcome: { verdict: 'VERIFIED', provider: 'gw' }, projectRoot: tmpDir, payload: { session_id: 's1', agent_id: 'a', model: 'm' } };
    const a = SRC.buildOutcomeObservedRecord(input).payload;
    const b = MIRROR.buildOutcomeObservedRecord(input).payload;
    for (const key of LINKAGE_KEYS) expect(b[key]).toBe(a[key]);
  });
});
