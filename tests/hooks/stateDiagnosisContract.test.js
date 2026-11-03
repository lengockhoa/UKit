// P0 regression (real prompts from the BAGuide-incident session): a diagnosis / reclaim of background shells,
// agents and wakeups orders no source change. It must not be minted CODE_IMPLEMENTATION (write-evidence) nor
// demand a test run; it owes an observation of the job/process/agent state or of the cancel result instead.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyTaskSemantics, applyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { evaluateCompletion, recordExecutionReceipt, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const prompts = JSON.parse(fs.readFileSync(path.resolve('tests/fixtures/stateDiagnosisPrompts.json'), 'utf8'));

describe('classification', () => {
  for (const [name, text] of Object.entries(prompts)) {
    it(`real prompt "${name}" is READ_ONLY state verification, not a code order`, () => {
      const semantic = classifyTaskSemantics({ promptText: text });
      expect(semantic.taskKind).toBe('READ_ONLY');
      expect(semantic.stateVerification).toBe(true);
      expect(applyTaskSemantics({}, semantic).completionEvidence).toEqual(['state-verification']);
    });
  }
  it('a source fix ordered alongside the recovery stays an implementation', () => {
    for (const t of ['Stop the running agent, then fix src/a.js', 'Kill the shells and fix src/a.js', 'Stop the service from crashing, fix it']) {
      expect(classifyTaskSemantics({ promptText: t }).taskKind, t).toBe('CODE_IMPLEMENTATION');
    }
  });
  it('plain status lookups and verification-only requests keep their existing contracts', () => {
    expect(classifyTaskSemantics({ promptText: 'Kiểm tra log lỗi' }).statusReport).toBe(true);
    expect(classifyTaskSemantics({ promptText: 'Verify src/a.js with the targeted tests' }).stateVerification).toBeUndefined();
  });
});

// The real reclaim prompt stops the job only if the deadline is exceeded (conditional), so the stop-then-confirm rule is
// pinned on an unconditional order for the same job.
const ACTION = 'Cancel the running job b49jdddo6 now and confirm nothing is left.';

describe('completion gate', () => {
  let root;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-state-')); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const state = () => ({ sessionId: 'S', taskInstanceId: 'task-1', routeSummary: { executionContract: applyTaskSemantics({}, classifyTaskSemantics({ promptText: prompts.reclaim })) } });

  it('without any state observation the gate still asks for evidence (not blanket-exempt)', () => {
    const verdict = evaluateCompletion({ state: state(), ledger: { sessionId: 'S', taskInstanceId: 'task-1' }, cwd: root });
    expect(verdict.continue).toBe(true);
    expect(verdict.missingEvidence).toEqual(['state-verification']);
    expect(verdict.reason).not.toMatch(/Edit\/Write|test/i);
  });
  const setup = (st) => {
    fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(st));
    const rec = (tool_name, tool_input, tool_response, extra = {}) => recordExecutionReceipt({ projectRoot: root, harness: 'claude-code',
      payload: { session_id: 'S', tool_name, tool_use_id: `u${Math.random()}`, tool_input, tool_response, ...extra } });
    const missing = async () => evaluateCompletion({ state: st, ledger: (await readExecutionLedger(root, { session_id: 'S' })) || {}, cwd: root }).missingEvidence;
    return { rec, missing };
  };

  it('a pure diagnosis is proven by a successful observation of the named job; a source Read or a failed call is not', async () => {
    const { rec, missing } = setup({ sessionId: 'S', taskInstanceId: 'task-1', routeSummary: { executionContract: applyTaskSemantics({}, classifyTaskSemantics({ promptText: prompts.diagnosis })) } });
    expect(await missing()).toEqual(['state-verification']);
    await rec('Read', { file_path: path.join(root, 'a.js') }, 'x');
    expect(await missing()).toEqual(['state-verification']);
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { message: 'still running' }, { hook_event_name: 'PostToolUseFailure' });
    expect(await missing()).toEqual(['state-verification']);
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'running', output: 'tick' });
    expect(await missing()).toEqual([]);
    expect((await readExecutionLedger(root, { session_id: 'S' })).writeAttempted).not.toBe(true);
  });

  it('a reclaim is NOT proven by a listing, nor by the cancel alone; it needs the target shown stopped', async () => {
    const st = { sessionId: 'S', taskInstanceId: 'task-1', routeSummary: { executionContract: applyTaskSemantics({}, classifyTaskSemantics({ promptText: ACTION })) } };
    expect(st.routeSummary.executionContract.stateAction).toBe(true);
    expect(st.routeSummary.executionContract.stateTargets).toContain('b49jdddo6');
    const { rec, missing } = setup(st);
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'running' });
    expect(await missing()).toEqual(['state-verification']);          // observation alone: nothing was cancelled
    await rec('TaskStop', { task_id: 'b49jdddo6' }, { message: 'Stopped' }, { hook_event_name: 'PostToolUseFailure' });
    expect(await missing()).toEqual(['state-verification']);          // failed stop does not count
    await rec('TaskStop', { task_id: 'b49jdddo6' }, { message: 'Stopped' });
    expect(await missing()).toEqual(['state-verification']);          // cancel alone: not yet confirmed
    await rec('TaskList', {}, { tasks: [] });
    expect(await missing()).toEqual(['state-verification']);          // a listing that does not name the target proves nothing about it
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'killed' });
    expect(await missing()).toEqual([]);                              // confirmation after the stop
  });

  it('a target that already ended is proven by an observation showing it terminal, without a stop', async () => {
    const st = { sessionId: 'S', taskInstanceId: 'task-1', routeSummary: { executionContract: applyTaskSemantics({}, classifyTaskSemantics({ promptText: ACTION })) } };
    const { rec, missing } = setup(st);
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'completed', exit_code: 0 });
    expect(await missing()).toEqual([]);
  });

  it('an unrelated job id observed does not satisfy a reclaim of the named job', async () => {
    const st = { sessionId: 'S', taskInstanceId: 'task-1', routeSummary: { executionContract: applyTaskSemantics({}, classifyTaskSemantics({ promptText: ACTION })) } };
    const { rec, missing } = setup(st);
    await rec('TaskOutput', { task_id: 'zzzzzzzz9' }, { status: 'completed' });
    expect(await missing()).toEqual(['state-verification']);
  });
});

