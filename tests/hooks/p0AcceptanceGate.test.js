// P0 acceptance gate: (2) multi-goal operational contracts, (3) milestone handback vs task obligation and
// classifier noise, (4) exactly ONE finite handback when continuation cannot progress. Missing evidence is
// never a pass: every release here is complete:false with the unmet obligation named.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion, setLedgerMessageEmitter } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { classifyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { normalizeEvaluatorStdout } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';
import { runSessionStop } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

const SID = 's-p0a';
const LEDGER_CLI = path.resolve('template_project/.claude/ukit/runtime/execution-ledger.mjs');
let repo; let root; let transcript; let n = 0;

const stateFile = () => path.join(root, '.claude', 'ukit', 'skill-router-state.json');
const writeState = (taskInstanceId, contract, prompt = 'implement the change and verify it') => fs.writeFileSync(stateFile(), JSON.stringify({
  sessionId: SID, requestKey: `r-${taskInstanceId}`, taskInstanceId,
  routingContext: { lastExplicitUserPromptText: prompt, mutationOrder: true },
  routeSummary: { executionMode: 'local-build', executionContract: contract },
}));
const rec = (payload) => recordExecutionReceipt({ projectRoot: root, harness: 'claude-code',
  payload: { session_id: SID, transcript_path: transcript, tool_use_id: `u${++n}`, ...payload } });
const bash = (command, response = { stdout: 'ok', stderr: '', interrupted: false }) => rec({ tool_name: 'Bash', tool_input: { command }, tool_response: response });
const ledger = () => readExecutionLedger(root, { session_id: SID });
const gate = async () => evaluateCompletion({ state: JSON.parse(fs.readFileSync(stateFile(), 'utf8')), ledger: await ledger(), cwd: root });
const stopCli = () => spawnSync(process.execPath, [LEDGER_CLI, '--evaluate-stop'], { cwd: root,
  env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: SID, transcript_path: transcript }), encoding: 'utf8' });
const firstLine = (out) => { const l = out.split('\n').find(Boolean); return l ? JSON.parse(l) : null; };

const gitGoal = { domain: 'git-integrity', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: ['push', 'commit'] };
const deployGoal = { domain: 'service-runtime', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: [], deployCommand: 'sync_server.sh' };
const multi = { taskKind: 'OPERATIONAL', completionEvidence: ['operation-verification'], operationGoal: gitGoal, operationGoals: [gitGoal, deployGoal] };
const deployOnly = { taskKind: 'OPERATIONAL', completionEvidence: ['operation-verification'], operationGoal: deployGoal };

beforeEach(() => {
  repo = makeGitRepo('ukit-p0a-'); root = repo.root;
  repo.commitFile('src.js', 'v1\n', 'init');
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  transcript = path.join(root, 'session.jsonl'); fs.writeFileSync(transcript, '');
  setLedgerMessageEmitter(() => {});
});
afterEach(() => { setLedgerMessageEmitter(null); fs.rmSync(root, { recursive: true, force: true }); });

describe('ISSUE 2: git + script deploy is ONE contract with two independent goals', () => {
  for (const prompt of ['Commit and push to origin, then deploy BAGuide via sync_server.sh',
    'Commit and push to origin, then deploy BAGuide via sync_server.sh. Tôi cho phép deploy.']) {
    it(`classifies both goals regardless of the authorization sentence: ${prompt.slice(-24)}`, () => {
      const c = classifyTaskSemantics({ promptText: prompt });
      expect(c.taskKind).toBe('OPERATIONAL');
      expect((c.operationGoals || []).map((g) => g.domain).sort()).toEqual(['git-integrity', 'service-runtime']);
      expect(c.operationGoal.domain).toBe(c.operationGoals[0].domain);
      expect(c.operationGoals.find((g) => g.domain === 'service-runtime').deployCommand).toBe('sync_server.sh');
    });
  }

  it('receipts route to every goal and one goal never stands in for another', async () => {
    writeState('t-multi', multi);
    await bash('bash sync_server.sh --deploy');
    await bash('curl -fsS https://example.test/health');
    const led = await ledger();
    expect(Object.values(led.operationBank || {}).some((e) => e?.mutation?.operation?.domain === 'service-runtime')).toBe(true);
    const deployed = await gate();
    expect(deployed.complete).not.toBe(true);
    expect(deployed.missingEvidence).toContain('operation-verification');
    await bash('git commit -m x');
    const after = await ledger();
    expect(Object.values(after.operationBank || {}).some((e) => e?.mutation?.operation?.domain === 'git-integrity')).toBe(true);
    expect((await gate()).complete).not.toBe(true); // no remote parity: git goal still unproven
  });
});

