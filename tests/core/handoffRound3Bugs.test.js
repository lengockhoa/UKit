import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { runCursorPaused } from '../../template_project/.claude/ukit/runtime/handoff-intent.mjs';
import { describeLegacyHandoffCursor } from '../../template_project/.claude/ukit/runtime/handoff-provenance.mjs';
import { transcriptMentionsVersion } from '../../scripts/release/publish-guard-core.mjs';

describe('runCursorPaused: field value must stay on its own line', () => {
  it('empty `Phase:` followed by `Paused: no` is not a paused cursor', () => {
    expect(runCursorPaused('Command: x\nPhase:\nPaused: no\nNext: go\n')).toBe(false);
  });
  it('empty `Paused:` followed by a line starting with yes is not paused', () => {
    expect(runCursorPaused('Paused:\nyes we should continue\nPhase: I3\n')).toBe(false);
  });
});

describe('describeLegacyHandoffCursor: terminal phase with trailing note', () => {
  it('`Phase: done (cycle closed)` is a finished run, not an adoptable legacy run', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r3-legacy-'));
    try {
      fs.mkdirSync(path.join(root, 'docs/AI_HANDOFF'), { recursive: true });
      fs.writeFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'Command: /ukit:handoff-fullstack\nPhase: done (cycle closed)\n');
      expect(await describeLegacyHandoffCursor({ runRoot: root })).toBeNull();
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('transcriptMentionsVersion: semver token boundary', () => {
  it('2.3.1 is not mentioned by a transcript that only says 2.3.10', () => {
    expect(transcriptMentionsVersion('Reviewed ukit 2.3.10, final verdict: APPROVED', '2.3.1')).toBe(false);
    expect(transcriptMentionsVersion('Reviewed v12.3.1 only', '2.3.1')).toBe(false);
  });
  it('still accepts exact mentions', () => {
    expect(transcriptMentionsVersion('Reviewed ukit 2.3.1.', '2.3.1')).toBe(true);
    expect(transcriptMentionsVersion('(v2.3.1)', '2.3.1')).toBe(true);
  });
});

describe('run-core-batch entrypoint guard', () => {
  it('runs main when the script path contains a space (usage exit 2, not a silent exit 0)', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r3-batch-'));
    try {
      const dir = path.join(base, 'dir with space');
      fs.mkdirSync(dir);
      for (const f of ['run-core-batch.mjs', 'heavy-first.mjs', 'core-plan.mjs', 'core-done.mjs', 'flaky-policy.mjs']) fs.copyFileSync(path.join('scripts/release', f), path.join(dir, f));
      const r = spawnSync(process.execPath, [path.join(dir, 'run-core-batch.mjs')], { encoding: 'utf8' });
      expect(r.stderr).toContain('usage: run-core-batch.mjs');
      expect(r.status).toBe(2);
    } finally { fs.rmSync(base, { recursive: true, force: true }); }
  });
});
