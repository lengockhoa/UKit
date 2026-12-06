// Round 4 P1: task identity and evidence continuity across route refreshes. The route-task CLI must keep
// one taskInstanceId for repeated refreshes of the SAME request (so the ledger keeps its implementation
// and verification receipts) and mint a new one for a genuinely different request (so unrelated evidence
// stays rejected). No ledger record is ever copied between tasks.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { reuseOrMintTaskInstanceId } from '../../template_project/.claude/ukit/index/route-task.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CLI = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const STATE = (tmp) => path.join(tmp, '.claude', 'ukit', 'skill-router-state.json');
const SID = 'identity-sess';
let tmp; let n = 0;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-identity-'));
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src', 'a.js'), 'export const a = 1;\n');
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const env = () => ({ ...process.env, CLAUDE_PROJECT_DIR: tmp, HOME: path.join(tmp, '.home-empty'), USERPROFILE: path.join(tmp, '.home-empty') });
const hookRoute = (prompt) => {
  execFileSync(HOOK, [], { cwd: tmp, env: env(), input: JSON.stringify({ session_id: SID, prompt }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return JSON.parse(fs.readFileSync(STATE(tmp), 'utf8'));
};
const cliRoute = (...args) => {
  execFileSync('node', [CLI, '--root', tmp, '--session-id', SID, ...args], { cwd: tmp, env: env(), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return JSON.parse(fs.readFileSync(STATE(tmp), 'utf8'));
};
const rec = (tool_name, tool_input, tool_response = {}) => recordExecutionReceipt({ projectRoot: tmp, harness: 'claude',
  payload: { session_id: SID, tool_name, tool_input, tool_response, tool_use_id: `tu-${++n}` } });
const gate = async (state) => { const r = await evaluateCompletion({ state, ledger: (await readExecutionLedger(tmp, { session_id: SID })) || {}, cwd: tmp }); if (process.env.DBG) console.log('GATE', JSON.stringify({ id: state.taskInstanceId, mode: state.routeSummary?.executionMode, ev: state.routeSummary?.executionContract?.completionEvidence, r })); return r; };

const IMPL = 'Fix the bug in src/a.js';

describe('reuseOrMintTaskInstanceId (pure)', () => {
  const prev = (source, extra = {}, prompt = IMPL, id = 'task-prev') => ({ taskInstanceId: id, source, routingContext: { lastExplicitUserPromptText: prompt }, ...extra });
  const hookRefreshed = prev('task-route', { taskIdOrigin: 'hook' });
  const decide = (args) => reuseOrMintTaskInstanceId(args).id;
  it('reuses the id for the same prompt within a hook-owned turn, including after earlier CLI refreshes', () => {
    for (const previousState of [prev('skill-router'), prev('skill-router-provisional'), hookRefreshed]) {
      expect(reuseOrMintTaskInstanceId({ previousState, promptText: IMPL })).toEqual({ id: 'task-prev', origin: 'hook' });
    }
  });
  it('a CLI-only chain (no hook turn boundary) still treats an identical prompt as a repeated request', () => {
    expect(decide({ previousState: prev('task-route'), promptText: IMPL })).not.toBe('task-prev');
    expect(decide({ previousState: prev('someone-else'), promptText: IMPL })).not.toBe('task-prev');
  });
  it('mints a new id for a different prompt or with no previous state', () => {
    expect(decide({ previousState: hookRefreshed, promptText: 'Add a login page' })).not.toBe('task-prev');
    expect(decide({ previousState: {}, promptText: IMPL })).toMatch(/^task-[0-9a-f]{32}$/);
  });
  it('a prompt-less refresh (tool command / target) continues a hook-owned request; an empty call does not', () => {
    expect(decide({ previousState: hookRefreshed, promptText: '', targetFile: 'src/a.js' })).toBe('task-prev');
    expect(decide({ previousState: prev('skill-router'), promptText: '', commandText: 'yarn test' })).toBe('task-prev');
    expect(decide({ previousState: hookRefreshed, promptText: '' })).not.toBe('task-prev');
    expect(decide({ previousState: prev('task-route'), promptText: '', targetFile: 'src/a.js' })).not.toBe('task-prev');
  });
  it('a continue phrase keeps the id but ends the hook chain; a well-formed explicit id wins, a malformed one is ignored', () => {
    expect(reuseOrMintTaskInstanceId({ previousState: prev('task-route'), promptText: 'x', continuingTask: true })).toEqual({ id: 'task-prev', origin: null });
    expect(decide({ previousState: prev('task-route'), promptText: 'x', explicitId: 'task-explicit-1' })).toBe('task-explicit-1');
    expect(decide({ previousState: prev('task-route'), promptText: 'x', explicitId: '../../etc passwd' })).toMatch(/^task-[0-9a-f]{32}$/);
  });
});

describe('route-task CLI refresh keeps or mints identity (real process, isolated root)', () => {
  it('repeated refreshes of the same request keep one id (the second refresh used to mint a new one)', () => {
    const first = hookRoute(IMPL);
    const second = cliRoute(IMPL);
    const third = cliRoute(IMPL);
    const fourth = cliRoute('--target', 'src/a.js');
    expect(first.taskInstanceId).toBeTruthy();
    expect(second.taskInstanceId).toBe(first.taskInstanceId);
    expect(third.taskInstanceId).toBe(first.taskInstanceId);
    expect(fourth.taskInstanceId).toBe(first.taskInstanceId);
  });
  it('a different request mints a new id; its own hook turn then keeps that id across refreshes', () => {
    const first = hookRoute(IMPL);
    const reroutedOnly = cliRoute('Add a CSV export to the reports module');
    expect(reroutedOnly.taskInstanceId).not.toBe(first.taskInstanceId);
    const second = hookRoute('Add a CSV export to the reports module');
    expect(second.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(cliRoute('Add a CSV export to the reports module').taskInstanceId).toBe(second.taskInstanceId);
    expect(cliRoute('Add a CSV export to the reports module').taskInstanceId).toBe(second.taskInstanceId);
  });
  it('a CLI-only repeat of the same text is a repeated request (new id), and "continue" keeps the id but ends the chain', () => {
    const first = hookRoute(IMPL);
    const continued = cliRoute('Continue');
    expect(continued.taskInstanceId).toBe(first.taskInstanceId);
    expect(cliRoute(IMPL).taskInstanceId).not.toBe(first.taskInstanceId);
  });
});

describe('evidence follows the task across legitimate refreshes and never crosses tasks', () => {
  it('same-task refresh retains implementation + verification evidence', async () => {
    const s0 = hookRoute(IMPL);
    await rec('Edit', { file_path: path.join(tmp, 'src/a.js') });
    await rec('Bash', { command: 'yarn vitest run tests/a.test.js' }, { stdout: 'Tests 1 passed (1)', stderr: '', exit_code: 0 });
    const s1 = cliRoute(IMPL);
    const s2 = cliRoute(IMPL);
    expect(s1.taskInstanceId).toBe(s0.taskInstanceId);
    expect(s2.taskInstanceId).toBe(s0.taskInstanceId);
    const after = await gate(s2);
    // The refreshed contract is routed from the same request, so the receipts recorded before the
    // refresh still count: write + verification are accepted and nothing is rejected as foreign.
    expect(after.diagnostics.contract).toBe('CODE_IMPLEMENTATION');
    expect(after.diagnostics.acceptedEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    expect(after.diagnostics.rejectedEvidence).toEqual([]);
    expect(after.missingEvidence).not.toContain('write-evidence');
    expect(after.missingEvidence).not.toContain('verification-evidence');
  });
  it('cross-task refresh rejects the previous task\'s evidence (strict ownership, no copying)', async () => {
    const s0 = hookRoute(IMPL);
    await rec('Edit', { file_path: path.join(tmp, 'src/a.js') });
    await rec('Bash', { command: 'yarn vitest run tests/a.test.js' }, { stdout: 'Tests 1 passed (1)', stderr: '', exit_code: 0 });
    const s1 = cliRoute('Implement a retry helper in src/b.js with tests');
    expect(s1.taskInstanceId).not.toBe(s0.taskInstanceId);
    const r = await gate(s1);
    expect(r.diagnostics.acceptedEvidence).toEqual([]);
    expect(r.diagnostics.rejectedEvidence).toContain('ledger-task-ownership-mismatch');
    expect(r.missingEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
  });
});
