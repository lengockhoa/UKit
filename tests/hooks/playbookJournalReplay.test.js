import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { recordExecutionReceipt, readExecutionLedger, evaluateFeatureAcceptance } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Round 5 closure — durable integration evidence. A lock-timeout journals the receipt instead of
// committing it; the next lock holder replays the journal. The integration verification verdict
// (minted from live git/workspace state) must survive that replay — UNKNOWN must never become
// PASS, a stale verdict must still be rejected, and another task's records must never apply.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const LEDGER_MODULE = path.join(repoRoot, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');
const SESSION = 'sess-r5-journal';
const TASK = 'task-r5-J';

let root;
let useId = 0;
const routeState = (task = TASK) => ({
  sessionId: SESSION, taskInstanceId: task, requestKey: `req-${task}`,
  routingContext: { lastExplicitUserPromptText: 'implement the export button' },
  routeSummary: {
    executionMode: 'local-build', taskType: 'non-trivial', playbookId: 'feature-implementation',
    tierLane: { policy: 'allow-by-default', delegationRequired: true },
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
});
const seed = (task) => {
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(routeState(task)));
};
const ledgerFile = () => path.join(root, '.ukit/storage/cache/exec-ledger', `${SESSION}.json`);
// While the lock is held by a live foreign owner every receipt waits out its whole lock budget before it journals.
// A short budget gives the same journaled outcome without the ~1.2 s default wait per call.
let held = false;
const HELD_BUDGET_MS = 150;
const hold = () => {
  held = true;
  fs.mkdirSync(`${ledgerFile()}.lock`, { recursive: true });
  fs.writeFileSync(path.join(`${ledgerFile()}.lock`, 'owner'), `${JSON.stringify({ pid: 1, token: 't', ts: Date.now() })}\n`);
};
const release = () => { held = false; fs.rmSync(`${ledgerFile()}.lock`, { recursive: true, force: true }); };
const write = (rel) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), `// ${Math.random()}\n`); };
const record = (toolName, toolInput, { agentId, output = { output: 'ok' }, toolUseId } = {}) => recordExecutionReceipt({
  projectRoot: root, harness: 'claude-code',
  payload: {
    hook_event_name: 'PostToolUse', tool_name: toolName, session_id: SESSION, tool_use_id: toolUseId || `tu-${++useId}`,
    tool_input: toolInput, tool_response: output, ...(agentId ? { agent_id: agentId, agent_type: 'feature-implementer' } : {}),
  },
  ...(held ? { deadlineMs: HELD_BUDGET_MS } : {}),
});
const call = (task = TASK) => ({ subagent_type: 'feature-implementer', description: 'impl', prompt: `[ukit-task ${task}] implement` });
const reply = (agentId) => ({ agentId, content: [{ type: 'text', text: 'done, tests pass' }] });
const worker = async (agentId, rel, { toolUseId } = {}) => {
  write(rel);
  await record('Edit', { file_path: rel }, { agentId });
  await record('Bash', { command: 'yarn vitest run tests/a' }, { agentId, output: { output: 'pass', exitCode: 0 } });
  await record('Agent', call(), { output: reply(agentId), toolUseId });
};
const integrate = (opts) => record('Bash', { command: 'yarn vitest run tests/a' }, { output: { output: 'pass', exitCode: 0 }, ...opts });
const accept = async () => evaluateFeatureAcceptance({ state: routeState(), ledger: await readExecutionLedger(root, { session_id: SESSION }), cwd: root });
const settle = () => record('Read', { file_path: 'src/analog.js' }); // any lock-holding call drains the journal