describe('conditional reclaim (real prompt: stop only if past the deadline)', () => {
  const root2 = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-state-cond-'));
  const contract = applyTaskSemantics({}, classifyTaskSemantics({ promptText: prompts.reclaim }));
  const mk = () => {
    const r = root2();
    const st = { sessionId: 'S', taskInstanceId: 'task-1', routeSummary: { executionContract: contract } };
    fs.mkdirSync(path.join(r, '.claude/ukit'), { recursive: true });
    fs.writeFileSync(path.join(r, '.claude/ukit/skill-router-state.json'), JSON.stringify(st));
    const rec = (tool_name, tool_input, tool_response, extra = {}) => recordExecutionReceipt({ projectRoot: r, harness: 'claude-code',
      payload: { session_id: 'S', tool_name, tool_use_id: `u${Math.random()}`, tool_input, tool_response, ...extra } });
    const missing = async () => evaluateCompletion({ state: st, ledger: (await readExecutionLedger(r, { session_id: 'S' })) || {}, cwd: r }).missingEvidence;
    return { rec, missing };
  };

  it('is kept conditional: not downgraded to a bare observation, not promoted to an unconditional cancel', () => {
    expect(contract).toMatchObject({ stateVerification: true, stateConditionalStop: true, stateTargets: ['b49jdddo6'] });
    expect(contract.stateAction).not.toBe(true);
  });
  it('condition not met: an observation of the NAMED job proves it (no stop required); a listing without it does not', async () => {
    const { rec, missing } = mk();
    await rec('TaskList', {}, { tasks: [] });
    expect(await missing()).toEqual(['state-verification']);
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'running' });
    expect(await missing()).toEqual(['state-verification']);               // a probe proves only what it observed: condition UNKNOWN
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'running', elapsed: 9000, deadline: 100 });
    expect(await missing()).toEqual(['state-verification']);               // condition TRUE and nothing stopped: not proven
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'running', elapsed: 40, deadline: 100 });
    expect(await missing()).toEqual([]);                                   // condition FALSE (resolved from the observation)
  });
  it('condition met and a stop was attempted: it must be confirmed (failed stop and bare cancel do not pass)', async () => {
    const { rec, missing } = mk();
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'running', elapsed: 9000, deadline: 100 });
    await rec('TaskStop', { task_id: 'b49jdddo6' }, { message: 'nope' }, { hook_event_name: 'PostToolUseFailure' });
    expect(await missing()).toEqual(['state-verification']);               // a FAILED stop is no receipt: condition true, still unstopped
    await rec('TaskStop', { task_id: 'b49jdddo6' }, { message: 'Stopped' });
    expect(await missing()).toEqual(['state-verification']);              // cancel alone, unconfirmed
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'killed' });
    expect(await missing()).toEqual([]);
  });
  it('condition met and the target is already terminal: the terminal observation is the proof', async () => {
    const { rec, missing } = mk();
    await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'completed', exit_code: 0 });
    expect(await missing()).toEqual([]);
  });
  it('ids inside quoted incident text / inline code are not reclaim targets', () => {
    const c = applyTaskSemantics({}, classifyTaskSemantics({ promptText: 'Check job b49jdddo6 now. The incident log said "task-306aa45e7642cdb86088297c14d83e9c minted CODE_IMPLEMENTATION" and `zz9yyxx7wwvv`.' }));
    expect(c.stateTargets).toEqual(['b49jdddo6']);
  });
});

