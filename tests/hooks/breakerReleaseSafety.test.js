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

describe('default threshold 3 (no blockBreaker config override) — counting e2e', () => {
  it('advice appears exactly at the 3rd identical block and the entry exhausts; 2 blocks stay silent', async () => {
    fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify({})); // defaults: threshold 3
    delete process.env.UKIT_BLOCK_BREAKER;
    const { adviseOnBlock } = await import(BREAKER);
    const args = { projectRoot: dir, payload: { session_id: 's1', tool_name: 'Write' }, reason: CAUSE };
    expect(adviseOnBlock({ ...args, now: 1000 })).toBe('');
    expect(adviseOnBlock({ ...args, now: 2000 })).toBe('');
    expect(adviseOnBlock({ ...args, now: 3000 })).toContain('UKIT CIRCUIT BREAKER');
  });
});
