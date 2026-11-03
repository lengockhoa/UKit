import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  promptOrdersNpmPublish,
  evaluateCompletion,
  recordExecutionReceipt,
  readExecutionLedger,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { classifyTaskSemantics, applyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

it.each([
  'Git commit / GitHub Release không phải sản phẩm hoàn tất.',
  'Git commit và GitHub Release không phải là hoàn thành.',
])('a negative completion statement is not a Git command: %s', (promptText) => {
  expect(classifyTaskSemantics({ promptText }).taskKind).not.toBe('OPERATIONAL');
});

it('an explicit Git command alongside a negative completion statement remains operational', () => {
  const semantic = classifyTaskSemantics({ promptText: 'Git commit / GitHub Release không phải sản phẩm hoàn tất. Commit và push source.' });
  expect(semantic.operationGoal.requiredTargets).toEqual(expect.arrayContaining(['commit', 'push']));
});

// Round 5 closure — root cause of the false `release-publication` Stop demand.
// The Round 5 brief said "* No release, npm publish or CI." The old detector split the prompt on
// commas/"and", so the clause " npm publish or ci" lost its "No" and read as an order to publish.
// Release intent must come from the user's affirmative order only — never from a prohibition list,
// "not shipped" wording, or text that is not the user's explicit prompt.

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const ROUND5 = fs.readFileSync(path.join(ROOT, 'tests/fixtures/p1/round5-playbook-execution-prompt.txt'), 'utf8');
const orders = (prompt) => promptOrdersNpmPublish({ routingContext: { lastExplicitUserPromptText: prompt } });
const OWNERSHIP = fs.readFileSync(path.join(ROOT, 'tests/fixtures/p1/completion-ownership-no-release-prompt.txt'), 'utf8');
const CORRECTION = fs.readFileSync(path.join(ROOT, 'tests/fixtures/p1/false-publication-no-release-prompt.txt'), 'utf8');

it.each([OWNERSHIP, CORRECTION])('captured prohibited task does not order publication', (prompt) => {
  expect(orders(prompt)).toBe(false);
});

it.each([
  '* No commit, push, tag, npm publish or release.',
  'Audit release readiness; do not publish.',
  'The report mentions npm publish and release verification.',
  'Example: “run npm publish” is not an instruction.',
  '> run npm publish',
  'Historical instructions:\n```sh\nnpm publish\n```',
  'Run npm publish.\nBoundaries:\n* No release or publication.',
  'Release UKit end-to-end; do not publish.',
])('non-authorizing release reference: %j', (prompt) => expect(orders(prompt)).toBe(false));

it.each(['Release UKit end-to-end', 'Fix this issue and release it'])('affirmative release: %j', (prompt) => {
  expect(orders(prompt)).toBe(true);
});

it.each([OWNERSHIP, CORRECTION])('captured prohibited task never acquires release-publication at evaluation', (prompt) => {
  const result = evaluateCompletion({
    state: { taskInstanceId: 'task-captured', routingContext: { lastExplicitUserPromptText: prompt },
      routeSummary: { executionMode: 'local-build', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['verification-evidence'] } } },
    ledger: { taskInstanceId: 'task-captured' }, cwd: ROOT,
  });
  expect(result.missingEvidence).not.toContain('release-publication');
});