describe('code-review prompts that merely mention agents/jobs/process are not state operations', () => {
  it.each([
    'check the agent routing logic in src/agents.js',
    'inspect process.env handling in config.js',
    'list jobs in the cron config',
  ])('%s', async (p) => {
    const { isStateOperationRequest } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStateOperationRequest(p)).toBe(false);
  });
});

// An owner who names no id ("the shells that are still running") must still be answered by a real probe of that state.
describe('id-less state operations are bound to a real state probe, not any Bash', () => {
  const mk = (promptText) => {
    const r = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-state-idless-'));
    const contract = applyTaskSemantics({}, classifyTaskSemantics({ promptText }));
    const st = { sessionId: 'S', taskInstanceId: 'task-1', routeSummary: { executionContract: contract } };
    fs.mkdirSync(path.join(r, '.claude/ukit'), { recursive: true });
    fs.writeFileSync(path.join(r, '.claude/ukit/skill-router-state.json'), JSON.stringify(st));
    const rec = (tool_name, tool_input, tool_response, extra = {}) => recordExecutionReceipt({ projectRoot: r, harness: 'claude-code',
      payload: { session_id: 'S', tool_name, tool_use_id: `u${Math.random()}`, tool_input, tool_response, ...extra } });
    const missing = async () => evaluateCompletion({ state: st, ledger: (await readExecutionLedger(r, { session_id: 'S' })) || {}, cwd: r }).missingEvidence;
    return { contract, rec, missing };
  };
  const DIAG = 'Check the background shells that are still running and report their state.';
  const COND = 'Check the background shells still running; if they are past the deadline, stop them and confirm.';

  it('prompts carry no ids but keep their state-verification contract', () => {
    expect(mk(DIAG).contract).toMatchObject({ stateVerification: true });
    expect(mk(DIAG).contract.stateTargets || []).toEqual([]);
    expect(mk(COND).contract).toMatchObject({ stateVerification: true, stateConditionalStop: true });
  });
  it('unrelated Bash (ls, git, grep kill in a file) does not satisfy a diagnosis', async () => {
    const { rec, missing } = mk(DIAG);
    await rec('Bash', { command: 'ls -la' }, { stdout: 'a b', exit_code: 0 });
    await rec('Bash', { command: 'git status' }, { stdout: 'clean', exit_code: 0 });
    await rec('Bash', { command: 'grep -n kill src/a.js' }, { stdout: '1: kill', exit_code: 0 });
    expect(await missing()).toEqual(['state-verification']);
  });
  it('a real process/job probe or a task-state tool does satisfy it (users need not know ids)', async () => {
    const a = mk(DIAG);
    await a.rec('Bash', { command: 'ps -ef | grep driver' }, { stdout: '501 123 driver5.py', exit_code: 0 });
    expect(await a.missing()).toEqual([]);
    const b = mk(DIAG);
    await b.rec('TaskList', {}, { tasks: [{ id: 'x', status: 'running' }] });
    expect(await b.missing()).toEqual([]);
  });
  it('conditional stop, condition met (still running past deadline) but nothing stopped: not proven', async () => {
    const { rec, missing } = mk(COND);
    await rec('Bash', { command: 'ps -ef' }, { stdout: '501 123 driver5.py', exit_code: 0 });
    expect(await missing()).toEqual(['state-verification']);              // condition unresolved by a bare probe: UNKNOWN
    await rec('Bash', { command: 'kill 123' }, { stdout: '', exit_code: 0 });
    expect(await missing()).toEqual(['state-verification']);              // a stop happened, unconfirmed
    await rec('Bash', { command: 'ls' }, { stdout: 'x', exit_code: 0 });
    expect(await missing()).toEqual(['state-verification']);              // unrelated Bash confirms nothing
    await rec('Bash', { command: 'ps -p 123 || echo "no such process"' }, { stdout: 'no such process', exit_code: 0 });
    expect(await missing()).toEqual([]);
  });
  it('a kill word as an argument is not a stop; an id quoted in the prompt does not become a target', async () => {
    const { rec, missing } = mk(COND);
    await rec('Bash', { command: 'pgrep -fl driver' }, { stdout: '123 driver5.py', exit_code: 0 });
    await rec('Bash', { command: 'echo kill 123' }, { stdout: 'kill 123', exit_code: 0 });
    expect(await missing()).toEqual(['state-verification']);              // echo/grep kill never became a stop (and the probe alone is UNKNOWN)
    await rec('Bash', { command: 'echo "ps 123 no such process"' }, { stdout: 'ps 123 no such process', exit_code: 0 });
    expect(await missing()).toEqual(['state-verification']);              // prose in a quoted string is not an observation
    const q = mk('Check the shells still running; the log said "job zz9yyxx7wwvv failed". Report state.');
    expect(q.contract.stateTargets || []).toEqual([]);
  });
  it('Vietnamese conditional stop keeps parity with English; wait/top are not state probes', async () => {
    const vi = mk('Kiểm tra các tiến trình nền đang chạy, nếu quá hạn thì dừng chúng.');
    expect(vi.contract).toMatchObject({ stateVerification: true, stateConditionalStop: true });
    const { rec, missing } = mk(DIAG);
    await rec('Bash', { command: 'wait' }, { stdout: '', exit_code: 0 });
    await rec('Bash', { command: 'make build; top -l1 > /dev/null' }, { stdout: '', exit_code: 0 });
    expect(await missing()).toEqual(['state-verification']);
  });
});

