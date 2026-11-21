// P0 (BAGuide incident): an owner prompt that resumes a checkpoint mints a fresh task id. The successor must
// (a) see only the linked single-hop predecessor's still-current evidence, (b) adopt its background launch,
// (c) WAIT (release, no budget, no edit demand) while the job runs, and (d) complete only on native proof.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion, setLedgerMessageEmitter } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

const SID = 's-p0c';
const LEDGER_CLI = path.resolve('template_project/.claude/ukit/runtime/execution-ledger.mjs');
const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
let repo; let root; let tasks; let transcript; let n = 0;

const goal = { domain: 'service-runtime', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: [], deployCommand: 'sync_server.sh' };
const stateFile = () => path.join(root, '.claude', 'ukit', 'skill-router-state.json');
const T1 = 'task-first';
const T2 = 'task-second';
const writeState = (taskInstanceId, extra = {}, contract = {}, sessionId = SID) => fs.writeFileSync(stateFile(), JSON.stringify({
  sessionId, requestKey: `r-${taskInstanceId}`, taskInstanceId,
  routingContext: { lastExplicitUserPromptText: 'implement the change and verify it', mutationOrder: true },
  routeSummary: { executionMode: 'local-build', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'], ...contract } },
  ...extra,
}));
const link = (over = {}) => ({ predecessor: { predecessorTaskInstanceId: T1, predecessorSessionKey: SID, workspace: root, ...over } });
const deployContract = { taskKind: 'MIXED', completionEvidence: ['verification-evidence', 'operation-verification'], operationGoal: goal };
const rec = (payload, harness = 'claude-code', sid = SID) => recordExecutionReceipt({ projectRoot: root, harness,
  payload: { session_id: sid, transcript_path: transcript, tool_use_id: `u${++n}`, ...payload } });
const bash = (command, response = { stdout: 'ok', stderr: '', interrupted: false }) => rec({ tool_name: 'Bash', tool_input: { command }, tool_response: response });
const launch = (id, command = 'yarn vitest run') => rec({ tool_name: 'Bash', tool_input: { command, run_in_background: true },
  tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: id } });
const finish = (id, code = 0) => {
  const f = path.join(tasks, `${id}.output`);
  fs.writeFileSync(f, `done\n[exited with code ${code}]\n`);
  fs.appendFileSync(transcript, `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue',
    content: `<task-notification> <task-id>${id}</task-id> <status>completed</status> <summary>x (exit code ${code})</summary> </task-notification>` })}\n`);
  return f;
};
const readOut = (f) => rec({ tool_name: 'Read', tool_input: { file_path: f }, tool_response: { file: { content: fs.readFileSync(f, 'utf8') } } });
const ledger = () => readExecutionLedger(root, { session_id: SID });
const gate = async (state) => evaluateCompletion({ state: JSON.parse(fs.readFileSync(stateFile(), 'utf8')), ledger: await ledger(), cwd: root, ...(state || {}) });
const stopCli = (payload = {}) => spawnSync(process.execPath, [LEDGER_CLI, '--evaluate-stop'], { cwd: root,
  env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: SID, transcript_path: transcript, ...payload }), encoding: 'utf8' });

// Predecessor task: edit, verification, commit, then a background launch.
const firstTask = async (bg = 'bgjob1') => {
  writeState(T1);
  fs.writeFileSync(path.join(root, 'src.js'), 'v2\n');
  await rec({ tool_name: 'Read', tool_input: { file_path: path.join(root, 'src.js') }, tool_response: { file: { content: 'v1' } } });
  await rec({ tool_name: 'Edit', tool_input: { file_path: path.join(root, 'src.js') }, tool_response: { success: true } });
  await bash('yarn vitest run');
  repo.commitFile('src.js', 'v2\n', 'candidate');
  await launch(bg);
};

beforeEach(() => {
  repo = makeGitRepo('ukit-p0c-'); root = repo.root;
  repo.commitFile('src.js', 'v1\n', 'init');
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  tasks = path.join(root, 'tmp', 'tasks'); fs.mkdirSync(tasks, { recursive: true });
  transcript = path.join(root, 'session.jsonl'); fs.writeFileSync(transcript, '');
  setLedgerMessageEmitter(() => {});
});
afterEach(() => { setLedgerMessageEmitter(null); fs.rmSync(root, { recursive: true, force: true }); });

