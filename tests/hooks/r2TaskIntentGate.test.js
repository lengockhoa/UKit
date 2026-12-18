import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classifyTaskSemantics, applyTaskSemantics } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// R2 (RC-A): task intent / mutation semantics, non-source operation evidence, and Stop-gate
// consistency, exercised through the real UserPromptSubmit router + PostToolUse receipts.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const SID = 'r2-sess';
let tmp;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r2-'));
  fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
  fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function route(prompt, sessionId = SID) {
  execFileSync(HOOK, [], { cwd: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp },
    input: JSON.stringify({ session_id: sessionId, prompt }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
  return JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
}
let n = 0;
const bash = (command, stdout = '', extra = {}) => recordExecutionReceipt({ projectRoot: tmp, harness: 'claude',
  payload: { session_id: SID, tool_name: 'Bash', tool_input: { command }, tool_response: { stdout, stderr: '', exit_code: 0 }, tool_use_id: `tu-${++n}`, ...extra } });
const gate = async (state, sessionId = SID) => evaluateCompletion({ state, ledger: (await readExecutionLedger(tmp, { session_id: sessionId })) || {}, cwd: tmp });
const kind = (s) => s.routeSummary?.executionContract?.taskKind;
// A bare temp project has no index, so the router stamps routingContext only. Build the
// mutating-lane contract the way the router does (shipped classifier) on the routed state.
const withContract = (prompt, s, mode = 'local-fix') => ({ ...s, routeSummary: { ...(s.routeSummary || {}), executionMode: mode,
  executionContract: applyTaskSemantics({ completionEvidence: ['write-evidence', 'verification-evidence'] }, classifyTaskSemantics({ promptText: prompt })) } });

const VI_FORENSIC = `UKit P1 — ROUND 1/10

ROUND HIỆN TẠI: R1 — FORENSIC EVIDENCE ONLY.

Chưa sửa source ở round này. Hãy kiểm tra source UKit thực tế, đối chiếu log, tái hiện có kiểm soát và trả về evidence.

HARD CONSTRAINTS
1. Không sửa bất kỳ file nào thuộc UNIC-Decision.
2. Không restart Decision, Docker.
3. Không tạo dummy edits.

Không viết roadmap, không triển khai tính năng mới.
Không sửa source trong R1.

Sau R1 phải dừng và gửi evidence. Fix strategy cho R2 onward: implement minimal correction.`;

describe('R2 Fix A — task intent', () => {
  it('1: Vietnamese forensic prompt with sửa/fix/implement inside negated or deferred clauses is not a mutation', () => {
    expect(route(VI_FORENSIC).routingContext.mutationOrder).toBe(false);
  });
  it('2: English audit-only prompt describing future implementation is not a mutation', () => {
    const s = route('Audit only: describe how we would later implement and fix the hook. Do not edit anything.');
    expect(s.routingContext.mutationOrder).toBe(false);
  });
  it('6: "investigate and fix the bug" stays an implementation order', () => {
    const prompt = 'Investigate and fix the bug in src/a.js';
    expect(route(prompt).routingContext.mutationOrder).toBe(true);
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind).toBe('CODE_IMPLEMENTATION');
  });
  it('7: "fix source then deploy" keeps write evidence (MIXED), not downgraded', () => {
    const c = applyTaskSemantics({ completionEvidence: ['write-evidence', 'verification-evidence'] }, classifyTaskSemantics({ promptText: 'Fix src/a.js then deploy it to production' }));
    expect(c.taskKind).toBe('MIXED');
    expect(c.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'operation-verification']));
  });
});

describe('R2 Fix C — stop gate consistency for read-only tasks', () => {
  it('3/12: a read-only status report ends with no write evidence and no continuation', async () => {
    const s = route('Check git status and report');
    const r = await gate(s);
    expect(r.continue).toBe(false);
    expect(r.missingEvidence).not.toContain('write-evidence');
  });
  it('12: a forensic investigation routed to a mutating lane releases at Stop (no Edit/Write demand, no loop)', async () => {
    const s = withContract(VI_FORENSIC, route(VI_FORENSIC), 'find-cause');
    for (let i = 0; i < 3; i += 1) {
      const r = await gate(s);
      expect(r.continue).toBe(false);
    }
  });
  it('8: a real implementation prompt without write/verification stays blocked', async () => {
    const p = 'Fix the bug in src/a.js';
    const s = withContract(p, route(p));
    const r = await gate(s);
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toEqual(expect.arrayContaining(['write-evidence']));
  });
  it('8b: an implementation prompt with an attempted write still needs verification', async () => {
    const p = 'Fix the bug in src/a.js';
    const s = withContract(p, route(p));
    await recordExecutionReceipt({ projectRoot: tmp, payload: { session_id: SID, tool_name: 'Edit', tool_input: { file_path: path.join(tmp, 'src/a.js') }, tool_response: {}, tool_use_id: 'e1' } });
    const r = await gate(s);
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toContain('verification-evidence');
  });
});

