// P0 continuation: shell exit attribution matrix, native deploy script recognition, and the non-npm
// publication layer. Replay/unit evidence only.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { recordExecutionReceipt, readExecutionLedger, setLedgerMessageEmitter, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { bashOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

const SID = 's-p0s';
let repo; let root; let messages;
const state = (contract, prompt = 'deploy') => ({ sessionId: SID, requestKey: 'r', taskInstanceId: 'ti',
  routingContext: { lastExplicitUserPromptText: prompt, mutationOrder: true },
  routeSummary: { executionMode: 'local-build', executionContract: contract } });
const bash = (command, response = { stdout: 'ok', stderr: '', interrupted: false, exitCode: 0 }) => recordExecutionReceipt({ projectRoot: root, harness: 'claude-code',
  payload: { session_id: SID, tool_use_id: `t-${Math.random()}`, tool_name: 'Bash', tool_input: { command }, tool_response: response } });
const last = async () => (await readExecutionLedger(root, { session_id: SID })).receipts.at(-1);

beforeEach(() => {
  repo = makeGitRepo('ukit-p0s-'); root = repo.root;
  repo.commitFile('a.js', 'x\n', 'init');
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(state({ taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['verification-evidence'] })));
  messages = []; setLedgerMessageEmitter((m) => messages.push(m));
});
afterEach(() => { setLedgerMessageEmitter(null); fs.rmSync(root, { recursive: true, force: true }); });

describe('shell exit attribution', () => {
  it('bare runner, cd && runner, and redirected runner keep a proven exit', async () => {
    for (const c of ['yarn vitest run', 'cd x && yarn vitest run', 'yarn vitest run > out.txt']) {
      await bash(c);
      expect(await last(), c).toMatchObject({ kind: 'verification', success: true });
    }
    expect(messages).toEqual([]);
  });
  it('a pipeline without pipefail is unproven and names the runner, not the consumer', async () => {
    await bash('yarn vitest run | tail -2');
    expect(await last()).toMatchObject({ success: false, exitStatusUnproven: true });
    expect(messages.join('')).toContain('runner `yarn vitest run` (masked by `tail -2`');
  });
  it('with pipefail and no trailing masking statement the pipeline is proven (existing behaviour)', async () => {
    await bash('set -o pipefail; yarn vitest run | tail -2');
    expect(await last()).toMatchObject({ success: true });
  });
  it('runner fails but the consumer succeeds: unproven, naming the runner; trailing echo is not the runner identity', async () => {
    await bash('yarn vitest run | tail -2; echo "exit=$?"');
    expect(await last()).toMatchObject({ success: false, exitStatusUnproven: true });
    const text = messages.join('');
    expect(text).toContain('runner `yarn vitest run`');
    expect(text).not.toMatch(/unproven for `echo/);
    messages.length = 0;
    await bash('yarn vitest run; echo "exit=$?"');
    expect(await last()).toMatchObject({ success: false, exitStatusUnproven: true });
    expect(messages.join('')).toContain('runner `yarn vitest run`');
  });
  it('echo-only is never a verification pass', async () => {
    await bash('echo "exit=0"');
    const r = await last();
    expect(r?.kind === 'verification' && r.success === true).toBe(false);
  });
});

describe('native deploy script recognition', () => {
  const goal = { domain: 'service-runtime', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: [], deployCommand: 'sync_server.sh' };
  const role = (cmd, g = goal) => bashOperationReceipt(cmd, { stdout: '' }, true, g, { sessionId: 'S' })?.operation?.role ?? null;
  it('recognises bash/sh/./path invocations of the named script only', () => {
    for (const c of ['bash sync_server.sh', 'sh sync_server.sh --deploy', './sync_server.sh', 'bash scripts/sync_server.sh prod', 'sync_server.sh']) expect(role(c), c).toBe('mutation');
    for (const c of ['bash other.sh', 'echo sync_server.sh', 'cat sync_server.sh', 'bash xsync_server.sh', 'bash sync_server.sh.bak']) expect(role(c), c).toBe(null);
  });
  it('informational invocations are not mutations', () => {
    for (const c of ['bash sync_server.sh --help', 'bash sync_server.sh -h', './sync_server.sh --status', 'sh sync_server.sh --version', 'bash sync_server.sh --dry-run', 'bash sync_server.sh --help --status']) expect(role(c), c).toBe(null);
    expect(role('bash sync_server.sh --status --deploy')).toBe('mutation');
  });
  it('rejects an invalid or injected deployCommand and does not interpret it as a regex', () => {
    for (const bad of ['.*', 'a|b', '../x.sh', 'sync_server.sh; rm', '(sync).sh', undefined, 7]) expect(role('bash sync_server.sh', { ...goal, deployCommand: bad }), String(bad)).toBe(null);
    expect(role('bash syncXserver.sh', goal)).toBe(null); // '.' is literal
  });
});

describe('non-npm deploy publication layer', () => {
  const goal = { domain: 'service-runtime', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: [], deployCommand: 'sync_server.sh' };
  const contract = { taskKind: 'OPERATIONAL', publication: true, operationGoal: goal, completionEvidence: ['operation-verification', 'release-publication'] };
  const gate = async () => evaluateCompletion({ state: JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8')),
    ledger: await readExecutionLedger(root, { session_id: SID }), cwd: root });
  it('without package.json the npm registry is not demanded, but deploy + verification receipts are', async () => {
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(state(contract, 'deploy via bash sync_server.sh')));
    let r = await gate();
    expect(r.complete).not.toBe(true);
    expect(r.missingEvidence).not.toContain('release-publication');
    expect(r.missingEvidence).toContain('operation-verification');
    await bash('bash sync_server.sh');
    expect((await gate()).complete).not.toBe(true);
    await bash('curl -fsS https://example.test/health');
    r = await gate();
    expect(r.missingEvidence || []).not.toContain('release-publication');
    expect(r.complete).toBe(true);
  });
  it('an npm project still needs registry proof', async () => {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'pkg', version: '1.0.0' }));
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(state({ taskKind: 'MIXED', publication: true,
      completionEvidence: ['release-publication'] }, 'npm publish the package')));
    const r = await gate();
    expect(r.complete).not.toBe(true);
    expect(r.missingEvidence).toContain('release-publication');
  });
});
