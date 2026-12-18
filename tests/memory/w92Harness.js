// Shared harness for the wave-9 (N=2) memory tests: temp projects, temp HOME, the ordinary
// `ukit memory` command entry, and the shipped PreCompact hook (reinject-context.mjs) run as a
// real child process exactly as the installed hook chain runs it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { vi } from 'vitest';

import { runMemory } from '../../src/cli/commands/memory.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { addRecord } from '../../src/core/memory/storeV2.js';

export const REPO = path.resolve(import.meta.dirname, '../..');
export const HOOK = path.join(REPO, 'template_project/.claude/ukit/runtime/reinject-context.mjs');

export function makeSandbox(prefix) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  const home = path.join(base, 'home');
  fs.mkdirSync(home);
  let n = 0;
  const sandbox = {
    base,
    home,
    cleanup: () => fs.rmSync(base, { recursive: true, force: true }),
    project(parent = `p${n++}`, name = 'app') {
      const root = path.join(base, parent, name);
      fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
      fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name }));
      fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({
        version: '1.4.0', agent: 'claude-code',
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 400, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
        tokenPipeline: { inputCompression: false, outputCompression: false, promptCache: false },
      }));
      return root;
    },
    relocate(root, parent) {
      const dest = path.join(base, parent, path.basename(root));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.renameSync(root, dest);
      return dest;
    },
    copy(root, parent) {
      const dest = path.join(base, parent, path.basename(root));
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.cpSync(root, dest, { recursive: true });
      return dest;
    },
    async add(root, text, extra = {}) {
      const { projectId } = await resolveProjectIdentity(root, { homeDir: home });
      return addRecord(root, { type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId, ...extra }, { homeDir: home });
    },
    async cli(root, argv) {
      const lines = [];
      vi.spyOn(console, 'log').mockImplementation((...a) => lines.push(a.join(' ')));
      vi.spyOn(console, 'warn').mockImplementation((...a) => lines.push(a.join(' ')));
      try { await runMemory({ projectRoot: root, homeDir: home, argv }); } finally { vi.restoreAllMocks(); }
      return lines.join('\n');
    },
    // Runs the shipped PreCompact hook for `session` whose last routed prompt is `prompt`.
    precompact(root, prompt, { session = 's-w92' } = {}) {
      fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({
        sessionId: session, ts: Date.now(), routingContext: { promptText: prompt },
      }));
      const res = spawnSync(process.execPath, [HOOK], {
        input: JSON.stringify({ hook_event_name: 'PreCompact', session_id: session }),
        env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: root },
        encoding: 'utf8',
        timeout: 8000,
      });
      const previous = (res.stdout || '').split('\n').find((l) => l.startsWith('- Previous context:')) || '';
      return { status: res.status, stdout: res.stdout || '', stderr: res.stderr || '', previous };
    },
  };
  return sandbox;
}

export const memIds = (out) => [...String(out).matchAll(/mem_[0-9a-f]{12}/g)].map((m) => m[0]);