describe('ISSUE 2: stale goal lists are never trusted', () => {
  it('a list whose head is not the primary goal falls back to the primary alone', async () => {
    const { contractOperationGoals } = await import('../../template_project/.claude/ukit/runtime/operation-evidence.mjs');
    expect(contractOperationGoals(multi).map((g) => g.domain)).toEqual(['git-integrity', 'service-runtime']);
    expect(contractOperationGoals({ ...multi, operationGoal: { ...gitGoal, requiredTargets: ['commit'] } })).toHaveLength(1);
    expect(contractOperationGoals({ operationGoal: deployGoal, operationGoals: [gitGoal, deployGoal] })).toEqual([deployGoal]);
  });
});

describe('ISSUE 3: milestone handback vs task obligation; classifier noise', () => {
  it('(a) a deferred/conditional operation not attempted by this task hands back, complete:false, naming the obligation', async () => {
    writeState('t-defer', deployOnly, 'Khi đạt, chạy sync_server.sh theo quyền đã cấp. Sau deploy kiểm tra API và UI qua domain thật.');
    const r = await gate();
    expect(r).toMatchObject({ continue: false, complete: false, gateRelease: 'operation-not-attempted' });
    expect(r.reason).toContain('service-runtime');
    expect(r.reason).toContain('sync_server.sh');
    expect(r.missingEvidence).toContain('operation-verification');
  });

  it('(a) an unconditional unattempted operation gets one continuation, then a handback (real Stop CLI)', async () => {
    writeState('t-now', deployOnly, 'Deploy BAGuide via sync_server.sh now.');
    expect(stopCli().stdout).toContain('"decision":"block"');
    fs.writeFileSync(path.join(root, 'notes.txt'), 'progress but no deploy\n'); // progress, still no mutation
    const hb = firstLine(stopCli().stdout);
    expect(hb.decision).toBeUndefined();
    expect(hb.systemMessage).toContain('sync_server.sh');
    expect(hb.complete).toBe(false);
  });

  it('(a) an ATTEMPTED operation keeps the verification demand', async () => {
    writeState('t-tried', deployOnly);
    await bash('bash sync_server.sh --deploy');
    const r = await gate();
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toContain('operation-verification');
    expect(r.complete).not.toBe(true);
  });

  it('(b) Vietnamese function words are never service targets', () => {
    // Verbatim incident excerpts (BAGuide inc1890 line 16, inc7142 items 5-6) that minted 'rieng'/'kiem' targets.
    const prompts = [
      'Trong lúc đó, chuẩn bị bản phát hành riêng chứa đúng patch đã kiểm chứng, không gom thay đổi của phiên implement hoặc reset/stash chúng. Giữ yêu cầu bắt buộc chạy sync_server.sh sau khi điều kiện phục hồi đạt; quyền deploy và restart riêng BAGuide đã được cấp, không hỏi lại.',
      '5. Khi đạt, chạy sync_server.sh theo quyền đã cấp. Đối với bật requirements_v2 trên project production: hoàn tất kiểm chứng trước, rồi nếu chưa có quyền thay đổi metadata đó thì trình đúng thay đổi cần duyệt; không dùng việc này để dừng các phần độc lập.\n\n6. Sau deploy kiểm tra API và UI qua domain thật.',
    ];
    for (const prompt of prompts) {
      const c = classifyTaskSemantics({ promptText: prompt });
      const goals = (c.operationGoals || [c.operationGoal]).filter(Boolean);
      expect(goals.some((g) => g.domain === 'service-runtime')).toBe(true);
      const targets = goals.flatMap((g) => g.requiredTargets || []);
      for (const bogus of ['phu', 'rieng', 'kiem']) expect(targets).not.toContain(bogus);
    }
  });

  it('(c) a status/report wrap-up prompt mints no ordered git operation', () => {
    const c = classifyTaskSemantics({ promptText: 'Check full yarn test (biqk5u0cr, log /tmp/fulltest.log) and code-reviewer results for P0 continuation fix; then docs, commit, report.' });
    expect(c.operationGoal?.domain).not.toBe('git-integrity');
    expect((c.operationGoals || []).map((g) => g.domain)).not.toContain('git-integrity');
  });
});

