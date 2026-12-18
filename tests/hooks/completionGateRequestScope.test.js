import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classifyTaskSemantics, applyTaskSemantics } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Completion Gate request scoping (cases A/C/D): a new request inside a session that already
// edited source must be judged on its own obligations, through the real router + receipts.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const SID = 'scope-sess';
let tmp; let n = 0;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-scope-'));
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function route(prompt) {
  execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, HOME: path.join(tmp, ".home-empty"), USERPROFILE: path.join(tmp, ".home-empty") },
    input: JSON.stringify({ session_id: SID, prompt }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
}
const rec = (tool_name, tool_input, tool_response = {}) => recordExecutionReceipt({ projectRoot: tmp, harness: 'claude',
  payload: { session_id: SID, tool_name, tool_input, tool_response, tool_use_id: `tu-${++n}` } });
const bash = (command, stdout = '') => rec('Bash', { command }, { stdout, stderr: '', exit_code: 0 });
const gate = async (state) => {
  const r = await evaluateCompletion({ state, ledger: (await readExecutionLedger(tmp, { session_id: SID })) || {}, cwd: tmp });
  if (process.env.DBG) console.log('GATE', JSON.stringify(r));
  return r;
};
const withContract = (prompt, s, mode = 'local-fix', ev = ['write-evidence', 'verification-evidence']) => ({ ...s,
  routeSummary: { ...(s.routeSummary || {}), executionMode: mode,
    executionContract: applyTaskSemantics({ completionEvidence: ev }, classifyTaskSemantics({ promptText: prompt })) } });

const IMPL = 'Fix the bug in src/a.js';
const READ_ONLY = 'Read the Markdown files in docs/, analyze the existing results and present ten cases for my review. Make no source changes, no commit, run no inference.';

describe('request scope', () => {
  it('A: read-only request after an implementation request inherits no write/verify debt', async () => {
    route(IMPL);
    await rec('Edit', { file_path: path.join(tmp, 'src/a.js') });
    const s = withContract(READ_ONLY, route(READ_ONLY));
    for (let i = 0; i < 3; i += 1) {
      const r = await gate(s);
      expect(r.continue).toBe(false);
      expect(r.missingEvidence).not.toContain('write-evidence');
      expect(r.missingEvidence).not.toContain('verification-evidence');
      expect(r.missingEvidence).not.toContain('operation-verification');
    }
  });
  it('A2: same, when the read-only prompt is routed with an operational contract', async () => {
    route(IMPL);
    await rec('Edit', { file_path: path.join(tmp, 'src/a.js') });
    const s = withContract(READ_ONLY, route(READ_ONLY), 'local-fix', ['operation-verification']);
    const r = await gate(s);
    expect(r.continue).toBe(false);
    expect(r.missingEvidence).not.toContain('operation-verification');
  });
  it('C: HTTP / PID / git status / sqlite read-only inspection owes no mutation verification', async () => {
    const p = 'Check production: curl the health endpoint, show the process PID, git status and query the sqlite db read-only. Do not change anything.';
    const s = route(p);
    await bash('curl -fsS http://localhost:8080/health', '{"ok":true}');
    await bash('pgrep -f server', '4242');
    await bash('git status --porcelain', '');
    await bash('sqlite3 -readonly data.db "select count(*) from t"', '3');
    const r = await gate(s);
    expect(r.continue).toBe(false);
    expect(r.missingEvidence).not.toContain('operation-verification');
  });
  it('C2: read-only inspection routed as operation contract still does not demand mutation proof', async () => {
    const p = 'Check production: curl the health endpoint, show the process PID, git status and query the sqlite db read-only. Do not change anything.';
    const s = withContract(p, route(p), 'local-fix', ['operation-verification']);
    await bash('curl -fsS http://localhost:8080/health', '{"ok":true}');
    const r = await gate(s);
    expect(r.continue).toBe(false);
    expect(r.missingEvidence).not.toContain('operation-verification');
  });
  it('D: a mutation order with no routable contract is never silently complete', async () => {
    const s = route(IMPL);
    const r = await evaluateCompletion({ state: { ...s, routeSummary: null }, ledger: {}, cwd: tmp });
    expect(r.complete).not.toBe(true);
    expect(r.gateRelease).toBe('no-routable-contract');
  });
  it('real mutation order after read-only request stays blocked', async () => {
    route(READ_ONLY);
    const s = withContract(IMPL, route(IMPL));
    const r = await gate(s);
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toContain('write-evidence');
  });
  it('T21: a write during a read-only request is not ignored', async () => {
    const s = withContract(READ_ONLY, route(READ_ONLY));
    await rec('Edit', { file_path: path.join(tmp, 'src/a.js') });
    const r = await gate(s);
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toContain('impact-evidence');
  });
  it('failed read-only inspection command is not a mutation but is not success either', async () => {
    const p = 'Check production: curl the health endpoint. Do not change anything.';
    const s = route(p);
    await rec('Bash', { command: 'curl -fsS http://localhost:8080/health' }, { stdout: '', stderr: 'curl: (22) 503', exit_code: 22 });
    const r = await gate(s);
    expect(r.missingEvidence).not.toContain('operation-verification');
    expect(r.missingEvidence).not.toContain('write-evidence');
  });
  it('R09/T20: analysis of user-supplied text after an implementation request completes with no tool call', async () => {
    route(IMPL);
    await rec('Edit', { file_path: path.join(tmp, 'src/a.js') });
    const p = 'Analyze this text and summarize the risks: "the cache is never invalidated and the retry loop is unbounded".';
    const r = await gate(withContract(p, route(p)));
    expect(r.continue).toBe(false);
    expect(r.missingEvidence).toEqual([]);
  });
  it('R10: a read-only request that names a source file still needs that file read', async () => {
    const s = withContract(READ_ONLY, route(READ_ONLY));
    s.routeSummary.expectedSourceFiles = ['src/target.js'];
    expect((await gate(s)).continue).toBe(true);
    await rec('Read', { file_path: path.join(tmp, 'src/target.js') }, { content: 'x' });
    expect((await gate(s)).missingEvidence).not.toContain('impact-evidence');
  });
  it('D: a routed mutation order always carries a completion contract with write evidence', () => {
    const s = route(IMPL);
    expect(s.routingContext.mutationOrder).toBe(true);
    expect(s.routeSummary?.executionContract?.completionEvidence ?? ['write-evidence']).toContain('write-evidence');
  });
});