beforeEach(() => {
  held = false;
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-r5j-'));
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '--allow-empty', '-qm', 'init'], { cwd: root });
  write('src/analog.js');
  seed();
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('journal replay of the integration verification', { timeout: 60_000 }, () => {
  it('a verdict journaled under lock contention replays intact → integration verified, acceptance PASS', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await worker('agent-w1', 'src/export.js');
    hold();
    const journaled = await integrate();
    expect(journaled.journaled).toBe(true);
    const line = JSON.parse(fs.readFileSync(`${ledgerFile()}.journal`, 'utf8').trim().split('\n')[0]);
    expect(line.event.receipt.verdict).toMatchObject({ kind: 'test-verified' });
    release();
    await settle();
    const a = await accept();
    expect(a.facts.integration.status).toBe('verified');
    expect(a.verdict).toBe('PASS');
  });

  it('a replayed verdict whose workspace has since changed is stale — never PASS', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await worker('agent-w1', 'src/export.js');
    hold();
    await integrate();
    write('src/export.js'); // content moved on before the journal was drained
    release();
    await settle();
    const a = await accept();
    expect(a.facts.integration.status).not.toBe('verified');
    expect(a.verdict).not.toBe('PASS');
  });

  it('a verification receipt with no recoverable verdict leaves integration pending (UNKNOWN stays UNKNOWN)', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await worker('agent-w1', 'src/export.js');
    hold();
    await integrate();
    const file = `${ledgerFile()}.journal`;
    const rec = JSON.parse(fs.readFileSync(file, 'utf8').trim());
    delete rec.event.receipt.verdict;
    fs.writeFileSync(file, `${JSON.stringify(rec)}\n`);
    release();
    await settle();
    const a = await accept();
    expect(a.facts.integration.status).toBe('pending');
    expect(a.verdict).not.toBe('PASS');
  });

  it('the journaled verdict carries only whitelisted bounded fields', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await worker('agent-w1', 'src/export.js');
    hold();
    await record('Bash', { command: 'yarn vitest run tests/a' }, { output: { output: 'pass', exitCode: 0 } });
    const rec = JSON.parse(fs.readFileSync(`${ledgerFile()}.journal`, 'utf8').trim());
    expect(Object.keys(rec.event.receipt.verdict)).not.toContain('output');
  });

  it('duplicate delivery of the same handback and the same journal drain is idempotent', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    hold();
    await worker('agent-w1', 'src/export.js', { toolUseId: 'dup-1' });
    release();
    await settle();
    hold();
    await record('Agent', call(), { output: reply('agent-w1'), toolUseId: 'dup-1' });
    release();
    await settle();
    const run = (await readExecutionLedger(root, { session_id: SESSION })).playbookRun;
    expect(run.handbacks.length).toBe(1);
  });

  it('concurrent workers journaled together all replay with task ownership intact', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    hold();
    await Promise.all(['agent-a', 'agent-b', 'agent-c'].map((id, i) => worker(id, `src/part${i}.js`, { toolUseId: `hb-${id}` })));
    release();
    await settle();
    const run = (await readExecutionLedger(root, { session_id: SESSION })).playbookRun;
    expect(run.handbacks.map((h) => h.agentId).sort()).toEqual(['agent-a', 'agent-b', 'agent-c']);
    expect(Object.keys(run.workers).sort()).toEqual(['agent-a', 'agent-b', 'agent-c']);
  });

  it('a journal from another task never applies to the new task', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    hold();
    await worker('agent-w1', 'src/export.js');
    release();
    seed('task-r5-OTHER'); // a new task now owns the session
    await record('Read', { file_path: 'src/analog.js' });
    const owned = (await readExecutionLedger(root, { session_id: SESSION }))?.playbookRun;
    expect(owned?.handbacks?.length ?? 0).toBe(0);
    expect(Object.keys(owned?.workers || {})).toEqual([]);
  });

  it('process restart: a fresh node process evaluates the same acceptance from disk', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await worker('agent-w1', 'src/export.js');
    hold();
    await integrate();
    release();
    await settle();
    const script = `import(${JSON.stringify(LEDGER_MODULE)}).then(async (m) => {
      const ledger = await m.readExecutionLedger(${JSON.stringify(root)}, { session_id: ${JSON.stringify(SESSION)} });
      const a = m.evaluateFeatureAcceptance({ state: ${JSON.stringify(routeState())}, ledger, cwd: ${JSON.stringify(root)} });
      console.log(JSON.stringify({ verdict: a.verdict, integration: a.facts.integration.status }));
    });`;
    const out = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' }));
    expect(out).toEqual({ verdict: 'PASS', integration: 'verified' });
  });
});