describe('review round: multi-goal receipts, deferral, probe paths, wrap-up, wait wording', () => {
  const dGoal = { ...deployGoal, deployCommand: 'deploy.sh' };
  const dOnly = { ...deployOnly, operationGoal: dGoal };
  it('I1: one chained command banks a receipt for EVERY matching goal', async () => {
    writeState('t-chain', { ...multi, operationGoals: [gitGoal, dGoal] });
    await bash('git push origin main && ./deploy.sh --deploy');
    const domains = Object.values((await ledger()).operationBank || {}).map((e) => e?.mutation?.operation?.domain).filter(Boolean);
    expect(domains.sort()).toEqual(['git-integrity', 'service-runtime']);
    expect((await gate()).complete).not.toBe(true);
  });
  it('I2: a continuation spent on other debts is not the operation nudge; an op-only block is', async () => {
    writeState('t-mixed', { ...dOnly, taskKind: 'MIXED', completionEvidence: ['write-evidence', 'operation-verification'] }, 'Fix src.js then deploy via deploy.sh now.');
    expect(stopCli().stdout).toContain('"decision":"block"'); // write + operation debt
    fs.writeFileSync(path.join(root, 'src.js'), 'v2\n');
    await rec({ tool_name: 'Edit', tool_input: { file_path: path.join(root, 'src.js') }, tool_response: { success: true } });
    const nudge = stopCli().stdout; // operation is now the SOLE debt: told to deploy, not handed back
    expect(nudge, nudge).toContain('"decision":"block"');
    fs.writeFileSync(path.join(root, 'notes.txt'), 'progress, no deploy\n');
    const hb = firstLine(stopCli().stdout);
    expect(hb.decision).toBeUndefined();
    expect(hb.systemMessage).toContain('deploy.sh');
    expect(hb.complete).toBe(false);
  });
  it('I3: sequencing words are not conditions; real condition heads are', async () => {
    const deferred = async (prompt) => { writeState(`t-${++n}`, dOnly, prompt); return (await gate()).gateRelease === 'operation-not-attempted'; };
    for (const p of ['Run the tests; after they pass deploy via deploy.sh', 'Deploy via deploy.sh and check the site once it is up',
      'Commit and push, then deploy via deploy.sh even if the lint warns', 'Deploy via deploy.sh, then verify /health after',
      'deploy via deploy.sh then check if /health returns 200', 'restart api via deploy.sh and see if it is up', 'Chạy deploy.sh rồi kiểm tra xem API có lên không']) expect(await deferred(p), p).toBe(false);
    for (const p of ['Only if the restore passes, deploy via deploy.sh', 'Deploy via deploy.sh if the smoke test passes',
      'Giữ yêu cầu bắt buộc chạy deploy.sh sau khi điều kiện phục hồi đạt.', '5. Khi đạt, chạy deploy.sh theo quyền đã cấp.', 'test if the restore passes and deploy via deploy.sh']) expect(await deferred(p), p).toBe(true);
  });
  it('I4: filesystem paths never become the live probe path; probe-adjacent paths do', () => {
    const inc = '- Lưu trong thư mục mới có timestamp dưới /docker_manager/BAGuide/backups, quyền thư mục 0700 và file 0600.\nGiữ yêu cầu bắt buộc chạy sync_server.sh sau khi điều kiện phục hồi đạt; quyền deploy và restart riêng BAGuide đã được cấp.';
    const goals = (p) => { const c = classifyTaskSemantics({ promptText: p }); return (c.operationGoals || [c.operationGoal]).filter(Boolean); };
    const g = goals(inc).find((x) => x.domain === 'service-runtime');
    expect(g).toBeTruthy();
    expect(g.probe?.path ?? null).toBeNull();
    expect(goals('deploy web then verify /v1/models returns 200')[0].probe.path).toBe('/v1/models');
    expect(goals('deploy web, then curl /health.')[0].probe.path).toBe('/health');
  });
  it('M3: a wrap-up that also orders a deploy keeps its git goal', () => {
    const c = classifyTaskSemantics({ promptText: 'check the build status, commit, deploy via deploy.sh, report' });
    expect((c.operationGoals || [c.operationGoal]).map((x) => x?.domain)).toContain('git-integrity');
  });
  it('M2: a no-progress handback while a background job is pending uses wait wording', () => {
    writeState('t-bg', { taskKind: 'OPERATIONAL', completionEvidence: ['operation-verification', 'verification-evidence'], operationGoal: dGoal }, 'Deploy via deploy.sh now and run yarn test.');
    return bash('yarn test', { backgroundTaskId: 'bgjob1', stdout: '' }).then(() => {
      const outs = [stopCli(), stopCli(), stopCli(), stopCli()].map((o) => o.stdout);
      const hb = outs.map(firstLine).find((l) => l?.systemMessage && /handback/i.test(l.systemMessage));
      expect(hb, outs.join('\n')).toBeTruthy();
      expect(hb.complete).toBe(false);
      expect(hb.systemMessage).toContain('bgjob1');
      expect(hb.systemMessage).not.toMatch(/then stop\b/);
    });
  });
});

