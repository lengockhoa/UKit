// @test-size small
// Proves: one effectful edit flow keeps the file's actual permission AND the owner STOP gates it before it starts: the
// real owner-stop gate allows the Edit, Safe Patch applies it preserving mode, then a real captured STOP denies the next
// Edit (file untouched), and a read-only file is refused with bytes and mode unchanged. Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { applySafePatch } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';
import { runHook, OWNER_STOP_REASON } from '../../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

afterEach(cleanRoots);
describe('permission and owner STOP are both preserved before an effectful edit', () => {
  it('[V5-18:182] the gate allows the first edit and the patch keeps the executable mode; after a captured owner STOP the next edit is denied before it starts and the file stays byte-identical; a read-only file is refused unchanged', async () => {
    const c = await setup('perm-stop');
    const f = path.join(c.projectRoot, 'run.sh');
    fs.writeFileSync(f, '#!/bin/sh\necho one\n');
    fs.chmodSync(f, 0o755);
    const edit = () => runHook({ projectRoot: c.projectRoot, env: {}, payload: { hook_event_name: 'PreToolUse', session_id: c.sessionKey, tool_name: 'Edit', tool_input: { file_path: 'run.sh' } } });
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: 'Fix run.sh to print two', session_id: c.sessionKey } });
    expect(await edit()).toEqual({ code: 0, stdout: '', stderr: '' });
    await applySafePatch({ projectRoot: c.projectRoot, filePath: 'run.sh', anchor: 'echo one', oldString: 'one', newString: 'two' });
    expect(fs.statSync(f).mode & 0o777).toBe(0o755);
    expect(fs.readFileSync(f, 'utf8')).toBe('#!/bin/sh\necho two\n');
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: 'dừng lại', session_id: c.sessionKey } });
    const denied = await edit();
    expect(JSON.parse(denied.stdout).hookSpecificOutput).toMatchObject({ permissionDecision: 'deny', permissionDecisionReason: OWNER_STOP_REASON });
    expect(fs.readFileSync(f, 'utf8')).toBe('#!/bin/sh\necho two\n');
    expect(fs.statSync(f).mode & 0o777).toBe(0o755);
    if (typeof process.getuid === 'function' && process.getuid() === 0) return; // root bypasses file modes
    fs.chmodSync(f, 0o444);
    try {
      await expect(applySafePatch({ projectRoot: c.projectRoot, filePath: 'run.sh', anchor: 'echo two', oldString: 'two', newString: 'three' })).rejects.toMatchObject({ code: 'EACCES' });
      expect(fs.readFileSync(f, 'utf8')).toBe('#!/bin/sh\necho two\n');
      expect(fs.statSync(f).mode & 0o777).toBe(0o444);
    } finally { fs.chmodSync(f, 0o644); }
  });
});
