// Micro-fix #6: under `--emit-verdict` the runner replays every chain step's stdout. Several
// steps (post-edit-verify, record-execution, task-watchdog on PostToolUse:Edit) each emit their
// own `{"systemMessage":…}` document; concatenated they are two JSON objects back to back and
// Claude Code reports "Hook output looks like a JSON object but is not valid JSON".
// Contract: stdout is ONE parseable JSON document whenever every emitting step speaks JSON.
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project/.claude/ukit/runtime/hook-chain-runner.mjs');

let dirs = [];
afterEach(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); dirs = []; });

function chain(steps, { budgetMs = 5 } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-json-'));
  dirs.push(root);
  const hooks = path.join(root, '.claude', 'hooks');
  fs.mkdirSync(hooks, { recursive: true });
  const paths = steps.map((s, i) => {
    const p = path.join(hooks, `step${i}.mjs`);
    fs.writeFileSync(p, `export async function runHook() { return ${JSON.stringify({ code: 0, stderr: '', ...s })}; }\n`);
    return `${p}:${budgetMs}`;
  });
  const res = spawnSync('node', [RUNNER, '--emit-verdict', '{}', ...paths], { encoding: 'utf8', timeout: 20000 });
  return res;
}
const doc = (obj) => `${JSON.stringify(obj)}\n`;

describe('--emit-verdict stdout is one valid JSON document (micro-fix #6)', () => {
  it('RED: two steps each emitting systemMessage JSON merge into ONE parseable document', () => {
    const res = chain([
      { stdout: doc({ systemMessage: 'edit verify: file "a.js"\nnext line' }) },
      { stdout: doc({ systemMessage: 'watchdog: C:\\temp\\x and \'q\'' }) },
    ]);
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out.systemMessage).toBe('edit verify: file "a.js"\nnext line\nwatchdog: C:\\temp\\x and \'q\'');
  });

  it('three steps with an empty middle step still yield one document, order preserved', () => {
    const res = chain([
      { stdout: doc({ systemMessage: 'one' }) },
      { stdout: '' },
      { stdout: doc({ systemMessage: 'three' }) },
    ]);
    expect(JSON.parse(res.stdout).systemMessage).toBe('one\nthree');
  });

  it('one step emitting several JSON lines (ledger sweep messages) is merged too', () => {
    const res = chain([
      { stdout: doc({ systemMessage: 'a' }) + doc({ systemMessage: 'b' }) },
    ]);
    expect(JSON.parse(res.stdout).systemMessage).toBe('a\nb');
  });

  it('a single JSON step is replayed byte-for-byte', () => {
    const only = doc({ systemMessage: 'solo "q"\\' });
    expect(chain([{ stdout: only }]).stdout).toBe(only);
  });

  it('a block decision is never dropped or softened by the merge', () => {
    const res = chain([
      { stdout: doc({ systemMessage: 'advisory' }) },
      { stdout: doc({ decision: 'block', reason: 'stop here' }) },
    ]);
    const out = JSON.parse(res.stdout);
    expect(out.decision).toBe('block');
    expect(out.reason).toBe('stop here');
    expect(out.systemMessage).toBe('advisory');
  });

  it('continue:false wins over continue:true', () => {
    const res = chain([{ stdout: doc({ continue: false }) }, { stdout: doc({ continue: true, systemMessage: 'x' }) }]);
    expect(JSON.parse(res.stdout).continue).toBe(false);
  });

  it('plain-text context steps are NOT rewritten (policy/shape unchanged)', () => {
    const res = chain([{ stdout: 'plain context\n' }, { stdout: doc({ systemMessage: 'x' }) }]);
    expect(res.stdout).toBe(`plain context\n${doc({ systemMessage: 'x' })}`);
  });

  it('3.5.10: compress-output updatedToolOutput survives the merge with record-execution output', () => {
    const updatedToolOutput = { stdout: 'summary\n- Tee log: .ukit/storage/cache/tee/x.log', stderr: '', interrupted: false, isImage: false };
    const res = chain([
      { stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput } }) },
      { stdout: doc({ systemMessage: 'ledger note' }) },
      { stdout: doc({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: 'ctx' } }) },
    ]);
    expect(res.status).toBe(0);
    const out = JSON.parse(res.stdout);
    expect(out.hookSpecificOutput.updatedToolOutput).toEqual(updatedToolOutput);
    expect(out.hookSpecificOutput.additionalContext).toBe('ctx');
    expect(out.systemMessage).toBe('ledger note');
  });

  it('3.5.10: updatedToolOutput is context-only — the chain does not stop at it', () => {
    const res = chain([
      { stdout: JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: { stdout: 's', stderr: '', interrupted: false, isImage: false } } }) },
      { stdout: doc({ systemMessage: 'second step ran' }) },
    ]);
    const out = JSON.parse(res.stdout);
    expect(out.systemMessage).toBe('second step ran');
    expect(out.hookSpecificOutput.updatedToolOutput.stdout).toBe('s');
  });

  it('a timed-out step does not corrupt the surviving JSON output', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-json-to-'));
    dirs.push(root);
    const hooks = path.join(root, '.claude', 'hooks');
    fs.mkdirSync(hooks, { recursive: true });
    const ok = path.join(hooks, 'ok.mjs');
    const hang = path.join(hooks, 'hang.mjs');
    fs.writeFileSync(ok, `export async function runHook() { return { code: 0, stdout: ${JSON.stringify(doc({ systemMessage: 'ok' }))}, stderr: '' }; }\n`);
    fs.writeFileSync(hang, 'export async function runHook() { await new Promise(() => {}); }\n');
    const res = spawnSync('node', [RUNNER, '--emit-verdict', '{}', `${ok}:5`, `${hang}:1`], { encoding: 'utf8', timeout: 20000 });
    expect(res.status).toBe(0);
    expect(() => JSON.parse(res.stdout)).not.toThrow();
  });
});