// A kill behind an env assignment / command / time / nohup prefix is still the stop; it must not slip through as an observation.
describe('prefixed kill commands are stops, not observations', () => {
  const COND = 'Check the background shells still running; if they are past the deadline, stop them and confirm.';
  const mk = () => {
    const r = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-state-prefix-'));
    const st = { sessionId: 'S', taskInstanceId: 'task-1', routeSummary: { executionContract: applyTaskSemantics({}, classifyTaskSemantics({ promptText: COND })) } };
    fs.mkdirSync(path.join(r, '.claude/ukit'), { recursive: true });
    fs.writeFileSync(path.join(r, '.claude/ukit/skill-router-state.json'), JSON.stringify(st));
    const rec = (tool_name, tool_input, tool_response) => recordExecutionReceipt({ projectRoot: r, harness: 'claude-code',
      payload: { session_id: 'S', tool_name, tool_use_id: `u${Math.random()}`, tool_input, tool_response } });
    const missing = async () => evaluateCompletion({ state: st, ledger: (await readExecutionLedger(r, { session_id: 'S' })) || {}, cwd: r }).missingEvidence;
    return { rec, missing };
  };
  it.each(['FOO=1 kill 123', 'command kill 123', 'time kill -9 123', 'nohup kill 123', 'sudo -n pkill driver', 'ps -ef | xargs kill'])('%s', async (cmd) => {
    const { rec, missing } = mk();
    await rec('Bash', { command: 'ps -ef' }, { stdout: '501 123 driver5.py', exit_code: 0 });
    await rec('Bash', { command: cmd }, { stdout: '', exit_code: 0 });
    expect(await missing()).toEqual(['state-verification']);              // stop attempted, unconfirmed
    await rec('Bash', { command: 'ps -p 123 || echo "no such process"' }, { stdout: 'no such process', exit_code: 0 });
    expect(await missing()).toEqual([]);
  });
});

