// 3.5.2 WP-C: PostToolUse edit-hint step + the narrowed runner verdict predicate.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fsp from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/edit-hint.mjs';

const TPL = path.join(process.cwd(), 'template_project', '.claude');
let root;
let seq = 0;

const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const graph = (files) => write('.cache/index/edit-graph.json', JSON.stringify({ schemaVersion: 1, files }));
const payload = (file, extra = {}) => ({
  hook_event_name: 'PostToolUse', tool_name: 'Edit', session_id: 's1', cwd: root,
  tool_input: { file_path: path.join(root, file) }, tool_response: { success: true }, ...extra,
});
const stateOf = () => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/edit-hints/s1.main.json'), 'utf8'));
const run = (p, ctx = {}) => runHook({ payload: p, projectRoot: root, env: {}, ...ctx });
const setTask = (id) => write('.claude/ukit/skill-router-state.json', JSON.stringify({ taskInstanceId: id }));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), `edit-hint-${seq++}-`));
  write('src/a.js', 'a');
  write('tpl/a.js', 'a');
  write('tests/a.test.js', 't');
  graph({
    'src/a.js': { m: [{ p: 'tpl/a.js', k: 'twin' }], t: ['tests/a.test.js'] },
    'tpl/a.js': { m: [{ p: 'src/a.js', k: 'twin' }], t: [] },
  });
  setTask('task-1');
});
afterEach(() => { vi.restoreAllMocks(); fs.rmSync(root, { recursive: true, force: true }); });

