import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// Bug-hunt round 5 — regression cases for template hook defects.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOKS = path.join(ROOT, 'template_project', '.claude', 'hooks');
const TIMEOUT = 20_000;
let tmp;

beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r5-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function spawnHook(name, input, env = {}) {
  const helper = { 'protect-files.sh': 'protect-files', 'auto-allow-bash.sh': 'auto-allow-bash' }[name];
  const r = spawnSync(helper ? 'node' : 'bash', [helper ? path.join(ROOT, 'tests', 'helpers', 'hook-cli', `${helper}.mjs`) : path.join(HOOKS, name)], {
    cwd: tmp,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, ...env },
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
    timeout: TIMEOUT,
    killSignal: 'SIGKILL',
  });
  return { status: r.status ?? 1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

function protect(filePath) {
  return spawnHook('protect-files.sh', { tool_name: 'Edit', tool_input: { file_path: filePath } });
}

describe('protect-files — .env family', () => {
  for (const name of ['.env.development.local', '.env.staging', '.env.test.local', '.env.production.local']) {
    it(`denies secret env variant ${name}`, () => {
      const r = protect(`/project/${name}`);
      expect(r.stdout).toContain('"permissionDecision":"deny"');
    });
  }
  for (const name of ['.ENV', '.Env.Local', 'ID_RSA', 'Server.PEM']) {
    it(`denies case variant ${name} (case-insensitive filesystems)`, () => {
      const r = protect(`/project/${name}`);
      expect(r.stdout).toContain('"permissionDecision":"deny"');
    });
  }
  it('still allows templates and source files', () => {
    for (const name of ['.env.example', '.env.sample', '.env.template', '.env.d.ts', 'yarn.lock', 'package-lock.json']) {
      expect(protect(`/project/${name}`).stdout).toBe('');
    }
  });
});

describe('handoff-model-guard — extractField', () => {
  function pushWith(taskBody) {
    fs.mkdirSync(path.join(tmp, 'docs/AI_HANDOFF/tasks'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'docs/AI_HANDOFF/ACTIVE.md'), '# Active\n');
    fs.writeFileSync(path.join(tmp, 'docs/AI_HANDOFF/INDEX.md'), '| TASK-001 | t | pending_review | tasks/TASK-001.md |\n');
    fs.writeFileSync(path.join(tmp, 'docs/AI_HANDOFF/tasks/TASK-001.md'), taskBody);
    return spawnHook('handoff-model-guard.sh', { tool_name: 'Bash', tool_input: { command: 'git push origin main' } });
  }
  it('empty EXECUTOR_MODEL line must not borrow the next line as its value', () => {
    const r = pushWith('## Executor Report\nEXECUTOR_MODEL:\n\n## Reviewer Verdict\nREVIEWER_MODEL: claude-opus-4\n');
    expect(r.status).toBe(0); // v4 advisory
    expect(r.stderr).toMatch(/EXECUTOR_MODEL missing\/placeholder/);
  });
});

describe('auto-allow-bash — launcher wrappers', () => {
  for (const cmd of ['nohup ls', 'setsid ls', 'caffeinate ls']) {
    it(`does not mint a wildcard rule for \`${cmd}\``, () => {
      fs.mkdirSync(path.join(tmp, '.claude'), { recursive: true });
      spawnHook('auto-allow-bash.sh', { tool_name: 'Bash', tool_input: { command: cmd } });
      const f = path.join(tmp, '.claude/settings.local.json');
      const allow = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).permissions?.allow ?? [] : [];
      expect(allow).toEqual([]);
    });
  }
});

describe('edit-hint — dot-dot prefixed file names', () => {
  it('a project file named ..a.js is inside the project and gets its hint', async () => {
    const { runHook } = await import('../../template_project/.claude/hooks/edit-hint.mjs');
    const w = (rel, t) => { fs.mkdirSync(path.dirname(path.join(tmp, rel)), { recursive: true }); fs.writeFileSync(path.join(tmp, rel), t); };
    w('..a.js', 'a'); w('tpl/a.js', 'a');
    w('.cache/index/edit-graph.json', JSON.stringify({ schemaVersion: 1, files: {
      '..a.js': { m: [{ p: 'tpl/a.js', k: 'twin' }], t: [] },
      'tpl/a.js': { m: [{ p: '..a.js', k: 'twin' }], t: [] },
    } }));
    const out = await runHook({
      payload: { hook_event_name: 'PostToolUse', tool_name: 'Edit', session_id: 's1', cwd: tmp,
        tool_input: { file_path: path.join(tmp, '..a.js') }, tool_response: { success: true } },
      projectRoot: tmp, env: {},
    });
    expect(out.stdout).toContain('[UKit edit-graph] ..a.js');
  });
});

describe('vision-router — already-armed quoted path', () => {
  it('does not claim a quoted/punctuated existing image "did not resolve" on a repeat prompt', () => {
    fs.mkdirSync(path.join(tmp, '.claude/ukit/index'), { recursive: true });
    for (const f of ['extract-image.mjs']) {
      fs.copyFileSync(path.join(ROOT, 'template_project/.claude/ukit/index', f), path.join(tmp, '.claude/ukit/index', f));
    }
    const img = path.join(tmp, 'shot.png');
    fs.writeFileSync(img, Buffer.from('89504e470d0a1a0a0000000d', 'hex'));
    const transcript = path.join(tmp, 'transcript.jsonl');
    fs.writeFileSync(transcript, '{}\n');
    const prompt = { hook_event_name: 'UserPromptSubmit', session_id: 'sess1', transcript_path: transcript, prompt: `look at "${img}".` };
    spawnHook('vision-router.sh', prompt);
    const second = spawnHook('vision-router.sh', prompt);
    expect(second.stdout).not.toMatch(/did not resolve/);
  });
});