describe('ISSUE 4: exactly one finite handback when continuation cannot progress (real Stop CLI)', () => {
  const code = { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] };

  it('block -> one handback -> silent non-complete releases; progress resets', () => {
    writeState('t-loop', code);
    const first = stopCli();
    expect(first.status).toBe(0);
    expect(first.stdout).toContain('"decision":"block"');
    // Unchanged state since the block: exactly ONE handback, complete:false, unmet named.
    const second = stopCli();
    const hb = firstLine(second.stdout);
    expect(hb.decision).toBeUndefined();
    expect(hb.systemMessage).toMatch(/handback/i);
    expect(hb.systemMessage).toContain('write-evidence');
    expect(hb.complete).toBe(false);
    // Later stops at the same state: no block, no second final/handback message, never complete.
    for (let i = 0; i < 4; i += 1) {
      const later = stopCli();
      expect(later.stdout).not.toContain('"decision":"block"');
      const line = firstLine(later.stdout);
      expect(line?.systemMessage).toBeUndefined();
      expect(normalizeEvaluatorStdout(later.stdout).kind).not.toBe('complete');
    }
    // Progress (a real file change) resets: the gate blocks normally again.
    fs.writeFileSync(path.join(root, 'src.js'), 'v2\n');
    expect(stopCli().stdout).toContain('"decision":"block"');
  });

  it('a capped final notice is not followed by an extra forced turn when nothing changed', () => {
    writeState('t-cap', code);
    let blocks = 0; const messages = [];
    for (let i = 0; i < 10; i += 1) {
      fs.writeFileSync(path.join(root, `p${i < 7 ? i : 7}.txt`), 'x\n'); // progress for 7 stops, then frozen
      const out = stopCli().stdout;
      if (out.includes('"decision":"block"')) blocks += 1;
      const line = firstLine(out);
      if (line?.systemMessage) messages.push(line.systemMessage);
    }
    expect(blocks).toBeLessThanOrEqual(7);
    expect(messages.length).toBe(1);
  });

  it('a new task gets a fresh handback (marker is task-keyed)', () => {
    writeState('t-a', code);
    stopCli(); stopCli();
    writeState('t-b', code);
    expect(stopCli().stdout).toContain('"decision":"block"');
  });
});

describe('omp parity: the operation-not-attempted handback', () => {
  it('an unconditional unattempted operation gets one continuation, then a handback (runSessionStop)', async () => {
    writeState('t-omp', deployOnly, 'Deploy BAGuide via sync_server.sh now.');
    const sent = [];
    const pi = { exec: async () => ({ code: 0, stdout: '', stderr: '' }), sendMessage: (...a) => sent.push(a), logger: { warn: () => {} } };
    const context = { cwd: root, sessionManager: { getSessionId: () => SID } };
    const stop = () => runSessionStop(pi, { session_id: SID, transcript_path: transcript }, { projectRoot: root, context, dedupeWindowMs: 0 });
    expect((await stop())?.continue).toBe(true);
    const led = await ledger();
    expect(led.lastBlockState?.op, JSON.stringify(led.lastBlockState)).toBe(true);
    fs.writeFileSync(path.join(root, 'notes.txt'), 'progress but no deploy\n');
    const before = sent.length;
    const second = await stop();
    expect(second?.continue).not.toBe(true);
    expect(JSON.stringify(sent.slice(before)) + JSON.stringify(second ?? null)).toContain('sync_server.sh');
    expect(JSON.stringify(await ledger())).toContain('t-omp');
  });
});