describe('edit-hint step', () => {
  it('emits additionalContext JSON on the first edit of a file with a mirror', async () => {
    const out = await run(payload('src/a.js'));
    expect(out.code).toBe(0);
    const doc = JSON.parse(out.stdout);
    expect(doc.hookSpecificOutput.hookEventName).toBe('PostToolUse');
    expect(doc.hookSpecificOutput.additionalContext).toContain('[UKit edit-graph] src/a.js');
    expect(doc.hookSpecificOutput.additionalContext).toContain('tpl/a.js');
    expect(doc.hookSpecificOutput.additionalContext).toContain('tests/a.test.js');
    expect(stateOf()).toMatchObject({ task: 'task-1', seen: ['src/a.js'] });
  });

  it('emits nothing for a second edit of the same file in the same task', async () => {
    expect((await run(payload('src/a.js'))).stdout).not.toBe('');
    expect((await run(payload('src/a.js'))).stdout).toBe('');
  });

  it('resets when taskInstanceId changes', async () => {
    await run(payload('src/a.js'));
    setTask('task-2');
    expect((await run(payload('src/a.js'))).stdout).not.toBe('');
    expect(stateOf().task).toBe('task-2');
  });

  it('falls back to the session id when there is no route state', async () => {
    fs.rmSync(path.join(root, '.claude/ukit/skill-router-state.json'));
    await run(payload('src/a.js'));
    expect(stateOf().task).toBe('s1');
  });

  it('does not suggest a mirror the agent already edited in this task', async () => {
    await run(payload('tpl/a.js'));
    const ctx = JSON.parse((await run(payload('src/a.js'))).stdout).hookSpecificOutput.additionalContext;
    expect(ctx).not.toContain('mirror (identical');
    expect(ctx).toContain('tests/a.test.js');
  });

  it('keeps agents separate and bounds the state file', async () => {
    await run(payload('src/a.js', { agent_id: 'sub' }));
    expect(fs.existsSync(path.join(root, '.ukit/storage/cache/edit-hints/s1.sub.json'))).toBe(true);
    for (let i = 0; i < 260; i += 1) await run(payload(`src/gen${i}.js`));
    const st = stateOf();
    expect(st.seen.length).toBeLessThanOrEqual(200);
    expect(st.seen).not.toContain('src/gen0.js');
    expect(fs.statSync(path.join(root, '.ukit/storage/cache/edit-hints/s1.main.json')).size).toBeLessThanOrEqual(16 * 1024);
  });

  it('honours the env kill switch and the config kill switch', async () => {
    expect((await run(payload('src/a.js'), { env: { UKIT_EDIT_HINTS: '0' } })).stdout).toBe('');
    write('.ukit/storage/config.json', JSON.stringify({ memory: { editHints: { enabled: false } } }));
    expect((await run(payload('src/a.js'))).stdout).toBe('');
  });

  it('tolerates a corrupt config', async () => {
    write('.ukit/storage/config.json', '{nope');
    expect((await run(payload('src/a.js'))).stdout).not.toBe('');
  });

  it('is silent with a missing graph and exits 0', async () => {
    fs.rmSync(path.join(root, '.cache'), { recursive: true });
    expect(await run(payload('src/a.js'))).toEqual({ code: 0, stdout: '', stderr: '' });
  });

  it('ignores files outside the project, non-edit tools and tool errors', async () => {
    expect((await run(payload('../outside.js'))).stdout).toBe('');
    expect((await run(payload('src/a.js', { tool_name: 'Read' }))).stdout).toBe('');
    expect((await run(payload('src/a.js', { tool_response: { is_error: true } }))).stdout).toBe('');
    expect((await run(payload('src/a.js', { tool_response: { isError: true } }))).stdout).toBe('');
  });

  it('an abort that lands while the graph is being read emits nothing and marks nothing seen', async () => {
    const ac = new AbortController();
    const real = fsp.readFile.bind(fsp);
    vi.spyOn(fsp, 'readFile').mockImplementation(async (file, opts) => {
      if (String(file).endsWith('edit-graph.json')) ac.abort();
      return real(file, opts);
    });
    const out = await run(payload('src/a.js'), { signal: ac.signal });
    expect(out).toEqual({ code: 0, stdout: '', stderr: '' });
    await new Promise((r) => setTimeout(r, 50));
    expect(fs.existsSync(path.join(root, '.ukit/storage/cache/edit-hints/s1.main.json'))).toBe(false);
  });

  it('a deadline that fires after the commit point still emits the hint and records the file', async () => {
    const ac = new AbortController();
    const real = fsp.mkdir.bind(fsp);
    vi.spyOn(fsp, 'mkdir').mockImplementation(async (...args) => { ac.abort(); return real(...args); });
    const out = await run(payload('src/a.js'), { signal: ac.signal });
    expect(JSON.parse(out.stdout).hookSpecificOutput.additionalContext).toContain('[UKit edit-graph] src/a.js');
    expect(stateOf().seen).toEqual(['src/a.js']);
  });

  describe('state-file retention', () => {
    const dir = () => path.join(root, '.ukit/storage/cache/edit-hints');
    const seed = (names, ageDays) => {
      fs.mkdirSync(dir(), { recursive: true });
      for (const n of names) {
        fs.writeFileSync(path.join(dir(), n), '{}');
        const t = new Date(Date.now() - ageDays * 864e5);
        fs.utimesSync(path.join(dir(), n), t, t);
      }
    };
    const settle = async (pred) => { for (let i = 0; i < 100 && !pred(); i += 1) await new Promise((r) => setTimeout(r, 20)); };
    const oldCount = () => fs.readdirSync(dir()).filter((n) => n.startsWith('old')).length;
    const many = (prefix, n) => Array.from({ length: n }, (_, i) => `${prefix}${i}.main.json`);

    it('removes old own-pattern files beyond 64 entries; keeps fresh, foreign and the new file', async () => {
      seed(many('old', 40), 30);
      seed(many('fresh', 30), 0);
      seed(['notes.txt', 'a.b.c.json', 'x.json.123.tmp'], 30);
      const out = await run(payload('src/a.js'));
      expect(out.stdout).not.toBe('');
      await settle(() => oldCount() <= 8);
      await new Promise((r) => setTimeout(r, 100));
      const left = fs.readdirSync(dir());
      expect(oldCount()).toBe(8); // 32 deleted max per run
      expect(left).toEqual(expect.arrayContaining([...many('fresh', 30), 'notes.txt', 'a.b.c.json', 'x.json.123.tmp', 's1.main.json']));
    });

    it('does nothing at or below the threshold', async () => {
      seed(many('old', 10), 30);
      await run(payload('src/a.js'));
      await new Promise((r) => setTimeout(r, 150));
      expect(oldCount()).toBe(10);
    });

    it('still emits the hint when the directory cannot be pruned', async () => {
      seed(many('old', 70), 30);
      fs.chmodSync(dir(), 0o500);
      try {
        const out = await run(payload('src/a.js'));
        expect(out.code).toBe(0);
        await new Promise((r) => setTimeout(r, 150));
        expect(oldCount()).toBe(70);
        expect(JSON.parse(out.stdout).hookSpecificOutput.additionalContext).toContain('[UKit edit-graph]');
      } finally { fs.chmodSync(dir(), 0o700); }
    });
  });

  it('prints plain text under omp', async () => {
    const out = await run(payload('src/a.js', { ukit_harness: 'omp' }));
    expect(out.stdout.startsWith('[UKit edit-graph] src/a.js')).toBe(true);
    expect(() => JSON.parse(out.stdout)).toThrow();
  });
});