it('a fresh non-release task does not inherit a foreign release ledger', () => {
  const result = evaluateCompletion({
    state: { taskInstanceId: 'task-new', routingContext: { lastExplicitUserPromptText: 'Fix src/a.js; no release.' },
      routeSummary: { executionMode: 'local-build', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence'] } } },
    ledger: { taskInstanceId: 'task-old', writeSucceeded: true }, cwd: ROOT,
  });
  expect(result.missingEvidence).toEqual(['write-evidence']);
  expect(result.diagnostics.rejectedEvidence).toContain('ledger-task-ownership-mismatch');
});

it.each(['Release UKit end-to-end', 'Fix this issue and release it'])('genuine release without proof blocks: %j', (prompt) => {
  const result = evaluateCompletion({
    state: { taskInstanceId: 'task-release', routingContext: { lastExplicitUserPromptText: prompt },
      routeSummary: { executionMode: 'local-build', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence'] } } },
    ledger: { taskInstanceId: 'task-release' }, cwd: ROOT,
  });
  expect(result.missingEvidence).toContain('release-publication');
  expect(result.continue).toBe(true);
});


describe('promptOrdersNpmPublish — negative (no publication requirement)', () => {
  it('the real Round 5 prompt (with its "No release, npm publish or CI." prohibition) is not a release order', () => {
    expect(ROUND5).toMatch(/No release, npm publish or CI/);
    expect(orders(ROUND5)).toBe(false);
  });

  it.each([
    '* No release, npm publish or CI.',
    '- No release, npm publish, GitHub CI, version bump or unrelated global changes.',
    'Do not publish anything: no release, npm publish or tag.',
    'Never run git push, npm publish or gh release create.',
    'Avoid release, npm publish and any CI run.',
    'Scope control:\n* push\n* npm publish\n* tag',
    'Do not:\n* push\n* npm publish',
    'Prohibitions\n- npm publish\n- reset',
    'Inspect, fix src/a.js and commit. Chưa release/npm publish.',
    'Inspect, fix src/a.js and commit. KHÔNG release/npm publish.',
    'Fix it. Not shipped: still missing push/release/npm publish.',
    'verify with npm publish --dry-run only',
  ])('%j', (prompt) => {
    expect(orders(prompt)).toBe(false);
  });

  it('assistant-report wording ("not shipped", "No release/publish was run") never reads as an order', () => {
    expect(orders('Round 5 not shipped — still missing push/release/npm publish. No release/publish was run.')).toBe(false);
  });

  it('only the explicit user prompt is consulted — WORKLOG/source/test-output text in state is ignored', () => {
    expect(promptOrdersNpmPublish({ routingContext: {}, lastAssistantMessage: 'run npm publish', worklog: 'npm publish' })).toBe(false);
    expect(promptOrdersNpmPublish({})).toBe(false);
  });
});

describe('promptOrdersNpmPublish — positive (genuine release still gated)', () => {
  it.each([
    'Fix the gate bug in src/a.js, commit, push to origin, tag and run npm publish, then verify the release.',
    'Sửa src/a.js, commit rồi chạy npm publish.',
    'Fix the bug in src/auth/login.js, run tests, git push origin main, then npm publish and verify the registry',
    'Do not touch other repos, run npm publish after the tests pass.',
    'Prohibitions:\n- no reset\n\nNow run npm publish.',
    'Steps:\n1. run tests\n2. npm publish\n3. verify',
    'Do not push to a branch, then run npm publish.',
  ])('%j', (prompt) => {
    expect(orders(prompt)).toBe(true);
  });
});

describe('observed Stop event: evaluateCompletion on the real Round 5 prompt', () => {
  let root;
  const SID = 'sess-rel';
  const state = (prompt) => ({
    sessionId: SID, taskInstanceId: 'task-rel', requestKey: 'req-rel',
    routingContext: { lastExplicitUserPromptText: prompt },
    routeSummary: { executionMode: 'local-build', taskType: 'non-trivial', executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] } },
  });
  const rec = (toolName, input, response = { output: 'ok', exitCode: 0 }) => recordExecutionReceipt({
    projectRoot: root, harness: 'claude-code',
    payload: { hook_event_name: 'PostToolUse', tool_name: toolName, session_id: SID, tool_use_id: `tu-${Math.random()}`, tool_input: input, tool_response: response },
  });
  const gate = async (prompt) => evaluateCompletion({ state: state(prompt), ledger: (await readExecutionLedger(root, { session_id: SID })) || {}, cwd: root });

  beforeEach(async () => {
    root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-relneg-'));
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@x/pkg', version: '1.0.1' }));
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src/a.js'), 'x');
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(state(ROUND5)));
    await rec('Edit', { file_path: 'src/a.js' });
    await rec('Bash', { command: 'yarn vitest run tests/a' });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('a non-release coding task with the Round 5 prompt never acquires a publication requirement', async () => {
    const result = await gate(ROUND5);
    expect(result.missingEvidence).not.toContain('release-publication');
    expect(result.reason ?? '').not.toMatch(/release-publication|npm publish/);
    expect(result.continue).not.toBe(true);
  });

  it('the same ledger under a genuine release order still demands publication proof', async () => {
    const result = await gate('Fix src/a.js, commit, push to origin, tag and run npm publish, then verify the release.');
    expect(result.missingEvidence).toContain('release-publication');
  });

  it('a genuine release is satisfied only by real receipts, not by prose (gate not weakened)', async () => {
    const prompt = 'Fix src/a.js and run npm publish, then verify the registry.';
    await rec('Bash', { command: 'echo "npm publish done, published 1.0.1"' }, { stdout: 'npm publish done', exit_code: 0 });
    expect((await gate(prompt)).missingEvidence).toContain('release-publication');
  });
});

it.each([
  'Sửa code UKit để hoàn tất P0 đang dang dở, kiểm thử và phát hành npm.',
  'Sửa code UKit, kiểm thử và phát hành npm.',
  'Sửa code UKit và phát hành npm.',
])('retains coordinated Vietnamese npm release orders: %s', (promptText) => {
  expect(orders(promptText)).toBe(true);
  expect(classifyTaskSemantics({ promptText }).publication).toBe(true);
});

it.each([
  'Sửa code UKit, kiểm thử và không phát hành npm.',
  'Review examples:\n* Sửa code UKit và phát hành npm.',
  'The doc says: Sửa code UKit và phát hành npm.',
])('does not order a negated or descriptive Vietnamese release: %s', (promptText) => {
  expect(orders(promptText)).toBe(false);
});

it.each([
  'Kiểm thử và phát hành npm nếu cần.',
  'Kiểm thử và phát hành npm sau khi verify pass.',
])('retains conditional Vietnamese publication as pending: %s', (promptText) => {
  expect(orders(promptText)).toBe(false);
  expect(classifyTaskSemantics({ promptText }).conditionalObligations).toEqual(
    expect.arrayContaining([expect.objectContaining({ category: 'publication', activation: 'pending', authorization: 'not-evaluated' })]),
  );
});

it.each([
  'Không phát hành npm nếu chưa verify.',
  'Nếu verify fail thì không phát hành npm.',
])('does not retain a prohibited conditional release: %s', (promptText) => {
  expect(classifyTaskSemantics({ promptText }).conditionalObligations || []).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ category: 'publication' })]),
  );
});