describe('P0 continuation: predecessor reconciliation, WAIT and native completion', () => {
  it('full chain: pending job WAITs without budget or edit demand, completion is ingested, deploy + live check complete', async () => {
    await firstTask();
    writeState(T2, link(), deployContract);
    const waiting = await gate();
    expect(waiting).toMatchObject({ wait: true, continue: false, waitingOn: 'bgjob1' });
    expect(waiting.reason).toContain('bgjob1');
    expect(waiting.reason).not.toMatch(/Edit\/Write|do not continue further/);
    // The real Stop CLI releases and spends no continuation budget.
    const before = (await ledger()).continuationCount || 0;
    const stop = stopCli();
    expect(stop.stdout).toContain('WAIT');
    expect(stop.stdout).not.toContain('"decision":"block"');
    expect(((await ledger()).continuationCount || 0)).toBe(before);
    // Native completion (footer + host notification) is ingested into the successor.
    await readOut(finish('bgjob1', 0));
    const led = await ledger();
    expect(led.receipts.some((r) => r.backgroundCompletion === 'bgjob1' && r.success === true)).toBe(true);
    // Launch-only/pending is gone; deploy is still unproven until a native deploy receipt + live check.
    let r = await gate();
    expect(r.wait).toBeUndefined();
    expect(r.complete).not.toBe(true);
    expect(r.missingEvidence).toContain('operation-verification');
    expect(r.missingEvidence).not.toContain('release-publication');
    // echo-only is not a deploy.
    await bash('echo exit=0');
    expect((await gate()).complete).not.toBe(true);
    await bash('bash sync_server.sh --deploy');
    expect((await gate()).complete).not.toBe(true); // deploy without post-deploy verification
    await bash('curl -fsS https://example.test/health');
    r = await gate();
    expect(r.missingEvidence || []).not.toContain('release-publication');
  });

  it('a new authorization never turns into an edit demand', async () => {
    await firstTask();
    writeState(T2, link(), deployContract);
    await readOut(finish('bgjob1', 0));
    const r = await gate();
    expect(r.reason || '').not.toMatch(/Edit\/Write|indexed source slice/);
  });

  it('a content change after the verdict invalidates reconciled evidence', async () => {
    await firstTask();
    fs.writeFileSync(path.join(root, 'src.js'), 'v3-real-change\n');
    writeState(T2, link());
    const r = await gate();
    expect(r.diagnostics.observedEvidence).not.toContain('verification-receipt');
    expect(r.missingEvidence).toContain('verification-evidence');
  });

  it('committing the verified tree (commit-only) keeps reconciled evidence current; a new file does not', async () => {
    await firstTask(); // verified while dirty, then committed
    writeState(T2, link());
    expect((await gate()).missingEvidence).not.toContain('verification-evidence');
    repo.commitFile('NOTES.md', 'x\n', 'new content');
    expect((await gate()).missingEvidence).toContain('verification-evidence');
  });

  it('a predecessor operation observation never satisfies the successor operation/state verification', async () => {
    writeState(T1);
    await rec({ tool_name: 'CronDelete', tool_input: { id: 'abcd1234' }, tool_response: 'Cancelled abcd1234' });
    await rec({ tool_name: 'CronList', tool_input: {}, tool_response: 'No scheduled jobs' });
    const own = { taskKind: 'OPERATIONAL', completionEvidence: ['operation-verification'], operationGoal: { domain: 'scheduled-job', target: 'abcd1234', desiredState: 'absent', completionSemantics: 'execute-and-verify' } };
    writeState(T1, {}, own);
    expect((await gate()).missingEvidence).not.toContain('operation-verification'); // control: the owning task is satisfied
    writeState(T2, link(), own);
    const r = await gate();
    expect(r.missingEvidence).toContain('operation-verification');
    const sv = { taskKind: 'OPERATIONAL', completionEvidence: ['state-verification'] };
    writeState(T1, {}, sv);
    const control = (await gate()).missingEvidence.includes('state-verification');
    writeState(T2, link(), sv);
    if (!control) expect((await gate()).missingEvidence).toContain('state-verification');
    expect(r.complete).not.toBe(true);
  });

  it('different task shapes get no evidence: no link, other session, other workspace, wrong predecessor', async () => {
    await firstTask();
    for (const extra of [{}, link({ predecessorSessionKey: 'OTHER' }), link({ workspace: path.join(root, 'elsewhere') }), link({ predecessorTaskInstanceId: 'task-unrelated' })]) {
      writeState(T2, extra);
      const r = await gate();
      expect(r.diagnostics.observedEvidence).toEqual([]);
      expect(r.diagnostics.rejectedEvidence).toContain('ledger-task-ownership-mismatch');
    }
    writeState(T2, link(), {}, 'OTHER-SESSION');
    expect((await gate()).diagnostics.observedEvidence).toEqual([]);
  });

  it('adoption applies to the background completion only for the linked predecessor', async () => {
    await firstTask();
    writeState(T2, {}, deployContract); // no link
    await readOut(finish('bgjob1', 0));
    expect((await ledger()).receipts.some((r) => r.backgroundCompletion)).toBe(false);
  });

  it('launch-only or a failing/mismatched exit is never a pass', async () => {
    await firstTask();
    writeState(T2, link(), deployContract);
    const f = path.join(tasks, 'bgjob1.output');
    fs.writeFileSync(f, 'done\n[exited with code 0]\n'); // footer without host notification
    await readOut(f);
    expect((await ledger()).receipts.some((r) => r.backgroundCompletion)).toBe(false);
    expect((await gate()).wait).toBe(true);
    await readOut(finish('bgjob1', 1));
    expect((await ledger()).receipts.some((r) => r.backgroundCompletion === 'bgjob1' && r.success === true)).toBe(false);
    expect((await gate()).complete).not.toBe(true);
  });

  it('restart mid-callback: a ledger reloaded from disk still adopts and ingests', async () => {
    await firstTask();
    writeState(T2, link(), deployContract);
    const reloaded = JSON.parse(JSON.stringify(await ledger()));
    expect(evaluateCompletion({ state: JSON.parse(fs.readFileSync(stateFile(), 'utf8')), ledger: reloaded, cwd: root }).wait).toBe(true);
    await readOut(finish('bgjob1', 0));
    expect((await ledger()).receipts.some((r) => r.backgroundCompletion === 'bgjob1')).toBe(true);
  });

  it('owner STOP while pending does not auto-resume; completion after STOP does not auto-continue', async () => {
    await firstTask();
    writeState(T2, { ...link(), ownerControl: { kind: 'stop', sessionId: SID } }, deployContract);
    const r = await gate();
    expect(r).toMatchObject({ continue: false, gateRelease: 'owner-stop' });
    expect(r.wait).toBeUndefined();
    finish('bgjob1', 0);
    const after = await gate();
    expect(after).toMatchObject({ continue: false, gateRelease: 'owner-stop' });
    const stop = stopCli();
    expect(stop.stdout).not.toContain('"decision":"block"');
  });

  it('the finite breaker still caps; missing evidence never becomes a pass', async () => {
    writeState(T1, {}, { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] });
    let blocked = 0; let last = null;
    for (let i = 0; i < 12; i += 1) {
      last = stopCli();
      if (last.stdout.includes('"decision":"block"')) blocked += 1;
    }
    expect(blocked).toBeLessThanOrEqual(7);
    expect(blocked).toBeGreaterThan(0);
    expect(last.stdout).not.toContain('"decision":"block"');
    expect(JSON.parse(last.stdout.trim().split('\n')[0]).complete).not.toBe(true);
  });

  it('Claude Code WAITs; omp background ids keep UNSUPPORTED_EVIDENCE; a replayed transcript is not live', async () => {
    await firstTask('bgjob1');
    writeState(T2, link(), deployContract);
    expect((await gate()).wait).toBe(true);
    // omp: job without a host completion protocol never WAITs and never passes.
    fs.rmSync(path.join(root, '.ukit'), { recursive: true, force: true });
    writeState(T1);
    const ompSid = 's-omp';
    writeState(T1, {}, { completionEvidence: ['verification-evidence'] }, ompSid);
    await rec({ tool_name: 'Bash', tool_input: { command: 'yarn vitest run' }, tool_response: { async: { state: 'running', jobId: 'bg_1' } } }, 'omp', ompSid);
    const omp = evaluateCompletion({ state: JSON.parse(fs.readFileSync(stateFile(), 'utf8')),
      ledger: await readExecutionLedger(root, { session_id: ompSid }), cwd: root });
    expect(omp.wait).toBeUndefined();
    expect(omp.reason).toContain('UNSUPPORTED_EVIDENCE');
    expect(omp.complete).not.toBe(true);
  });
});

