// Windows Notepad saves JSON with a UTF-8 BOM: the hooks must follow the owner's settings in such a file all the same.
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runHook as protectFiles } from '../../template_project/.claude/hooks/protect-files.mjs';
import { runHook as sensitiveData } from '../../template_project/.claude/hooks/sensitive-data-guard.mjs';
import { triggerEpisodeStart } from '../../template_project/.claude/ukit/runtime/self-improve-trigger.mjs';

const GUARD = path.resolve(import.meta.dirname, '../../template_project/.claude/hooks/context-window-guard.sh');
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const project = (lead, config) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'x4-hook-bom-')));
  dirs.push(d);
  fs.mkdirSync(path.join(d, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(d, '.ukit/storage/config.json'), lead + JSON.stringify(config));
  return d;
};

describe.each([['without a BOM', ''], ['with a BOM', '\uFEFF']])('a config %s', (_name, lead) => {
  it('protects the paths the owner listed', async () => {
    const d = project(lead, { fileGuard: { protectedPaths: ['owner/locked'] } });
    const out = await protectFiles({ payload: { tool_name: 'Write', cwd: d, tool_input: { file_path: path.join(d, 'owner/locked/a.txt'), content: 'x' } }, env: { CLAUDE_PROJECT_DIR: d } });
    expect(out.stdout).toContain('FG-OWNER-ASSET');
  });

  it.each([[true, 2], [false, 0]])('turns the secret check on or off (%s)', async (on, code) => {
    const d = project(lead, { security: { sensitiveDataGate: on } });
    const payloadText = JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: d, prompt: `use ${'AKIA'}${'QWERTYUIOPASDFGH'} now` });
    expect((await sensitiveData({ payloadText, projectRoot: d, env: { ...process.env, CLAUDE_PROJECT_DIR: d } })).code).toBe(code);
  });

  it('sets the context limits', () => {
    const d = project(lead, { compact: { bestTokens: 10, okTokens: 20, mandatoryTokens: 30, stopTokens: 40 } });
    const transcript = path.join(d, 't.jsonl');
    fs.writeFileSync(transcript, `${JSON.stringify({ type: 'assistant', message: { role: 'assistant', model: 'claude-x', usage: { input_tokens: 5000, output_tokens: 1 } } })}\n`);
    const run = spawnSync('bash', [GUARD], { cwd: d, env: { ...process.env, CLAUDE_PROJECT_DIR: d, UKIT_HOOK_DEADLINE_MS: '20000' }, input: JSON.stringify({ session_id: 's1', cwd: d, transcript_path: transcript }), encoding: 'utf8', timeout: 20000 });
    expect(run.stdout).toContain('UKIT CONTEXT STOP');
  });

  it('starts the session summary the owner turned on', async () => {
    const d = project(lead, { learning: { episodes: { autoWrite: true } } });
    expect(await triggerEpisodeStart({ projectRoot: d, spawnImpl: () => ({}) })).toBe(true);
  });
});
