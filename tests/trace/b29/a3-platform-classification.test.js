// @test-size medium
// b29 lane A3 — V5-03:133: known supported platform and host differences are preserved at ordinary
// task classification and applicable guidance. The same bug prompt classifies the same task and
// playbook on the Codex path (route-task CLI, the one helper Codex runs) and on the Claude Code /
// omp hook path, while each host's known difference survives: the Codex CLI runs with no hook
// lifecycle (degraded=missing-transcript-path) and stamps adapter=codex; the hook payload carries
// its transcript; and the omp <file> attachment wrapper never becomes a requirement in prompt
// classification. 3 cases.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { routeInProcess } from '../../helpers/routerInProcess.js';
import { classifyPrompt } from '../../../template_project/.claude/ukit/runtime/mission/classify.mjs';

const REPO = path.resolve(import.meta.dirname, '..', '..', '..');
const ROUTE_TASK = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
const BUG = 'fix the empty login crash';

const mkProject = () => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29a3-host-')));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29a3-host-home-')));
  // an installed project: the template .claude mirror (catalog, playbook registry, router) is present,
  // so the hook path can classify and deliver guidance exactly like a real install
  fs.cpSync(path.join(REPO, 'template_project', '.claude'), path.join(root, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(root, '.ukit', 'playbooks'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'playbooks', 'bug-fix.md'),
    '---\nid: bug-fix\nlanes: [find-cause]\n---\n1. B29-HOST-STEP reproduce the empty-user crash first\n');
  fs.mkdirSync(path.join(root, 'src/core'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/core/loginGuard.js'),
    'export function loginGuard(user) {\n  if (!user) throw new Error("empty user");\n  return true;\n}\n');
  return { root, home };
};

describe('V5-03:133 platform and host differences at classification and guidance', () => {
  it('[A3-V503133-codex] the Codex CLI path classifies the task and delivers the playbook while its no-hook, no-transcript difference is preserved', async () => {
    const { root, home } = mkProject();
    const r = spawnSync(process.execPath, [ROUTE_TASK, BUG, '--root', root, '--adapter', 'codex', '--session-id', 's-codex'], {
      cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, HOME: home, USERPROFILE: home },
    });
    expect(r.status).toBe(0);
    const out = `${r.stdout}\n${r.stderr}`;
    // ordinary task classification on the Codex path
    expect(out).toMatch(/summary: task=\w+/);
    expect(out).toContain('playbook: bug-fix');
    // the known host difference is preserved, not flattened: Codex has no hook transcript
    expect(out).toContain('degraded=missing-transcript-path');
    const state = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
    expect(state.routingContext?.adapter).toBe('codex');
    const routeState = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/route-state', 's-codex.json'), 'utf8'));
    expect(routeState.routeSummary?.playbookId).toBe('bug-fix');
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('[A3-V503133-hook] the hook path classifies the same prompt to the same playbook with the transcript-host difference intact', async () => {
    const { root, home } = mkProject();
    const r = await routeInProcess(
      { session_id: 's-hook', hook_event_name: 'UserPromptSubmit', cwd: root, prompt: BUG, transcript_path: path.join(home, 'transcript.jsonl') },
      { root, home },
    );
    expect(r.exitCode).toBe(0);
    // the hook guidance delivers the same playbook rule the Codex CLI delivered
    expect(r.stdout).toContain('<ukit-playbook id="bug-fix">');
    const state = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
    expect(JSON.stringify(state)).toContain('login crash');
    // the transcript-carrying host is NOT degraded the way the Codex CLI is
    expect(JSON.stringify(state)).not.toContain('missing-transcript-path');
    const routeState = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/route-state', 's-hook.json'), 'utf8'));
    expect(routeState.routeSummary?.playbookId).toBe('bug-fix');
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(home, { recursive: true, force: true });
  });

  it('[A3-V503133-omp] omp <file> attachment wrapper lines never become requirements, and the wrapped text classifies like the bare text', async () => {
    const wrapped = '<file name=spec.md>\nThe login form must validate the password before submit.\n</file>\nFix the crash when the session token expires.';
    const bare = 'The login form must validate the password before submit.\nFix the crash when the session token expires.';
    const w = classifyPrompt({ text: wrapped, origin: 'user' });
    const b = classifyPrompt({ text: bare, origin: 'user' });
    const reqText = (r) => (r.extracted?.requirements ?? []).map((x) => x.text ?? '').join(' || ');
    // the wrapper markers themselves are not requirements
    expect(reqText(w)).not.toContain('<file');
    expect(reqText(w)).not.toContain('</file>');
    // the real content classifies identically with or without the host wrapper
    expect(w.relation?.type).toBe(b.relation?.type);
    expect(reqText(w)).toBe(reqText(b));
    expect(reqText(b)).toContain('validate the password');
  });
});