describe('P0 continuation: WAIT termination and adoption budget', () => {
  const notify = (id, body) => fs.appendFileSync(transcript, `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue',
    content: `<task-notification> <task-id>${id}</task-id> ${body} </task-notification>` })}\n`);
  it('a killed job (notification without an exit code) is terminal: no WAIT, normal gate names the job and never demands an edit', async () => {
    await firstTask();
    writeState(T2, link(), deployContract);
    expect((await gate()).wait).toBe(true);
    notify('bgjob1', '<status>killed</status> <summary>stopped</summary>');
    const r = await gate();
    expect(r.wait).toBeUndefined();
    expect(r.continue).toBe(true);
    expect(r.reason).not.toMatch(/Edit\/Write|indexed source slice/);
  });
  it('a notification in a different transcript does not end the pending state but WAIT is still bounded to one release', async () => {
    await firstTask();
    writeState(T2, link(), deployContract);
    const other = path.join(root, 'other.jsonl');
    fs.writeFileSync(other, `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue', content: '<task-notification> <task-id>bgjob1</task-id> <summary>x (exit code 0)</summary> </task-notification>' })}\n`);
    expect((await gate()).wait).toBe(true);
    const first = stopCli();
    expect(first.stdout).toContain('WAIT');
    expect((await ledger()).waitReleasedFor).toEqual(['bgjob1']);
    // Second Stop with the same job still pending: no second WAIT; normal gate, finite cap, no edit demand.
    const second = stopCli();
    expect(second.stdout).not.toContain('UKit WAIT');
    expect(second.stdout).toContain('bgjob1');
    expect(second.stdout).not.toMatch(/Edit\/Write|indexed source slice/);
    let blocked = 0; let lastOut = second.stdout;
    for (let i = 0; i < 12; i += 1) { const o = stopCli(); lastOut = o.stdout; if (o.stdout.includes('"decision":"block"')) blocked += 1; }
    expect(blocked).toBeLessThanOrEqual(7);
    expect(lastOut).not.toContain('"decision":"block"');
  });
  it('a capped predecessor does not leave the successor without budget', async () => {
    writeState(T1, {}, { completionEvidence: ['write-evidence', 'verification-evidence'] });
    // Each Stop sees new workspace state (a progress-free Stop now ends in one finite handback, P0 ISSUE 4).
    for (let i = 0; i < 12; i += 1) { fs.writeFileSync(path.join(root, `progress-${i}.txt`), 'x\n'); stopCli(); }
    const capped = await ledger();
    expect(capped.continuationCount).toBeGreaterThanOrEqual(6);
    writeState(T2, link(), { completionEvidence: ['write-evidence', 'verification-evidence'] });
    const r = await gate();
    expect(r.capped).not.toBe(true);
    expect(r.continue).toBe(true);
    expect(r.finalNotice).toBeUndefined();
    stopCli();
    const after = await ledger();
    expect(after.taskInstanceId).toBe(T2);
    expect(after.continuationCount).toBe(1);
  });
});

