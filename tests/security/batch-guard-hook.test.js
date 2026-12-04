import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runHook } from '../../template_project/.claude/hooks/security-batch-guard.mjs';
import * as B from '../../template_project/.claude/ukit/security/batch.mjs';
import { makeRepo, rm, wr } from './_fixture.js';

let root;
afterEach(() => { if (root) rm(root); root = null; });

const call = (tool, file, env = {}) => runHook({ payload: { tool_name: tool, tool_input: { file_path: file } }, projectRoot: root, env: { CLAUDE_PROJECT_DIR: root, ...env } });
function activate() {
  root = makeRepo();
  const b = B.saveBatch(root, B.proposeBatches([{ id: 'F1', file: 'src/routes/user.js', status: 'open' }], { root }).batches[0]);
  B.approveBatch(root, b.id, { by: 'owner', hash: b.hash }); B.startBatch(root, b.id);
}

describe('security-batch-guard hook', () => {
  it('no active batch: fast no-op pass for every tool', async () => {
    root = makeRepo();
    for (const t of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit']) expect(await call(t, path.join(root, 'src/core/engine.js'))).toEqual({ code: 0, stdout: '', stderr: '' });
  });
  it.each(['Edit', 'Write', 'MultiEdit'])('%s on a protected file is denied while a batch is active', async (t) => {
    activate();
    const r = await call(t, path.join(root, 'src/core/engine.js'));
    expect(r.code).toBe(0);
    expect(JSON.parse(r.stdout).hookSpecificOutput.permissionDecision).toBe('deny');
    expect(r.stderr).toMatch(/^BLOCKED:/);
  });
  it('under the chain runner a denial exits 2', async () => {
    activate();
    expect((await call('Write', path.join(root, 'src/core/engine.js'), { UKIT_HOOK_CHAIN_RUNNER: '1' })).code).toBe(2);
  });
  it('allowlisted unprotected file passes; NotebookEdit uses notebook_path', async () => {
    activate();
    expect((await call('Edit', path.join(root, 'src/routes/user.js'))).code).toBe(0);
    const r = await runHook({ payload: { tool_name: 'NotebookEdit', tool_input: { notebook_path: path.join(root, 'src/core/n.ipynb') } }, env: { CLAUDE_PROJECT_DIR: root } });
    expect(r.stderr).toMatch(/BLOCKED/);
  });
  it('non-mutating tools and missing target path', async () => {
    activate();
    expect((await call('Read', path.join(root, 'src/core/engine.js'))).code).toBe(0);
    const r = await runHook({ payload: { tool_name: 'Edit', tool_input: {} }, env: { CLAUDE_PROJECT_DIR: root } });
    expect(r.stderr).toMatch(/no-target-path/);
  });
  it('corrupt batch store fails closed while active', async () => {
    activate();
    wr(root, '.ukit/storage/security/active-batch.json', 'garbage');
    expect((await call('Edit', path.join(root, 'src/routes/user.js'))).stderr).toMatch(/BLOCKED/);
  });
  it('is registered in the template settings chain, omp bridge, runner fail-closed set and manifest', () => {
    const R = path.resolve(import.meta.dirname, '../..');
    const read = (p) => fs.readFileSync(path.join(R, p), 'utf8');
    expect(read('template_project/.claude/settings.json').match(/security-batch-guard\.mjs/g).length).toBe(2);
    expect(read('template_project/.omp/hooks/pre/ukit-bridge.js').match(/security-batch-guard\.mjs/g).length).toBeGreaterThanOrEqual(3);
    expect(read('template_project/.claude/ukit/runtime/hook-chain-runner.mjs')).toContain("'security-batch-guard.mjs'");
    expect(read('manifests/platform.full.yaml')).toContain('hook-security-batch-guard-module');
  });
  it('runs through the real hook-chain-runner and blocks a protected write', () => {
    activate();
    const R = path.resolve(import.meta.dirname, '../..');
    // the runner derives the project root from the hook path, so mirror the shipped layout into the temp project
    fs.cpSync(path.join(R, 'template_project/.claude/ukit/runtime'), path.join(root, '.claude/ukit/runtime'), { recursive: true });
    fs.cpSync(path.join(R, 'template_project/.claude/ukit/security'), path.join(root, '.claude/ukit/security'), { recursive: true });
    fs.mkdirSync(path.join(root, '.claude/hooks'), { recursive: true });
    fs.copyFileSync(path.join(R, 'template_project/.claude/hooks/security-batch-guard.mjs'), path.join(root, '.claude/hooks/security-batch-guard.mjs'));
    const runner = path.join(root, '.claude/ukit/runtime/hook-chain-runner.mjs');
    const hook = path.join(root, '.claude/hooks/security-batch-guard.mjs');
    const payload = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input: { file_path: path.join(root, 'src/core/engine.js'), content: 'x' } });
    const res = spawnSync('node', [runner, '--emit-verdict', '-', `${hook}:8`], { input: payload, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root }, cwd: root, timeout: 30000 });
    expect(res.stdout, res.stderr).toContain('"permissionDecision":"deny"');
    expect(res.stdout).toContain('security batch guard');
  });
  it('multi-path edit (omp paths[]) is denied when any path is denied', async () => {
    activate();
    const r = await runHook({ payload: { tool_name: 'Edit', tool_input: { file_path: path.join(root, 'src/routes/user.js'), paths: [path.join(root, 'src/routes/user.js'), path.join(root, 'src/core/engine.js')] } }, env: { CLAUDE_PROJECT_DIR: root } });
    expect(r.stderr).toMatch(/BLOCKED/);
  });
  it('guard works when its own install path contains a space', async () => {
    activate();
    const holder = fs.mkdtempSync(path.join(os.tmpdir(), 'sec guard '));
    try {
      const src = path.resolve('template_project/.claude');
      fs.cpSync(path.join(src, 'ukit'), path.join(holder, '.claude/ukit'), { recursive: true });
      fs.mkdirSync(path.join(holder, '.claude/hooks'), { recursive: true });
      fs.copyFileSync(path.join(src, 'hooks/security-batch-guard.mjs'), path.join(holder, '.claude/hooks/security-batch-guard.mjs'));
      const hook = pathToFileURL(path.join(holder, '.claude/hooks/security-batch-guard.mjs')).href;
      const probe = (file) => spawnSync(process.execPath, ['--input-type=module', '-e', `import { runHook } from ${JSON.stringify(hook)}; const r = await runHook({ payload: { tool_name: 'Edit', tool_input: { file_path: ${JSON.stringify(path.join(root, file))} } }, env: { CLAUDE_PROJECT_DIR: ${JSON.stringify(root)} } }); process.stdout.write(r.stderr);`], { encoding: 'utf8' }).stdout;
      expect(probe('src/routes/user.js')).toBe('');
      expect(probe('src/core/engine.js')).toMatch(/BLOCKED: .*write refused \((?!guard-error)/);
    } finally { fs.rmSync(holder, { recursive: true, force: true }); }
  });
});