describe('F1/F2: terminal state is bound to the named target status, not a response-wide regex', () => {
  const mkRun = (promptText) => {
    const r = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-state-f12-'));
    const contract = applyTaskSemantics({}, classifyTaskSemantics({ promptText }));
    const st = { sessionId: 'S', taskInstanceId: 'task-1', routeSummary: { executionContract: contract } };
    fs.mkdirSync(path.join(r, '.claude/ukit'), { recursive: true });
    fs.writeFileSync(path.join(r, '.claude/ukit/skill-router-state.json'), JSON.stringify(st));
    const rec = (tool_name, tool_input, tool_response) => recordExecutionReceipt({ projectRoot: r, harness: 'claude-code',
      payload: { session_id: 'S', tool_name, tool_use_id: `u${Math.random()}`, tool_input, tool_response } });
    const missing = async () => evaluateCompletion({ state: st, ledger: (await readExecutionLedger(r, { session_id: 'S' })) || {}, cwd: r }).missingEvidence;
    return { contract, rec, missing };
  };
  const RECLAIM = 'Stop the background shell b49jdddo6 and confirm it is stopped.';
  const COND = 'Check the background shells still running; if they are past the deadline, stop them and confirm.';

  it('F1: a running target whose log says "completed step 2" / "not found" is not terminal', async () => {
    for (const output of ['completed step 2 of 5', 'grep: x: not found', 'previous run exited']) {
      const { rec, missing } = mkRun(RECLAIM);
      await rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'running', output });
      expect(await missing()).toEqual(['state-verification']);
    }
  });
  it('F1: another job\'s terminal state in the same response does not terminate the target', async () => {
    const { rec, missing } = mkRun(RECLAIM);
    await rec('TaskList', {}, { tasks: [{ id: 'b49jdddo6', status: 'running' }, { id: 'zz1', status: 'completed' }] });
    expect(await missing()).toEqual(['state-verification']);
  });
  it('F1: the named target\'s own terminal status still proves it (listing or output)', async () => {
    const a = mkRun(RECLAIM);
    await a.rec('TaskList', {}, { tasks: [{ id: 'b49jdddo6', status: 'completed' }, { id: 'zz1', status: 'running' }] });
    expect(await a.missing()).toEqual([]);
    const b = mkRun(RECLAIM);
    await b.rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'killed' });
    expect(await b.missing()).toEqual([]);
  });
  it('F2: no id given, every resolved job is terminal -> proven; one still running -> not proven', async () => {
    const a = mkRun(COND);
    await a.rec('TaskList', {}, { tasks: [{ id: 'x1', status: 'completed' }, { id: 'x2', status: 'killed' }] });
    expect(await a.missing()).toEqual([]);
    const b = mkRun(COND);
    await b.rec('TaskList', {}, { tasks: [{ id: 'x1', status: 'completed' }, { id: 'x2', status: 'running', output: 'completed step 2' }] });
    expect(await b.missing()).toEqual(['state-verification']);
    const c = mkRun(COND);
    await c.rec('TaskOutput', { task_id: 'x2' }, { status: 'running', output: 'not found' });
    expect(await c.missing()).toEqual(['state-verification']);
  });
  it('review: after the stop, an unstructured or still-listing observation of the target proves nothing', async () => {
    const a = mkRun(RECLAIM);
    await a.rec('TaskStop', { task_id: 'b49jdddo6' }, { ok: true });
    await a.rec('TaskOutput', { task_id: 'b49jdddo6' }, 'still running, no status field');
    expect(await a.missing()).toEqual(['state-verification']);
    const b = mkRun(RECLAIM);
    await b.rec('TaskStop', { task_id: 'b49jdddo6' }, { ok: true });
    await b.rec('Bash', { command: 'ps aux | grep b49jdddo6' }, '501 123 0.0 node b49jdddo6');
    expect(await b.missing()).toEqual(['state-verification']);
    const c = mkRun(RECLAIM);
    await c.rec('TaskStop', { task_id: 'b49jdddo6' }, { ok: true });
    await c.rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'killed' });
    expect(await c.missing()).toEqual([]);
  });
  it('review: a terminal state seen before the stop does not satisfy a later relaunch of the same id', async () => {
    const a = mkRun(RECLAIM);
    await a.rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'completed' });
    await a.rec('TaskStop', { task_id: 'b49jdddo6' }, { ok: true });
    expect(await a.missing()).toEqual(['state-verification']);
  });
  it('review: id-less Bash absence needs an explicit signal; empty output or a failed probe proves nothing', async () => {
    for (const out of ['', 'zsh: command not found: pgrep', 'grep: x: not found']) {
      const a = mkRun(COND);
      await a.rec('Bash', { command: 'pgrep -f driver' }, { stdout: out, exit_code: 0 });
      expect(await a.missing(), out).toEqual(['state-verification']);
    }
  });
});