describe('P0 continuation: router predecessor link', () => {
  // The router exits 0 without writing state at its own 3s hook deadline; on a loaded host that turned a
  // routing assertion into a timing one (release gate run 13: link undefined). These cases test the link.
  const route = (input) => spawnSync(HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_DEADLINE_MS: '20000' }, input: JSON.stringify(input), encoding: 'utf8' });
  const prep = () => {
    fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
    fs.cpSync(path.resolve('template_project/.claude/ukit/runtime'), path.join(root, '.claude/ukit/runtime'), { recursive: true });
    fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
    for (const f of fs.readdirSync(path.resolve('template_project/.claude/ukit/index'))) {
      if (f.endsWith('.mjs') || f.endsWith('.json')) fs.copyFileSync(path.resolve('template_project/.claude/ukit/index', f), path.join(root, '.claude/ukit/index', f));
    }
  };
  it('an owner prompt naming the checkpoint job mints a fresh id with a single-hop link; an unrelated prompt gets none', async () => {
    prep();
    await firstTask('bk9job');
    const first = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    const prior = { ...first, routingContext: { ...first.routingContext, lastExplicitUserPromptText: 'Fix src.js and verify. commit 0123abc' } };
    fs.writeFileSync(stateFile(), JSON.stringify(prior));
    const res = route({ session_id: SID, transcript_path: transcript, prompt: 'Continue from the exact checkpoint: background build bk9job is the pending job; deploy to the server is authorized, no new code edits.' });
    expect(res.status, res.stderr).toBe(0);
    const next = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    expect(next.taskInstanceId).not.toBe(T1);
    expect(next.predecessor).toEqual({ predecessorTaskInstanceId: T1, predecessorSessionKey: SID, workspace: root });
    // Digit-only/date tokens and a non-commit hex string never create a link.
    for (const token of ['20261105', '1234567', 'deadbeef', 'abcdef0']) {
      fs.writeFileSync(stateFile(), JSON.stringify({ ...prior, routingContext: { ...prior.routingContext, lastExplicitUserPromptText: `Fix src.js ${token}` } }));
      route({ session_id: SID, transcript_path: transcript, prompt: `Continue the work from ${token} and deploy, no new edits.` });
      expect(JSON.parse(fs.readFileSync(stateFile(), 'utf8')).predecessor, token).toBeUndefined();
    }
    // A real commit named in the prior prompt does link.
    const sha = repo.commitFile('b.txt', 'b\n', 'b').slice(0, 10);
    fs.writeFileSync(stateFile(), JSON.stringify({ ...prior, routingContext: { ...prior.routingContext, lastExplicitUserPromptText: `Fix src.js at ${sha}` } }));
    route({ session_id: SID, transcript_path: transcript, prompt: `Continue from the checkpoint at ${sha} and deploy, no new edits.` });
    expect(JSON.parse(fs.readFileSync(stateFile(), 'utf8')).predecessor?.predecessorTaskInstanceId).toBe(T1);
    fs.writeFileSync(stateFile(), JSON.stringify(prior));
    route({ session_id: SID, transcript_path: transcript, prompt: 'Add a dark mode toggle to the settings page in src/ui/settings.js' });
    const other = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
    expect(other.taskInstanceId).not.toBe(T1);
    expect(other.predecessor).toBeUndefined();
  });
});

