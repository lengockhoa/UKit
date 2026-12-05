// v4 M6 consolidated JS path: handoff-model-guard.mjs runs in-proc inside hook-chain-runner, applies the .sh's
// fast-path predicate, and falls back to the real .sh otherwise (fail-closed gate; 10 cases, unit/integration).
import { describe, it, expect, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hmg-step-'));
const PROJ = path.join(TMP, 'proj');
fs.mkdirSync(path.join(PROJ, '.claude'), { recursive: true });
for (const d of ['hooks', 'ukit']) fs.cpSync(path.join(ROOT, 'template_project/.claude', d), path.join(PROJ, '.claude', d), { recursive: true });
fs.mkdirSync(path.join(PROJ, 'docs/AI_HANDOFF/tasks'), { recursive: true });
fs.writeFileSync(path.join(PROJ, 'docs/AI_HANDOFF/PLAN.md'), '## Planner Report\nPLANNER_MODEL: devin/swe-2\n');
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const RUNNER = path.join(PROJ, '.claude/ukit/runtime/hook-chain-runner.mjs');
const env = { ...process.env, CLAUDE_PROJECT_DIR: PROJ, UKIT_HOOK_TELEMETRY: '0' };
delete env.UKIT_TIER_OVERRIDE;
const run = (step, input) => spawnSync('node', [RUNNER, '--emit-verdict', '-', `${PROJ}/.claude/hooks/${step}:8`], { input, env, encoding: 'utf8' });
const both = (input) => ['handoff-model-guard.sh', 'handoff-model-guard.mjs'].map((s) => run(s, input));
const blockFile = path.join(PROJ, 'docs/AI_HANDOFF/tasks/TASK-C91-001.md');

describe('handoff-model-guard in-proc module step', () => {
  it.each([
    ['ordinary Bash (fast path)', { tool_name: 'Bash', tool_input: { command: 'ls' } }, 0],
    ['ordinary Edit (fast path)', { tool_name: 'Edit', tool_input: { file_path: 'src/a.js' } }, 0],
    ['Bash git push (slow path, allowed)', { tool_name: 'Bash', tool_input: { command: 'git push origin main' } }, 0],
    ['Write under docs/AI_HANDOFF blocked', { tool_name: 'Write', tool_input: { file_path: blockFile, content: '# TASK-C91-001\n' } }, 'block'],
    ['Agent payload naming a TASK id', { tool_name: 'Agent', tool_input: { subagent_type: 'x', prompt: 'do TASK-C91-001' } }, null],
    ['Agent payload without markers', { tool_name: 'Agent', tool_input: { subagent_type: 'x', prompt: 'hello' } }, 0],
  ])('%s — identical to the .sh', (_n, payload, expected) => {
    const [sh, mjs] = both(JSON.stringify({ session_id: 's', ...payload }));
    expect(mjs.status).toBe(sh.status);
    expect(mjs.stdout).toBe(sh.stdout);
    if (expected === 'block') { expect(sh.status).toBe(0); expect(mjs.stdout).toMatch(/model-tier note \(advisory\)/); }
    else if (expected === 0) expect(sh.status).toBe(0);
  });

  it('runHook never writes fd 1', async () => {
    const { runHook } = await import(path.join(PROJ, '.claude/hooks/handoff-model-guard.mjs'));
    const writes = [];
    const orig = fs.writeSync;
    fs.writeSync = (fd, ...rest) => { if (fd === 1) writes.push(rest[0]); return orig(fd, ...rest); };
    let fast; let slow;
    try {
      fast = await runHook({ payloadText: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } }), projectRoot: PROJ, env: { CLAUDE_PROJECT_DIR: PROJ } });
      slow = await runHook({ payloadText: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: blockFile } }), projectRoot: PROJ, env: { CLAUDE_PROJECT_DIR: PROJ } });
    } finally { fs.writeSync = orig; }
    expect(fast).toEqual({ code: 0, stdout: '', stderr: '' });
    expect(slow.code).toBe(0); // v4: tier mismatch advisory
    expect(writes).toEqual([]);
  });

  it('marker list in the .mjs is identical to the .sh predicate', async () => {
    const sh = fs.readFileSync(path.join(ROOT, 'template_project/.claude/hooks/handoff-model-guard.sh'), 'utf8');
    const { MARKERS } = await import(path.join(ROOT, 'template_project/.claude/hooks/handoff-model-guard.mjs'));
    for (const [k, v] of Object.entries(MARKERS)) {
      if (k === 'subtask') expect(sh).toContain("grep -qF '[ukit-subtask '");
      else expect(sh, k).toContain(v);
    }
    // Reverse direction: a predicate added to the .sh fast path must also reach the .mjs table.
    const fast = sh.slice(sh.indexOf('# Fast path'));
    const fastEnd = fast.search(/\n[^\n]*\bnode\b[^\n]*<<|\nexec node|\n# ---- full check/);
    const section = fastEnd > 0 ? fast.slice(0, fastEnd) : fast.slice(0, 12000);
    const known = new Set([...Object.values(MARKERS), '"phase":"create"', 'handoff-create', '"parentSession"']);
    const found = [...section.matchAll(/grep -[a-zA-Z0-9 ]*'([^']+)'/g)].map((m) => m[1]);
    expect(found.length).toBeGreaterThan(5);
    expect(found.filter((p) => !known.has(p))).toEqual([]);
  });

  it('unspawnable .sh on a marker payload is a block (code 2), never a silent allow', async () => {
    const guard = path.join(PROJ, '.claude/hooks/handoff-model-guard.sh');
    const saved = fs.readFileSync(guard);
    fs.rmSync(guard);
    try {
      const { runHook } = await import(path.join(PROJ, '.claude/hooks/handoff-model-guard.mjs'));
      const out = await runHook({ payloadText: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push' } }), projectRoot: PROJ, env: { CLAUDE_PROJECT_DIR: PROJ } });
      expect(out.code).toBe(2);
      expect(out.stderr).toMatch(/failing closed/);
      const fast = await runHook({ payloadText: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'ls' } }), projectRoot: PROJ, env: {} });
      expect(fast.code).toBe(0);
    } finally { fs.writeFileSync(guard, saved, { mode: 0o755 }); }
  });
});