// The router re-keys requestKey on every tool call; the ledger is then carried within the same task.
// stopSeq lives in one domain (the carried receiptSequence), so a re-key keeps same-STOP proof and a new STOP starts clean.
describe('stop proof across a router re-key', () => {
  const RECLAIM = 'Stop the background shell b49jdddo6 and confirm it is stopped.';
  const mk = () => {
    const r = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-state-rekey-'));
    const contract = applyTaskSemantics({}, classifyTaskSemantics({ promptText: RECLAIM }));
    let k = 0;
    const st = () => ({ sessionId: 'S', taskInstanceId: 'task-1', requestKey: `rk-${++k}`, routeSummary: { executionContract: contract } });
    const rec = (tool_name, tool_input, tool_response) => {
      fs.mkdirSync(path.join(r, '.claude/ukit'), { recursive: true });
      fs.writeFileSync(path.join(r, '.claude/ukit/skill-router-state.json'), JSON.stringify(st()));
      return recordExecutionReceipt({ projectRoot: r, harness: 'claude-code',
        payload: { session_id: 'S', tool_name, tool_use_id: `u${Math.random()}`, tool_input, tool_response } });
    };
    const missing = async () => evaluateCompletion({ state: st(), ledger: (await readExecutionLedger(r, { session_id: 'S' })) || {}, cwd: r }).missingEvidence;
    return { r, rec, missing };
  };
  afterEach(() => { for (const d of fs.readdirSync(os.tmpdir())) if (d.startsWith('ukit-state-rekey-')) fs.rmSync(path.join(os.tmpdir(), d), { recursive: true, force: true }); });

  it('same STOP: terminal evidence survives re-keys and a duplicate/late receipt does not undo or revive it', async () => {
    const a = mk();
    await a.rec('TaskStop', { task_id: 'b49jdddo6' }, { ok: true });
    await a.rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'killed' });
    await a.rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'killed' });
    expect(await a.missing()).toEqual([]);
    const proof = (await readExecutionLedger(a.r, { session_id: 'S' })).stateProof;
    expect(proof.observedAfterStop).toBe(true);
  });
  it('a new STOP after a re-key discards the old STOP\'s terminal observation', async () => {
    const a = mk();
    await a.rec('TaskStop', { task_id: 'b49jdddo6' }, { ok: true });
    await a.rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'killed' });
    expect(await a.missing()).toEqual([]);
    await a.rec('TaskStop', { task_id: 'b49jdddo6' }, { ok: true });          // relaunched, stopped again
    expect(await a.missing()).toEqual(['state-verification']);
    const proof = (await readExecutionLedger(a.r, { session_id: 'S' })).stateProof;
    expect(proof).toMatchObject({ observedAfterStop: false, terminalObserved: false });
    await a.rec('TaskOutput', { task_id: 'b49jdddo6' }, { status: 'killed' });
    expect(await a.missing()).toEqual([]);
  });
});

describe('negated or permission-only boundary prose (real owner message that minted a false state-verification debt)', () => {
  const OWNER_MIGRATION_MESSAGE = [
    'Cho phép thiết kế migration yêu cầu dừng các process OMP/bridge cũ có thể ghi vào cùng marker store trước khi migration.',
    'Đây là chấp thuận điều kiện áp dụng, không phải xác nhận các process hiện đã dừng, và không cho phép tự kill process hoặc dừng dịch vụ khác.',
    'Hãy xác định đúng phạm vi store và các writer liên quan; cung cấp cách kiểm tra chúng đã dừng.',
    'Nếu không xác minh được thì từ chối migration với hướng dẫn rõ ràng, không tự reclaim.',
    'Tiếp tục implementation và kiểm thử bằng store/process cô lập, hoàn tất review, verification và phát hành npm.',
    'Giữ nguyên hiệu lực explicit STOP và bảo toàn dữ liệu cần thiết.',
  ].join('\n');

  it('does not become a state-verification contract', () => {
    expect(classifyTaskSemantics({ promptText: OWNER_MIGRATION_MESSAGE }).stateVerification).toBeUndefined();
  });
  it.each([
    'Do not kill any running process.',
    'You may not stop the job; không tự reclaim.',
  ])('negated boundary stays out: %s', (promptText) => {
    expect(classifyTaskSemantics({ promptText }).stateVerification).toBeUndefined();
  });
  it('"không sửa ledger hay nới gate" still counts as a read-only declaration', () => {
    const semantic = classifyTaskSemantics({ promptText: 'Giữ bằng chứng, không sửa ledger hay nới gate. Kiểm tra ngay job b49jdddo6 còn chạy.' });
    expect(semantic.taskKind).toBe('READ_ONLY');
  });
  it('a genuine order to inspect a running job still is a state verification', () => {
    expect(classifyTaskSemantics({ promptText: 'Check the running job b49jdddo6 and report its status.' }).stateVerification).toBe(true);
  });
});