// Field telemetry #1 (2026-11-20): 149 of 487 consumer Stop blocks fired while a Claude Code background
// subagent (Agent run_in_background → toolUseResult.status 'async_launched') was still running. Blocking
// cannot produce its result; it gets the same bounded WAIT as a background shell job.
describe('P0 continuation: background subagent WAIT (field-telemetry #1)', () => {
  const agentLaunch = (agentId, ts = new Date().toISOString()) => fs.appendFileSync(transcript, `${JSON.stringify({ type: 'user', timestamp: ts,
    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_x', content: 'Async agent launched successfully.' }] },
    toolUseResult: { isAsync: true, status: 'async_launched', agentId, description: 'review' } })}\n`);
  const agentDone = (agentId) => fs.appendFileSync(transcript, `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue',
    content: `<task-notification>\n<task-id>${agentId}</task-id>\n<status>completed</status>\n</task-notification>` })}\n`);
  const editOnly = async () => {
    writeState(T1);
    fs.writeFileSync(path.join(root, 'src.js'), 'v2\n');
    await rec({ tool_name: 'Edit', tool_input: { file_path: path.join(root, 'src.js') }, tool_response: { success: true } });
  };

  it('a pending subagent WAITs once without budget or edit demand; the second Stop uses the normal gate', async () => {
    await editOnly();
    agentLaunch('a652f00d');
    const r = await gate();
    expect(r).toMatchObject({ wait: true, continue: false, waitingOn: 'a652f00d' });
    expect(r.complete).not.toBe(true);
    expect(r.reason).not.toMatch(/Edit\/Write/);
    const before = (await ledger()).continuationCount || 0;
    const first = stopCli();
    expect(first.stdout).toContain('UKit WAIT');
    expect(first.stdout).not.toContain('"decision":"block"');
    // R6-1: the evaluator line names the pending agent so the mission gate can honour the WAIT.
    expect(first.stdout).toContain('"outcome":"waiting"');
    expect(first.stdout).toContain('"waitingOn":"a652f00d"');
    expect(((await ledger()).continuationCount || 0)).toBe(before);
    expect((await ledger()).waitReleasedFor).toEqual(['a652f00d']);
    expect(stopCli().stdout).not.toContain('UKit WAIT');
  });

  it('after the task-notification the normal gate applies (missing verification is not a pass)', async () => {
    await editOnly();
    agentLaunch('a652f00d');
    agentDone('a652f00d');
    const r = await gate();
    expect(r.wait).toBeUndefined();
    expect(r.complete).not.toBe(true);
    expect(r.missingEvidence).toContain('verification-evidence');
  });

  it('an agent launched before this task ledger started does not hold the new task; sync agents never WAIT', async () => {
    agentLaunch('aold0001', new Date(Date.now() - 3_600_000).toISOString());
    fs.appendFileSync(transcript, `${JSON.stringify({ type: 'user', toolUseResult: { status: 'completed', agentId: 'async_launched_not' } })}\n`);
    await editOnly();
    expect((await gate()).wait).toBeUndefined();
  });
});