it('keeps an unconditional repair while deferring a coordinated conditional release', () => {
  const semantic = classifyTaskSemantics({ promptText: 'Sửa code UKit và phát hành npm nếu cần.' });
  expect(semantic.taskKind).toBe('CODE_IMPLEMENTATION');
  expect(semantic.conditionalObligations).toEqual(expect.arrayContaining([
    expect.objectContaining({ category: 'publication', activation: 'pending' }),
  ]));
});

// Round4 policy change (register RIN-01): a release behind a predicate the runtime does not own is a pending
// conditional obligation, not an unconditional publication order. The gate blocks with `conditional-predicate`
// and the retained publication/git actions stay unauthorized.
describe('promptOrdersNpmPublish — conditional release behind a non-owned predicate', () => {
  const prompt = 'Check /tmp/w-verify.out. If exit=0 continue the release workflow: git push origin main, tag, npm publish, poll the registry, verify.';
  it('is retained as a pending, unauthorized obligation and blocks completion instead of ordering publication', () => {
    const semantic = classifyTaskSemantics({ promptText: prompt });
    expect(orders(prompt)).toBe(false);
    expect(semantic.conditionalObligations.map((o) => [o.category, o.activation, o.authorization]))
      .toEqual([['publication', 'pending', 'not-evaluated'], ['git', 'pending', 'not-evaluated']]);
    const state = { sessionId: 's', taskInstanceId: 't', routingContext: { lastExplicitUserPromptText: prompt },
      routeSummary: { executionContract: applyTaskSemantics({}, semantic) } };
    const result = evaluateCompletion({ state, ledger: {}, cwd: process.cwd() });
    expect(result.complete).toBe(false);
    expect(result.missingEvidence).toEqual(['conditional-predicate']);
  });
});
