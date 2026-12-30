// An advisory hook chain (PostToolUse, Stop, SessionStart...: no fail-closed gate) that is handed a
// cut-off, BOM-prefixed or unparseable payload must degrade to exit 0 — never exit 1 with a
// `{"results":[],"wrapperError":...}` document, which the host shows as a hook error. A PostToolUse
// Edit/Write payload carries the whole original file, so a ~1 MB file crosses the 2 MiB staging bound.
// Plan: unit, 4 cases, one tmp project per case, removed in afterEach.
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');
const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

// <tmp>/.claude/hooks/advisory.mjs: the runner resolves the project root from the first script.
function advisoryStep() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-degraded-'));
  dirs.push(root);
  const hooks = path.join(root, '.claude', 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  const step = path.join(hooks, 'advisory.mjs');
  fs.writeFileSync(step, "export async function runHook() { return { code: 0, stdout: 'ran', stderr: '' }; }\n");
  return { root, step };
}
const run = (root, step, input) => spawnSync('node', [RUNNER, '--emit-verdict', '-', `${step}:5`], {
  input, encoding: 'utf8', timeout: 20000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, CLAUDE_PROJECT_DIR: root },
});
const post = (extra = '') => JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_input: {}, tool_response: { originalFile: extra } });

describe('advisory chain with a degraded payload', () => {
  it('a payload past the 2 MiB staging bound exits 0 with a notice, not wrapperError', () => {
    const { root, step } = advisoryStep();
    const res = run(root, step, post('x\n'.repeat(1_300_000)));
    expect(res.status).toBe(0);
    expect(res.stdout).not.toContain('wrapperError');
    expect(JSON.parse(res.stdout).systemMessage).toContain('cut off');
  });
  it('a UTF-8 BOM before the JSON is ignored and the step still runs', () => {
    const { root, step } = advisoryStep();
    const res = run(root, step, `\uFEFF${post()}`);
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('ran');
  });
  it('text that is not JSON exits 0 with a notice', () => {
    const { root, step } = advisoryStep();
    const res = run(root, step, 'not json at all {');
    expect(res.status).toBe(0);
    expect(res.stdout).not.toContain('wrapperError');
    expect(JSON.parse(res.stdout).systemMessage).toContain('not valid JSON');
  });
  it('a valid payload is untouched', () => {
    const { root, step } = advisoryStep();
    const res = run(root, step, post());
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('ran');
  });
});
