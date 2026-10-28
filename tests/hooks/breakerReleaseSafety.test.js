import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Release-safety fixtures for the PreToolUse breaker → Stop reconciliation (review CHANGES_REQUESTED).
// (1) A single shared token must never release a Stop block; only the exact full cause or TWO
//     STRUCTURED (path/id-like) tokens may — generic words are never obligation identity.
// (2) Only an authoritative success for the SAME denied condition (same tool + same target,
//     structured non-error tool_response with exit 0 when reported) invalidates the exhausted
//     entry; failed exits, missing responses, and unrelated targets never clear.

const ROOT = path.resolve(import.meta.dirname, '../..');
const BREAKER = path.join(ROOT, 'template_project/.claude/ukit/runtime/block-breaker.mjs');

let dir;
beforeEach(() => {
  delete process.env.UKIT_BLOCK_BREAKER;
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'breaker-release-safety-')));
  fs.mkdirSync(path.join(dir, '.ukit/storage/cache/route-state'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify({ blockBreaker: { threshold: 2 } }));
  fs.writeFileSync(path.join(dir, '.ukit/storage/cache/route-state/s1.json'), `${JSON.stringify({ session_id: 's1', taskInstanceId: 'task-cur' })}\n`);
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.UKIT_BLOCK_BREAKER;
});

const CAUSE = 'BLOCKED (handoff-model-guard): docs/AI_HANDOFF/tasks/TASK-9.md is not editable in this lane.';

describe('denialMatchesStopReason: a single shared token never releases', () => {
  it('RED fixture: a stop reason sharing only ONE distinctive token with the cause does not match', async () => {
    const { denialMatchesStopReason } = await import(BREAKER);
    const entry = { reason: CAUSE };
    // "editable" is the only distinctive token shared; this is an unrelated editable-file demand.
    expect(denialMatchesStopReason(entry, 'Make the README editable again and continue the release.')).toBe(false);
    // Single distinctive (>=8 char) token cause: that lone token shared with an unrelated demand must NOT release.
    expect(denialMatchesStopReason({ reason: 'BLOCKED: permission-denied' }, 'retry the permission-denied step now')).toBe(false);
    // Shares ONLY the word "editable" with the cause; the rest of the cause is absent.
    expect(denialMatchesStopReason({ reason: CAUSE }, 'Make the README editable again and continue the release.')).toBe(false);
    // Two ordinary words (no path/id-like structured token) are not an obligation identity either.
    expect(denialMatchesStopReason({ reason: 'BLOCKED: inaccessible resource' }, 'the resource is inaccessible; retry it')).toBe(false);
  });

  it('a full normalized cause still matches; two distinctive shared tokens still match', async () => {
    const { denialMatchesStopReason } = await import(BREAKER);
    expect(denialMatchesStopReason({ reason: CAUSE }, `continue: ${CAUSE}`)).toBe(true);
    // Two distinctive tokens from the cause (TASK-9.md path + handoff-model-guard) without the full sentence.
    expect(denialMatchesStopReason({ reason: CAUSE }, 'handoff-model-guard refused docs/AI_HANDOFF/tasks/TASK-9.md, resolve it.')).toBe(true);
  });
});