describe('R2 Fix B — operational evidence for git and deploy', () => {
  const GIT_PROMPT = 'Run git clean on the working tree, then git push origin main';
  it('4: native push + remote parity and clean authority completes without source edit', async () => {
    const git = (...args) => execFileSync('git', args, { cwd: tmp, encoding: 'utf8' });
    const remote = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r2-remote-'));
    try {
      execFileSync('git', ['init', '-q', '--bare', remote]);
      git('init', '-q', '-b', 'main');
      git('config', 'user.name', 'UKit Test'); git('config', 'user.email', 'test@example.invalid');
      fs.appendFileSync(path.join(tmp, '.git/info/exclude'), '.claude/\n.ukit/\n');
      git('commit', '--allow-empty', '-qm', 'fixture');
      git('remote', 'add', 'origin', remote);
      const s = route(GIT_PROMPT);
      expect(kind(s)).toBe('OPERATIONAL');
      await bash('git clean -fd', git('clean', '-fd'));
      const pushed = execFileSync('git', ['push', '-u', 'origin', 'main'], { cwd: tmp, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      await bash('git push -u origin main', pushed);
      await bash('git status --porcelain', git('status', '--porcelain'));
      expect((await gate(s)).complete).not.toBe(true); // local cleanliness cannot replace parity
      await bash('git ls-remote origin refs/heads/main', git('ls-remote', 'origin', 'refs/heads/main'));
      const r = await gate(s);
      expect(r).toMatchObject({ continue: false, complete: true });
      expect(r.gateRelease).toBe('native-operation-verified');
    } finally { fs.rmSync(remote, { recursive: true, force: true }); }
  });
  it('4b: a dirty `git status --porcelain` is not integrity proof', async () => {
    const s = route(GIT_PROMPT);
    await bash('git push origin main');
    await bash('git status --porcelain', ' M src/a.js\n');
    expect((await gate(s)).complete).not.toBe(true);
  });
  it('5: service restart + HTTP 200 check completes', async () => {
    const s = route('Restart the decision service and verify /v1/models returns 200');
    expect(kind(s)).toBe('OPERATIONAL');
    await bash('docker compose restart decision');
    await bash('curl -fsS http://localhost:8080/v1/models', '{"data":[]}');
    expect(await gate(s)).toMatchObject({ continue: false, complete: true });
  });
  it('5b: restart alone (no runtime check) is not complete', async () => {
    const s = route('Restart the decision service and verify /v1/models returns 200');
    await bash('docker compose restart decision');
    expect((await gate(s)).complete).not.toBe(true);
  });
  it('9: failing verification (nonzero exit) is never recognized', async () => {
    const s = route('Restart the decision service and verify /v1/models returns 200');
    await bash('docker compose restart decision');
    await recordExecutionReceipt({ projectRoot: tmp, payload: { session_id: SID, tool_name: 'Bash', tool_input: { command: 'curl -fsS http://localhost:8080/v1/models' },
      tool_response: { stdout: '', stderr: 'curl: (22) 503', exit_code: 22 }, tool_use_id: 'f1' } });
    expect((await gate(s)).complete).not.toBe(true);
  });
  it('10: a pipeline / echo-masked exit status is unproven', async () => {
    const s = route('Restart the decision service and verify /v1/models returns 200');
    await bash('docker compose restart decision');
    await bash('curl -fsS http://localhost:8080/v1/models | head -c 10', '{"data":[]}');
    expect((await gate(s)).complete).not.toBe(true);
    await bash('curl -fsS http://localhost:8080/v1/models; echo exit=0', 'exit=0');
    expect((await gate(s)).complete).not.toBe(true);
  });
  it('11: receipts from another session or another task do not satisfy the current prompt', async () => {
    const s = route(GIT_PROMPT);
    await recordExecutionReceipt({ projectRoot: tmp, payload: { session_id: 'other-sess', tool_name: 'Bash', tool_input: { command: 'git push origin main' }, tool_response: { stdout: '', exit_code: 0 }, tool_use_id: 'o1' } });
    await recordExecutionReceipt({ projectRoot: tmp, payload: { session_id: 'other-sess', tool_name: 'Bash', tool_input: { command: 'git status --porcelain' }, tool_response: { stdout: '', exit_code: 0 }, tool_use_id: 'o2' } });
    expect((await gate(s)).complete).not.toBe(true);
    // same session, evidence recorded for the first task must not carry to a new prompt
    await bash('git push origin main');
    await bash('git status --porcelain', '');
    const s2 = route('Restart the decision service and verify /v1/models returns 200');
    expect((await gate(s2)).complete).not.toBe(true);
  });
  it('a clean git status never substitutes for code verification', async () => {
    const p = 'Fix the bug in src/a.js';
    const s = withContract(p, route(p));
    await recordExecutionReceipt({ projectRoot: tmp, payload: { session_id: SID, tool_name: 'Edit', tool_input: { file_path: path.join(tmp, 'src/a.js') }, tool_response: {}, tool_use_id: 'e2' } });
    await bash('git status --porcelain', '');
    expect((await gate(s)).missingEvidence).toContain('verification-evidence');
  });
});
