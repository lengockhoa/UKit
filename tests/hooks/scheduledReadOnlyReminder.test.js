import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyTaskSemantics as core } from '../../src/core/executionContracts.js';
import { classifyTaskSemantics as installed } from '../../template_project/.claude/ukit/index/route-resolver.mjs';

// Retained native event: 381d688b transcript 37803–37807, scheduled task aedf4270.
const prompt = 'Check whether new owner/host evidence resolves the existing create10/guidance Write permission boundary. Do not retry denied writes, invoke agents with isolation, change trust/permissions, or rerun acceptance without a supported authorized route. If unchanged, retain the blocked/unshipped state; do not turn this reminder into approval.';
const hook = path.resolve('template_project/.claude/hooks/skill-router.sh');

describe('scheduled read-only boundary check', () => {
  for (const [name, classify] of [['core', core], ['installed', installed]]) {
    it(`${name}: a Write permission noun and negated list are not edit orders`, () => {
      expect(classify({ promptText: prompt }).taskKind).toBe('READ_ONLY');
      expect(classify({ promptText: `${prompt}\nFix src/auth.js.` }).taskKind).toBe('CODE_IMPLEMENTATION');
      expect(classify({ promptText: 'Check Write permission; write src/auth.js.' }).taskKind).toBe('CODE_IMPLEMENTATION');
      expect(classify({ promptText: 'write permission checks into src/auth.js' }).taskKind).toBe('CODE_IMPLEMENTATION');
      expect(classify({ promptText: 'write permission logic into src/auth.js' }).taskKind).toBe('CODE_IMPLEMENTATION');
    });
  }
  for (const [label, metadata, text, unchanged] of [
    ['authenticated scheduled check', {}, prompt, true],
    ['human-pasted reminder', { isMeta: false, promptSource: 'user', turnOrigin: 'user' }, prompt, false],
    ['foreign-session reminder', { sessionId: 'OTHER' }, prompt, false],
    ['scheduled implementation order', {}, 'Fix src/auth.js.', false],
  ]) it(`${label}: only the authenticated read-only turn leaves main-task debt untouched`, () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-scheduled-read-'));
    try {
      const statePath = path.join(root, '.claude/ukit/skill-router-state.json');
      fs.mkdirSync(path.dirname(statePath), { recursive: true });
      const state = { sessionId: 'S1', taskInstanceId: 'task-main', source: 'skill-router', routingContext: { lastExplicitUserPromptText: 'Fix src/auth.js', mutationOrder: true }, routeSummary: { executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } } };
      const bytes = JSON.stringify(state);
      fs.writeFileSync(statePath, bytes);
      const transcript = path.join(root, 'transcript.jsonl');
      fs.writeFileSync(transcript, JSON.stringify({ type: 'user', isMeta: true, promptSource: 'system', turnOrigin: 'scheduled', scheduledTaskId: 'aedf4270', sessionId: 'S1', ...metadata, message: { role: 'user', content: text } }) + '\n');
      const result = spawnSync(hook, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: 'S1', prompt: text, transcript_path: transcript }), encoding: 'utf8' });
      expect(result.status, result.stderr).toBe(0);
      if (unchanged) expect(fs.readFileSync(statePath, 'utf8')).toBe(bytes);
      else expect(fs.readFileSync(statePath, 'utf8')).not.toBe(bytes);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