describe('allowed-success invalidation: only an authoritative success of the SAME denied condition clears', () => {
  // Real PostToolUse payload shapes. The denial was a Write to /x/docs.md being refused.
  const DENY = { session_id: 's1', tool_name: 'Write', tool_input: { file_path: '/x/docs.md' } };
  const OK_SAME = { ...DENY, hook_event_name: 'PostToolUse', tool_response: { exit_code: 0, stdout: '' } };
  const fire = async () => {
    const { adviseOnBlock, readActiveExhaustedBreaker } = await import(BREAKER);
    adviseOnBlock({ projectRoot: dir, payload: DENY, reason: CAUSE, now: 1000 });
    adviseOnBlock({ projectRoot: dir, payload: DENY, reason: CAUSE, now: 2000 });
    const active = () => readActiveExhaustedBreaker({ projectRoot: dir, payload: { session_id: 's1' }, now: 3000 });
    expect(active()).not.toBeNull();
    return { active };
  };

  it('RED fixture: the same corrected condition succeeding clears the exhausted denial', async () => {
    const { recordAllowedSuccess } = await import(BREAKER);
    const { active } = await fire();
    recordAllowedSuccess({ projectRoot: dir, payload: OK_SAME, now: 4000 });
    expect(active()).toBeNull();
  });

  it('RED fixture: a FAILED Bash exit (non-zero) is not success and must not clear', async () => {
    const { recordAllowedSuccess } = await import(BREAKER);
    const { active } = await fire();
    recordAllowedSuccess({ projectRoot: dir, payload: { ...DENY, tool_name: 'Bash', tool_input: { command: 'fix docs.md' }, hook_event_name: 'PostToolUse', tool_response: { exit_code: 1, stdout: 'error' } }, now: 4000 });
    expect(active()).not.toBeNull();
  });

  it('RED fixture: a MISSING tool_response proves nothing and must not clear', async () => {
    const { recordAllowedSuccess } = await import(BREAKER);
    const { active } = await fire();
    recordAllowedSuccess({ projectRoot: dir, payload: { ...DENY, hook_event_name: 'PostToolUse' }, now: 4000 });
    expect(active()).not.toBeNull();
  });

  it('RED fixture: an UNRELATED Write target (different file) must not clear the denial', async () => {
    const { recordAllowedSuccess } = await import(BREAKER);
    const { active } = await fire();
    recordAllowedSuccess({ projectRoot: dir, payload: { ...OK_SAME, tool_input: { file_path: '/y/other.md' } }, now: 4000 });
    expect(active()).not.toBeNull();
  });

  it('RED fixture: an EMPTY tool_response object is not an affirmative result and must not clear', async () => {
    const { recordAllowedSuccess } = await import(BREAKER);
    const { active } = await fire();
    recordAllowedSuccess({ projectRoot: dir, payload: { ...OK_SAME, tool_response: {} }, now: 4000 });
    expect(active()).not.toBeNull();
  });

  it('RED fixture: a STDOUT-ONLY tool_response (no exit/is_error proof) must not clear', async () => {
    const { recordAllowedSuccess } = await import(BREAKER);
    const { active } = await fire();
    recordAllowedSuccess({ projectRoot: dir, payload: { ...OK_SAME, tool_response: { stdout: 'written' } }, now: 4000 });
    expect(active()).not.toBeNull();
  });

  it('explicit file-shape success (is_error:false naming the same file) clears', async () => {
    const { recordAllowedSuccess } = await import(BREAKER);
    const { active } = await fire();
    recordAllowedSuccess({ projectRoot: dir, payload: { ...OK_SAME, tool_response: { is_error: false, filePath: '/x/docs.md' } }, now: 4000 });
    expect(active()).toBeNull();
  });

  it('RED fixture: a Bash success carries no comparable target — conservative no-clear', async () => {
    const { recordAllowedSuccess } = await import(BREAKER);
    const { active } = await fire();
    recordAllowedSuccess({ projectRoot: dir, payload: { ...DENY, tool_name: 'Bash', tool_input: { command: 'edit docs.md' }, hook_event_name: 'PostToolUse', tool_response: { stdout: 'ok' } }, now: 4000 });
    expect(active()).not.toBeNull();
  });

  it('a success for a DIFFERENT tool never clears; another session never clears', async () => {
    const { recordAllowedSuccess } = await import(BREAKER);
    const { active } = await fire();
    recordAllowedSuccess({ projectRoot: dir, payload: { ...OK_SAME, tool_name: 'Read' }, now: 4000 });
    expect(active()).not.toBeNull();
    recordAllowedSuccess({ projectRoot: dir, payload: { ...OK_SAME, session_id: 's2' }, now: 4000 });
    expect(active()).not.toBeNull();
  });
});

describe('default threshold 3 (no blockBreaker config override) — counting e2e', () => {
  it('advice appears exactly at the 3rd identical block and the entry exhausts; 2 blocks stay silent', async () => {
    fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify({})); // defaults: threshold 3
    delete process.env.UKIT_BLOCK_BREAKER;
    const { adviseOnBlock, readActiveExhaustedBreaker } = await import(BREAKER);
    const args = { projectRoot: dir, payload: { session_id: 's1', tool_name: 'Write' }, reason: CAUSE };
    expect(adviseOnBlock({ ...args, now: 1000 })).toBe('');
    expect(adviseOnBlock({ ...args, now: 2000 })).toBe('');
    expect(readActiveExhaustedBreaker({ projectRoot: dir, payload: args.payload, now: 2500 })).toBeNull();
    expect(adviseOnBlock({ ...args, now: 3000 })).toContain('UKIT CIRCUIT BREAKER');
    const active = readActiveExhaustedBreaker({ projectRoot: dir, payload: args.payload, now: 3500 });
    expect(active).toMatchObject({ count: 3, exhaustedAt: 3000 });
  });
});