describe('through the real chain runner', () => {
  const runner = () => path.join(root, '.claude/ukit/runtime/hook-chain-runner.mjs');
  const install = () => {
    fs.cpSync(path.join(TPL, 'ukit'), path.join(root, '.claude/ukit'), { recursive: true });
    fs.mkdirSync(path.join(root, '.claude/hooks'), { recursive: true });
    fs.copyFileSync(path.join(TPL, 'hooks/edit-hint.mjs'), path.join(root, '.claude/hooks/edit-hint.mjs'));
    setTask('task-1');
  };
  const chain = (steps, p) => spawnSync('node', [runner(), '--emit-verdict', '-', ...steps], {
    input: JSON.stringify(p), encoding: 'utf8', timeout: 60000,
  });

  it('merges an earlier systemMessage and the hint into ONE valid JSON document', () => {
    install();
    write('.claude/hooks/early.sh', '#!/bin/bash\ncat >/dev/null\necho \'{"systemMessage":"early note"}\'\n');
    fs.chmodSync(path.join(root, '.claude/hooks/early.sh'), 0o755);
    const res = chain([`${root}/.claude/hooks/early.sh:8`, `${root}/.claude/hooks/edit-hint.mjs:8`], payload('src/a.js'));
    expect(res.status).toBe(0);
    const doc = JSON.parse(res.stdout);
    expect(doc.systemMessage).toBe('early note');
    expect(doc.hookSpecificOutput.additionalContext).toContain('[UKit edit-graph] src/a.js');
  });

  it('hint alone is not treated as a verdict owner and later steps still run', () => {
    install();
    write('.claude/hooks/late.sh', '#!/bin/bash\ncat >/dev/null\necho \'{"systemMessage":"late note"}\'\n');
    fs.chmodSync(path.join(root, '.claude/hooks/late.sh'), 0o755);
    const res = chain([`${root}/.claude/hooks/edit-hint.mjs:8`, `${root}/.claude/hooks/late.sh:8`], payload('src/a.js'));
    const doc = JSON.parse(res.stdout);
    expect(doc.systemMessage).toBe('late note');
    expect(doc.hookSpecificOutput.additionalContext).toContain('tpl/a.js');
  });

  it('joins two additionalContext documents with a newline', () => {
    install();
    const two = '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"second"}}';
    write('.claude/hooks/ctx.sh', `#!/bin/bash\ncat >/dev/null\necho '${two}'\n`);
    fs.chmodSync(path.join(root, '.claude/hooks/ctx.sh'), 0o755);
    const res = chain([`${root}/.claude/hooks/edit-hint.mjs:8`, `${root}/.claude/hooks/ctx.sh:8`], payload('src/a.js'));
    const ctx = JSON.parse(res.stdout).hookSpecificOutput.additionalContext;
    expect(ctx).toContain('[UKit edit-graph]');
    expect(ctx.endsWith('\nsecond')).toBe(true);
  });

  it('an earlier plain-text safe-patch OK line does not break the single JSON document', () => {
    install();
    write('.claude/hooks/pv.sh', '#!/bin/bash\ncat >/dev/null\necho "[ukit-safe-patch] OK: \'src/a.js\' delta changedLines=1, hunks=1."\n');
    fs.chmodSync(path.join(root, '.claude/hooks/pv.sh'), 0o755);
    const res = chain([`${root}/.claude/hooks/pv.sh:8`, `${root}/.claude/hooks/edit-hint.mjs:8`], payload('src/a.js'));
    const doc = JSON.parse(res.stdout);
    expect(doc.hookSpecificOutput.additionalContext).toContain('[UKit edit-graph]');
    expect(doc.hookSpecificOutput.additionalContext).toContain('[ukit-safe-patch] OK');
  });

  it('the REAL post-edit-verify step (with a real backup) plus the hint yields one valid JSON document', () => {
    install();
    const rel = '.claude/hooks/zz.sh';
    const before = 'line\n'.repeat(5);
    write(rel, before);
    write('tests/zz.test.js', 't');
    graph({ [rel]: { m: [{ p: 'tpl/zz.sh', k: 'twin' }], t: ['tests/zz.test.js'] }, 'tpl/zz.sh': { m: [{ p: rel, k: 'twin' }], t: [] } });
    const env = { ...process.env, CLAUDE_PROJECT_DIR: root };
    const abs = path.join(root, rel);
    const p = payload(rel);
    // Run the step from the sandbox: the chain runner derives projectRoot from the script path, so a
    // template-path step would write hook-latency telemetry into template_project/.ukit.
    fs.mkdirSync(path.join(root, '.claude/hooks'), { recursive: true });
    fs.copyFileSync(path.join(TPL, 'hooks/pre-edit-backup.mjs'), path.join(root, '.claude/hooks/pre-edit-backup.mjs'));
    const backup = spawnSync('node', [runner(), '--emit-verdict', '-', `${root}/.claude/hooks/pre-edit-backup.mjs:8`], { input: JSON.stringify({ ...p, hook_event_name: 'PreToolUse' }), env, encoding: 'utf8' });
    expect(backup.status).toBe(0);
    fs.writeFileSync(abs, before.replace('line', 'LINE'));
    for (const f of ['post-edit-verify.sh', 'record-execution.mjs', 'task-watchdog.sh']) fs.copyFileSync(path.join(TPL, 'hooks', f), path.join(root, '.claude/hooks', f));
    for (const f of ['post-edit-verify.sh', 'task-watchdog.sh']) fs.chmodSync(path.join(root, '.claude/hooks', f), 0o755);
    const steps = ['post-edit-verify.sh', 'record-execution.mjs', 'task-watchdog.sh', 'edit-hint.mjs'].map((f) => `${root}/.claude/hooks/${f}:8`);
    const res = spawnSync('node', [runner(), '--emit-verdict', '-', ...steps], { input: JSON.stringify(p), env, encoding: 'utf8', timeout: 60000 });
    const doc = JSON.parse(res.stdout);
    expect(doc.hookSpecificOutput.additionalContext).toContain('[UKit edit-graph]');
    expect(JSON.stringify(doc)).not.toContain('[ukit-safe-patch] OK'); // success is silent
  });

  it('a pretty-printed block verdict beside plain text and a hint document is left byte-identical', () => {
    install();
    const ctx = '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"hint"}}';
    const body = `a plain line\n{\n  "decision": "block",\n  "reason": "stop"\n}\n${ctx}\n`;
    write('.claude/hooks/pp.txt', body);
    write('.claude/hooks/pp.sh', `#!/bin/bash\ncat >/dev/null\ncat "${root}/.claude/hooks/pp.txt"\n`);
    fs.chmodSync(path.join(root, '.claude/hooks/pp.sh'), 0o755);
    const res = chain([`${root}/.claude/hooks/pp.sh:8`], payload('src/a.js'));
    expect(res.stdout).toBe(body);
  });

  it('a top-level decision:block next to a PostToolUse context stops the chain and keeps the block document', () => {
    install();
    const blk = '{"decision":"block","reason":"stop","hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":"x"}}';
    write('.claude/hooks/blk.sh', `#!/bin/bash\ncat >/dev/null\necho '${blk}'\n`);
    write('.claude/hooks/after.sh', `#!/bin/bash\ncat >/dev/null\ntouch "${root}/after-ran"\n`);
    for (const f of ['blk.sh', 'after.sh']) fs.chmodSync(path.join(root, '.claude/hooks', f), 0o755);
    const res = chain([`${root}/.claude/hooks/blk.sh:8`, `${root}/.claude/hooks/after.sh:8`], payload('src/a.js'));
    expect(res.stdout).toBe(`${blk}\n`);
    expect(fs.existsSync(path.join(root, 'after-ran'))).toBe(false);
  });

  it('a real PreToolUse deny still owns the verdict and stops the chain', () => {
    install();
    const deny = '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"nope"}}';
    write('.claude/hooks/deny.sh', `#!/bin/bash\ncat >/dev/null\necho '${deny}'\n`);
    write('.claude/hooks/after.sh', `#!/bin/bash\ncat >/dev/null\ntouch "${root}/after-ran"\n`);
    for (const f of ['deny.sh', 'after.sh']) fs.chmodSync(path.join(root, '.claude/hooks', f), 0o755);
    const res = chain([`${root}/.claude/hooks/deny.sh:8`, `${root}/.claude/hooks/after.sh:8`], payload('src/a.js'));
    expect(res.status).toBe(0);
    expect(JSON.parse(res.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
    expect(fs.existsSync(path.join(root, 'after-ran'))).toBe(false);
  });

  it('a deny followed by a trailing log line still owns the verdict byte-for-byte', () => {
    install();
    const deny = '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"nope"}}';
    write('.claude/hooks/dl.sh', `#!/bin/bash\ncat >/dev/null\necho '${deny}'\necho 'trailing log'\n`);
    write('.claude/hooks/after.sh', `#!/bin/bash\ncat >/dev/null\ntouch "${root}/after-ran"\n`);
    for (const f of ['dl.sh', 'after.sh']) fs.chmodSync(path.join(root, '.claude/hooks', f), 0o755);
    const res = chain([`${root}/.claude/hooks/dl.sh:8`, `${root}/.claude/hooks/after.sh:8`], payload('src/a.js'));
    expect(res.status).toBe(0);
    expect(res.stdout).toBe(`${deny}\ntrailing log\n`);
    expect(fs.existsSync(path.join(root, 'after-ran'))).toBe(false);
  });

  it('a context-only UserPromptSubmit document is advisory: later steps run and their text merges (v5)', () => {
    install();
    const ctx = '{"hookSpecificOutput":{"hookEventName":"UserPromptSubmit","additionalContext":"capture ctx"}}';
    write('.claude/hooks/router.sh', `#!/bin/bash\ncat >/dev/null\necho '[ukit-skill-router] Route: task=x'\n`);
    write('.claude/hooks/ups.sh', `#!/bin/bash\ncat >/dev/null\necho '${ctx}'\n`);
    write('.claude/hooks/after.sh', `#!/bin/bash\ncat >/dev/null\ntouch "${root}/after-ran"\n`);
    for (const f of ['router.sh', 'ups.sh', 'after.sh']) fs.chmodSync(path.join(root, '.claude/hooks', f), 0o755);
    const res = chain([`${root}/.claude/hooks/router.sh:8`, `${root}/.claude/hooks/ups.sh:8`, `${root}/.claude/hooks/after.sh:8`], { ...payload('src/a.js'), hook_event_name: 'UserPromptSubmit' });
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout).hookSpecificOutput;
    expect(out.hookEventName).toBe('UserPromptSubmit');
    expect(out.additionalContext).toContain('[ukit-skill-router] Route: task=x');
    expect(out.additionalContext).toContain('capture ctx');
    expect(fs.existsSync(path.join(root, 'after-ran'))).toBe(true);
  });

  it('a truncated child carrying the marker is not a decision (fail-closed gate skipped)', () => {
    install();
    // Killed mid-write: marker printed, then hangs past its 1s budget. A later
    // fail-closed .mjs gate is never reached, so the chain must still fail closed.
    write('.claude/hooks/trunc.sh', '#!/bin/bash\ncat >/dev/null\nprintf \'{"hookSpecificOutput":{"permissionDec\'\nsleep 30\n');
    fs.chmodSync(path.join(root, '.claude/hooks/trunc.sh'), 0o755);
    write('.claude/hooks/block-dangerous.mjs', 'export async function runHook(){return {code:0,stdout:"",stderr:""};}\n');
    const res = chain([`${root}/.claude/hooks/trunc.sh:1`, `${root}/.claude/hooks/block-dangerous.mjs:8`], payload('src/a.js'));
    expect(res.status).toBe(2);
    expect(res.stdout).not.toContain('permissionDecision":"');
  });
});
