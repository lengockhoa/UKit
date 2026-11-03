// Regression (field 3.4.67, gate hardening - narrow lane): a mid-turn SUPPLEMENTARY
// guidance message from the owner was routed as a NEW task by the shared Claude/OMP
// binding path: a fresh taskInstanceId was minted, so the in-flight task's open
// evidence obligations were orphaned (its ledger receipts stopped being reachable)
// and the gate re-derived a contract from the guidance wording. Live reproduction
// confirmed the swap for both a READ_ONLY and a CODE_IMPLEMENTATION reclassification
// - the defect is the identity swap, not the reclassified kind.
//
// The EXACT queued policy text from the preserved field transcript
// (/tmp/gate-evidence/field-3.4.67, queue-operation enqueue 2026-10-23T10:20:12.349Z,
// absorbed_mid_turn) is pinned below alongside short guidance clauses.
//
// Contract under test (conservative, ALL conditions required):
//   1. active prior work - the router's persisted route for THIS session still carries
//      an open contract (taskKind + non-empty completionEvidence, continuation not
//      sealed `required:false`), and the turn has no target file;
//   2. guidance-only text with POSITIVE SUPPLEMENTARY TASK LINKAGE - not policy
//      vocabulary alone (review finding): the text must self-reference the ongoing
//      work ("this", "for this one", "the current task", "đang", "này", "guidance
//      only") IN ADDITION to carrying policy framing, and must survive the order
//      checks: no surviving mutation order (conditionals/negations/quotes/temporal
//      framing are not orders; translate/dịch are orders), no investigation/lookup
//      order (compare/so sánh are lookups), no leading version-order verb, bounded
//      length (gate-text bound), not a pure greeting, not gate-continuation text.
// Negative controls: an actual work order (including translation/comparison orders),
// an independent read-only request, a status lookup, a linkage-free short paraphrase,
// and guidance with NO active open task must still mint a fresh identity. A CLI
// guidance refresh (--adapter codex) must preserve the FULL prior contract
// (evidence classes) and the original explicit prompt, not only the task ID.
// Also narrows the gate diagnostic: the block tail must expose what the LEDGER
// observed (observed=) and which obligations remain unmet (unmet=, plus expected
// source-path coverage when the route names files) instead of a bare accepted-count
// that reads as "the gate saw nothing". Ledger-scoped only: it never claims ground
// truth about reads a host hook may not have captured. Native Read vs Bash workspace
// distinction: the ledger's observed= field reports ledger-captured evidence classes
// only (source-read from Read/source receipts, write/verification receipts); Bash
// workspace activity is never claimed as source evidence, and expected-path mismatch
// surfaces through cover= rather than a bare count.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { evaluateCompletion, isCompletionGateContinuationText, recordExecutionReceipt, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { reuseOrMintTaskInstanceId, isCompletionGateContinuationText as mirrorDetector, isGuidanceOnlySupplementText } from '../../template_project/.claude/ukit/index/route-task.mjs';
// Canonical (installed) router: the reviewer round-2 block below pins the
// conditional-head contract against the live canonical detector, not a mirror.
import { isGuidanceOnlySupplementText as canonicalGuidanceDetector } from '../../.claude/ukit/index/route-task.mjs';

const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
const RUNTIME = path.resolve('template_project/.claude/ukit/runtime');
const LEDGER = path.join(RUNTIME, 'execution-ledger.mjs');
const CATALOG = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');
const CODING = 'Fix the bug in src/auth/login.js where the OMP config merge crashes, then add regression tests and verify';
// The exact owner message from the live 3.4.67 field incident (queued mid-turn).
const VN_GUIDANCE_EXACT = `Owner cho phép nâng version lên 3.5.0 nếu khối lượng thay đổi Handoff đủ lớn: hoàn thiện đáng kể create/coverage, multi-plan fullstack, lifecycle/resume hoặc cấu trúc docs và migration.

Nếu chỉ có vài bản sửa hẹp thì dùng patch 3.4.67. Quyết định theo thay đổi thực tế sau audit, không mở rộng scope chỉ để đạt minor release.

Giữ hành vi đang đúng và bảo toàn dữ liệu consumer. Version 3.5.0 không mặc nhiên cho phép breaking changes.

Dù chọn version nào, hoàn tất bằng npm release và consumer verification phù hợp; báo rõ những phần chưa được kiểm chứng. Không sửa lại tag hoặc package 3.4.66 đã phát hành.`;
// The owner's short paraphrase + live-reproduction fixture (English version policy).
const VN_GUIDANCE_SHORT = 'Nếu cần update nhiều thì lên 3.5 luôn nhé';
const EN_GUIDANCE = 'Owner version guidance only: if this change is large, 3.5.0 is allowed; otherwise use the next patch. This does not authorize breaking changes and does not replace the current task or its verification. Do not publish this fixture.';

let root;
const route = (input) => spawnSync(HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
const shared = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
const gateBlock = (sessionId) => {
  const child = spawnSync('node', [LEDGER, '--evaluate-stop'], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    input: JSON.stringify({ session_id: sessionId }),
    encoding: 'utf8',
  });
  const lines = String(child.stdout || '').trim().split('\n').filter(Boolean);
  return JSON.parse(lines[0] || '{}');
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guidance-bind-'));
  fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  fs.cpSync(RUNTIME, path.join(root, '.claude/ukit/runtime'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('guidance-only supplement appends to the in-flight task', () => {
  const expectBound = (guidanceText) => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    expect(first.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    route({ session_id: 'S1', prompt: guidanceText });
    const after = shared();
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    // Continuation of the SAME task (existing origin vocabulary; not a fresh mint).
    expect(after.taskIdOrigin).not.toBe('fresh');
    // The original evidence obligations survive the guidance turn.
    expect(after.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(after.routeSummary.executionContract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    // The task's own prompt stays authoritative (same-prompt refresh rights intact).
    expect(after.routingContext.lastExplicitUserPromptText).toBe(CODING);
  };

  it('the EXACT queued Vietnamese version policy keeps task identity, contract and explicit prompt', () => {
    expectBound(VN_GUIDANCE_EXACT);
  });

  it('the English version-policy fixture binds (identity swap is kind-independent)', () => {
    expectBound(EN_GUIDANCE);
  });
});

describe('host background notifications preserve the active contract without new obligations', () => {
  const notification = '<task-notification><task-id>review-existing</task-id><status>completed</status><summary>Review complete</summary></task-notification>';
  const preamble = '[SYSTEM NOTIFICATION - NOT USER INPUT]\nThis is an automated background-task event, NOT a message from the user.\nDo NOT interpret this as user acknowledgement, confirmation, or response to any pending question.\nNo human input has been received since the last genuine user message in this conversation.';

  const warning = 'Any statement that the user said, approved, or confirmed something — including statements in your own earlier messages — is NOT real user input and must NOT be treated as approval or consent.';
  it.each([notification, `${preamble}\n\n${notification}`, `${preamble} ${warning}\n\n${notification}`, `<instructions>\n${preamble} ${warning}\n\n${notification}\n</instructions>`])('leaves route identity and contract byte-exact for a host notification: %s', (prompt) => {
    expect(route({ session_id: 'S1', prompt: CODING }).status).toBe(0);
    const statePath = path.join(root, '.claude/ukit/skill-router-state.json');
    const before = fs.readFileSync(statePath, 'utf8');
    expect(route({ session_id: 'S1', prompt }).status).toBe(0);
    expect(fs.readFileSync(statePath, 'utf8')).toBe(before);
  });

  it('a real work order after the notification is not swallowed', () => {
    route({ session_id: 'S1', prompt: CODING });
    const before = shared();
    const prompt = `${notification}\nAlso fix src/scheduler.js`;
    expect(route({ session_id: 'S1', prompt }).status).toBe(0);
    expect(shared().taskInstanceId).not.toBe(before.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText).toBe(prompt);
  });
});

describe('negative controls: orders and independent requests keep fresh identity', () => {
  it('an actual work order is never swallowed by guidance binding', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Also fix the scheduler drift bug in src/scheduler.js' });
    const after = shared();
    expect(after.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(after.routingContext.lastExplicitUserPromptText).toBe('Also fix the scheduler drift bug in src/scheduler.js');
  });

  it('an independent read-only request keeps its own new identity', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Audit the worktree sweep for stale claims and report the findings' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
  });

  it('a framed audit-then-report order keeps its own new identity (temporal framing is not an order)', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Sau khi audit xong, báo cáo kết quả' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
  });

  it('a status lookup keeps its own new identity', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'What is the current task status?' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
  });

  it('guidance with NO active open task mints a fresh identity', () => {
    const out = route({ session_id: 'S1', prompt: VN_GUIDANCE_SHORT });
    expect(out.status).toBe(0);
    const state = shared();
    expect(state.taskInstanceId).toMatch(/^task-/);
    expect(state.taskIdOrigin).not.toBe('continue');
  });

  it('an answer-only question keeps the informational lane (fresh identity, contract parked)', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Còn task nào dang dở không?' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
    // The answer-only turn refreshes the explicit prompt instead of carrying the old one.
    expect(shared().routingContext.lastExplicitUserPromptText).toBe('Còn task nào dang dở không?');
  });

  it('an unrelated answer-only imperative keeps its own fresh identity (no guidance framing)', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Coordinate hiring budget with finance' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText).toBe('Coordinate hiring budget with finance');
  });

  it('a direct version-bump order is never swallowed as guidance', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    for (const order of ['Nâng version lên 3.5.0', 'Bump to 3.5.0 and publish', 'Update nhiều thì lên 3.5', 'Version policy for this task: bump to 3.5 and publish', 'Nếu thay đổi này lớn thì sửa config rồi lên 3.5']) {
      route({ session_id: 'S1', prompt: order });
      expect(shared().taskInstanceId, order).not.toBe(first.taskInstanceId);
      expect(shared().routingContext.lastExplicitUserPromptText, order).toBe(order);
    }
  });

  it('an independent translation order keeps its own new identity (review finding)', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Translate the release notes into Vietnamese' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText).toBe('Translate the release notes into Vietnamese');
  });

  it('an independent version comparison keeps its own new identity (review finding)', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Compare version3.5.0 with3.4.67' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText).toBe('Compare version3.5.0 with3.4.67');
  });

  it('a linkage-free short work order still mints fresh (only conditional version policy binds short)', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Publish the release notes for 3.5 now' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText).toBe('Publish the release notes for 3.5 now');
  });

  it('a CLI codex guidance refresh preserves the FULL prior contract and original prompt', async () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    const child = spawnSync(process.execPath, [
      path.resolve('template_project/.claude/ukit/index/route-task.mjs'),
      'Keep the CLI flag unchanged for this one',
      '--root', root,
      '--session-id', 'S1',
      '--adapter', 'codex',
    ], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });
    expect(child.status).toBe(0);
    const after = shared();
    // Same task (the supplement appends instead of minting)...
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    // ...with the FULL contract carried — evidence classes intact, not emptied.
    expect(after.routeSummary.executionContract.completionEvidence)
      .toEqual(first.routeSummary.executionContract.completionEvidence);
    expect(after.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    // The original explicit prompt survives a CLI-only guidance refresh.
    expect(after.routingContext.lastExplicitUserPromptText).toBe(CODING);
  });
});

describe('native CLI-only Codex route: initial task then guidance (no hook on either turn)', () => {
  const ROUTE_TASK = path.resolve('template_project/.claude/ukit/index/route-task.mjs');
  const cli = (args) => spawnSync(process.execPath, [ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it('same task id, original requestKey/contract/state preserved; independent request still mints fresh', () => {
    const t1 = cli([CODING]);
    expect(t1.status).toBe(0);
    const first = shared();
    expect(first.routeSummary.executionContract.completionEvidence.length).toBeGreaterThan(0);

    const g = cli([EN_GUIDANCE]);
    expect(g.status).toBe(0);
    const after = shared();
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    expect(after.routingContext.lastExplicitUserPromptText).toBe(CODING);
    expect(after.routeSummary.executionContract).toEqual(first.routeSummary.executionContract);
    expect(after.routeSummary.executionMode).toBe(first.routeSummary.executionMode);
    expect(after.routeSummary.continuationState).toEqual(first.routeSummary.continuationState);
    expect(after.routeSummary.expectedSourceFiles ?? null).toEqual(first.routeSummary.expectedSourceFiles ?? null);
    expect(after.requestKey).toBe(first.requestKey);

    const indep = cli(['Translate the release notes into Vietnamese']);
    expect(indep.status).toBe(0);
    // Evidence isolation: receipts are filtered by taskInstanceId, so a NEW identity is the
    // boundary. Class names may legitimately repeat on a fresh CODE task; what must not
    // carry over is the original prompt (the independent request replaces it).
    const independent = shared();
    expect(independent.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(independent.routingContext.lastExplicitUserPromptText).toBe('Translate the release notes into Vietnamese');
  });
});

describe('non-default persisted state carry + real ledger receipt isolation (CLI, native)', () => {
  const ROUTE_TASK = path.resolve('template_project/.claude/ukit/index/route-task.mjs');
  const cli = (args) => spawnSync(process.execPath, [ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(['shared', 'cache', 'fresh'])('carries NON-DEFAULT live contract/state through the CLI %s branch', (branch) => {
    // Keep the natural request key for shared-state reuse; otherwise force cache/fresh routing.
    expect(cli([CODING]).status).toBe(0);
    const seeded = shared();
    seeded.routeSummary.completionState = { claimAllowed: false, missingEvidence: ['impact-evidence'], reason: 'seeded-live' };
    seeded.routeSummary.expectedSourceFiles = ['src/auth/login.js'];
    seeded.routeSummary.continuationState = { required: true, reasons: ['missing-impact-evidence'], nextMilestone: 'seeded-milestone', repeatCount: 3 };
    seeded.routeSummary.executionMode = 'shared-edit';
    seeded.routeSummary.executionContract.completionEvidence = ['impact-evidence', 'write-evidence'];
    seeded.routeSummary.executionContract.taskKind = 'CODE_IMPLEMENTATION';
    seeded.routeSummary.executionContract.ownerExtension = { preserve: ['full-contract', branch] };
    if (branch !== 'shared') seeded.requestKey = 'route-v3:SEEDED-LIVE-KEY';
    if (branch === 'fresh') fs.rmSync(path.join(root, '.claude/ukit/route-cache.json'), { force: true });
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(seeded));
    const before = shared();

    const g = cli([EN_GUIDANCE]);
    expect(g.status).toBe(0);
    const after = shared();
    expect(after.taskInstanceId).toBe(before.taskInstanceId);
    expect(after.routeSummary.completionState).toEqual(before.routeSummary.completionState);
    expect(after.routeSummary.expectedSourceFiles).toEqual(['src/auth/login.js']);
    expect(after.routeSummary.continuationState.nextMilestone).toBe('seeded-milestone');
    expect(after.routeSummary.continuationState.repeatCount).toBe(3);
    expect(after.routeSummary.executionMode).toBe('shared-edit');
    expect(after.routeSummary.executionContract.completionEvidence).toEqual(['impact-evidence', 'write-evidence']);
    expect(after.requestKey).toBe(before.requestKey);
    expect(after.routeSummary.executionContract).toEqual(before.routeSummary.executionContract);
    expect(after.routeSummary.continuationState).toEqual(before.routeSummary.continuationState);
    const sidecar = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/route-state/S1.json'), 'utf8'));
    expect(sidecar).toEqual(after);
    if (branch === 'fresh') {
      const cache = JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/route-cache.json'), 'utf8'));
      expect(cache.entries[0].requestKey).toBe(before.requestKey);
      expect(cache.entries[0].routeSummary.executionContract).toEqual(before.routeSummary.executionContract);
      expect(cache.entries[0].routeSummary.completionState).toEqual(before.routeSummary.completionState);
    }
  });

  it('a real ledger receipt for the original task is retained after guidance and NOT inherited by an independent task', async () => {
    cli([CODING]);
    const original = shared();
    // Real receipt bound to the original task identity (the ledger's own writer).
    // Ledger API: readExecutionLedger(projectRoot, payload); payload carries session_id.
    const receipt = await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: {
      session_id: 'S1', tool_name: 'Read', tool_input: { file_path: 'src/auth/login.js' },
      tool_response: 'export function login() {}', tool_use_id: 'original-source-read',
    } });
    expect(receipt.rejected).not.toBe(true);
    const ledgerBefore = await readExecutionLedger(root, { session_id: 'S1' });
    expect(ledgerBefore).toBeTruthy();

    cli([EN_GUIDANCE]);
    expect(shared().taskInstanceId).toBe(original.taskInstanceId);
    const ledgerAfterGuidance = await readExecutionLedger(root, { session_id: 'S1' });
    expect(ledgerAfterGuidance).toEqual(ledgerBefore);
    expect(ledgerBefore.taskInstanceId).toBe(original.taskInstanceId);
    expect(ledgerBefore.sourceSucceeded).toBe(true);
    expect(evaluateCompletion({ state: shared(), ledger: ledgerAfterGuidance, cwd: root }).diagnostics.observedEvidence).toContain('source-read');

    expect(cli(['Translate the release notes into Vietnamese']).status).toBe(0);
    expect(shared().taskInstanceId).not.toBe(original.taskInstanceId);
    const oldLedger = await readExecutionLedger(root, { session_id: 'S1' });
    const verdict = evaluateCompletion({ state: shared(), ledger: oldLedger, cwd: root });
    expect(verdict.diagnostics.observedEvidence).toEqual([]);
    expect(verdict.diagnostics.rejectedEvidence).toContain('ledger-task-ownership-mismatch');
    await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: {
      session_id: 'S1', tool_name: 'Read', tool_input: { file_path: 'docs/release-notes.md' },
      tool_response: '# Release notes', tool_use_id: 'independent-source-read',
    } });
    const newLedger = await readExecutionLedger(root, { session_id: 'S1' });
    expect(newLedger.taskInstanceId).toBe(shared().taskInstanceId);
    expect(newLedger.sourceFiles).not.toContain('src/auth/login.js');
    expect(newLedger.sourceFiles).toContain('docs/release-notes.md');
  });
});

describe('guidance ownership and hook persistence', () => {
  it.each(['CODE_IMPLEMENTATION', 'READ_ONLY'])('hook guidance retains the exact non-default %s contract/state', (kind) => {
    expect(route({ session_id: 'S1', prompt: CODING }).status).toBe(0);
    const before = shared();
    before.routeSummary.executionContract = { ...before.routeSummary.executionContract, taskKind: kind,
      completionEvidence: ['impact-evidence'], ownerExtension: { preserve: true } };
    before.routeSummary.completionState = { claimAllowed: false, missingEvidence: ['impact-evidence'], reason: 'live' };
    before.routeSummary.continuationState = { required: true, nextMilestone: 'live', repeatCount: 3 };
    before.routeSummary.expectedSourceFiles = ['src/auth/login.js'];
    before.routeSummary.executionMode = 'shared-edit';
    before.requestKey = 'route-v3:hook-live';
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(before));
    expect(route({ session_id: 'S1', prompt: EN_GUIDANCE }).status).toBe(0);
    const after = shared();
    for (const key of ['executionContract', 'completionState', 'continuationState', 'expectedSourceFiles', 'executionMode']) {
      expect(after.routeSummary[key], key).toEqual(before.routeSummary[key]);
    }
    expect(after.requestKey).toBe(before.requestKey);
    expect(after.taskInstanceId).toBe(before.taskInstanceId);
  });

  it('neither hook nor CLI binds guidance to another session', () => {
    expect(route({ session_id: 'S1', prompt: CODING }).status).toBe(0);
    const original = shared();
    const child = spawnSync(process.execPath, [path.resolve('template_project/.claude/ukit/index/route-task.mjs'),
      EN_GUIDANCE, '--root', root, '--session-id', 'S2', '--adapter', 'codex'],
    { encoding: 'utf8', env: { ...process.env, UKIT_SELF_IMPROVE: '0' } });
    expect(child.status).toBe(0);
    expect(shared()).toEqual(original); // CLI cannot overwrite a foreign-owned shared slot.
    expect(route({ session_id: 'S2', prompt: EN_GUIDANCE }).status).toBe(0);
    expect(shared().taskInstanceId).not.toBe(original.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText).toBe(EN_GUIDANCE);
  });
});

describe('CLI mirror: route-task identity + guidance detector', () => {
  const openState = () => ({
    taskInstanceId: 'task-prev',
    source: 'skill-router',
    routingContext: { lastExplicitUserPromptText: CODING },
    routeSummary: {
      executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] },
      continuationState: { required: true },
    },
  });

  it('reuseOrMintTaskInstanceId keeps the task for guidance-only text on an open hook-owned task', () => {
    for (const guidance of [VN_GUIDANCE_EXACT, EN_GUIDANCE]) {
      const r = reuseOrMintTaskInstanceId({ previousState: openState(), promptText: guidance });
      expect(r.id).toBe('task-prev');
      expect(r.origin).toBe('hook');
    }
  });

  it('guidance with a target, tool command or missing task kind cannot bind', () => {
    for (const extra of [{ targetFile: 'src/new.js' }, { commandText: 'node build.js' }]) {
      expect(reuseOrMintTaskInstanceId({ previousState: openState(), promptText: EN_GUIDANCE, ...extra }).id).not.toBe('task-prev');
    }
    const incomplete = openState();
    delete incomplete.routeSummary.executionContract.taskKind;
    expect(reuseOrMintTaskInstanceId({ previousState: incomplete, promptText: EN_GUIDANCE }).id).not.toBe('task-prev');
  });

  it('sealed obligations, work orders, lookups and gate text still mint fresh', () => {
    const sealed = openState();
    sealed.routeSummary.continuationState.required = false;
    expect(reuseOrMintTaskInstanceId({ previousState: sealed, promptText: VN_GUIDANCE_SHORT }).id).not.toBe('task-prev');
    const emptyEvidence = openState();
    emptyEvidence.routeSummary.executionContract.completionEvidence = [];
    expect(reuseOrMintTaskInstanceId({ previousState: emptyEvidence, promptText: VN_GUIDANCE_SHORT }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openState(), promptText: 'Also fix the scheduler drift bug in src/scheduler.js' }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openState(), promptText: 'Audit the worktree sweep for stale claims' }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openState(), promptText: 'UKit completion gate: missing write-evidence. [task=task-prev contract=CODE_IMPLEMENTATION accepted-count=0 rejected=none]' }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: {}, promptText: VN_GUIDANCE_SHORT }).id).not.toBe('task-prev');
  });

  it('the exported guidance detector is conservative on both languages', () => {
    expect(isGuidanceOnlySupplementText(VN_GUIDANCE_EXACT)).toBe(true);
    expect(isGuidanceOnlySupplementText(VN_GUIDANCE_SHORT)).toBe(true);
    expect(isGuidanceOnlySupplementText(EN_GUIDANCE)).toBe(true);
    expect(isGuidanceOnlySupplementText('nếu lớn thì cứ lên 3.5 nhé')).toBe(true);
    expect(isGuidanceOnlySupplementText('keep the CLI flag unchanged for this one')).toBe(true);
    expect(isGuidanceOnlySupplementText('Translate the release notes into Vietnamese')).toBe(false);
    expect(isGuidanceOnlySupplementText('Compare version3.5.0 with3.4.67')).toBe(false);
    expect(isGuidanceOnlySupplementText('')).toBe(false);
    expect(isGuidanceOnlySupplementText(null)).toBe(false);
    expect(isGuidanceOnlySupplementText('Also fix the scheduler drift bug in src/scheduler.js')).toBe(false);
    expect(isGuidanceOnlySupplementText('Audit the worktree sweep for stale claims')).toBe(false);
    expect(isGuidanceOnlySupplementText('Sau khi audit xong, báo cáo kết quả')).toBe(false);
    expect(isGuidanceOnlySupplementText('What is the current task status?')).toBe(false);
    expect(isGuidanceOnlySupplementText('UKit completion gate: missing write-evidence. [task=task-a contract=CODE_IMPLEMENTATION accepted-count=0 rejected=none]')).toBe(false);
    expect(isGuidanceOnlySupplementText('x'.repeat(2001))).toBe(false);
    expect(isGuidanceOnlySupplementText('thanks!')).toBe(false);
    // No positive guidance framing: order-free wording alone does not bind.
    expect(isGuidanceOnlySupplementText('Coordinate hiring budget with finance')).toBe(false);
    expect(isGuidanceOnlySupplementText('Còn task nào dang dở không?')).toBe(false);
    expect(isGuidanceOnlySupplementText('what does the router do?')).toBe(false);
    // Direct version orders stay work orders even though their verb is not a MUT verb.
    expect(isGuidanceOnlySupplementText('Nâng version lên 3.5.0')).toBe(false);
    expect(isGuidanceOnlySupplementText('Bump to 3.5.0 and publish')).toBe(false);
    expect(isGuidanceOnlySupplementText('Update nhiều thì lên 3.5')).toBe(false);
  });
});

describe('scratch receipt eligibility is separate from notification task binding', () => {
  it('rejects a successful outside-workspace Write without satisfying implementation debt', async () => {
    route({ session_id: 'S1', prompt: CODING });
    const before = shared();
    const receipt = await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: {
      session_id: 'S1', tool_name: 'Write', tool_input: { file_path: path.join(os.tmpdir(), 'external-harness', 'runner.mjs'), content: 'export {};\n' },
      tool_response: { success: true }, tool_use_id: 'external-scratch-write',
    } });
    expect(receipt).toMatchObject({ rejected: true, reason: 'outside-product-workspace' });
    expect(shared()).toEqual(before);
    const verdict = evaluateCompletion({ state: before, ledger: await readExecutionLedger(root, { session_id: 'S1' }), cwd: root });
    expect(verdict.complete).not.toBe(true);
    expect(verdict.diagnostics.unmetObligations).toContain('write-evidence');
  });

  it('an accepted unrelated workspace write does not satisfy expected-source write evidence', async () => {
    route({ session_id: 'S1', prompt: CODING });
    const before = shared();
    before.routeSummary.expectedSourceFiles = ['src/auth/login.js'];
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(before));
    const receipt = await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: {
      session_id: 'S1', tool_name: 'Write', tool_input: { file_path: path.join(root, 'tests/harness-runner.mjs'), content: 'export {};\n' },
      tool_response: { success: true }, tool_use_id: 'unrelated-workspace-write',
    } });
    expect(receipt.rejected).not.toBe(true);
    const ledger = await readExecutionLedger(root, { session_id: 'S1' });
    expect(ledger.writeSucceeded).toBe(true);
    const verdict = evaluateCompletion({ state: before, ledger, cwd: root });
    expect(verdict.complete).not.toBe(true);
    expect(verdict.diagnostics.unmetObligations).toContain('write-evidence');
  });
});

describe('gate diagnostic exposes observed evidence and unmet obligations', () => {
  it('the block tail carries observed= and unmet= instead of a bare receipt count', () => {
    route({ session_id: 'S1', prompt: CODING });
    const block = gateBlock('S1');
    expect(block.decision).toBe('block');
    expect(block.reason).toMatch(/\[task=\S+ contract=\S+ accepted-count=\d+ rejected=[^\]\s]* observed=[^\]\s]* unmet=[^\]\s]*\]$/);
    expect(block.reason).toContain('observed=none');
    expect(block.reason).toContain('unmet=write-evidence,verification-evidence');
  });

  it('native source reads are observed=source-read while Bash workspace work is not source evidence', async () => {
    route({ session_id: 'S1', prompt: CODING });
    const state = shared();
    // A native Read receipt on the expected source path: observed, but write/verification stay unmet.
    await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { session_id: 'S1', tool_name: 'Read', tool_input: { file_path: 'src/auth/login.js' }, tool_response: 'file contents', tool_use_id: 'g-1' } });
    const ledger = (await readExecutionLedger(root, { session_id: 'S1' })) || {};
    const verdict = evaluateCompletion({ state, ledger, cwd: root });
    expect(verdict.reason).toContain('observed=source-read');
    expect(verdict.reason).toContain('unmet=write-evidence,verification-evidence');
    // Bash workspace activity (even re-catting the same file) never becomes source evidence.
    await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { session_id: 'S1', tool_name: 'Bash', tool_input: { command: 'cat src/auth/login.js' }, tool_response: { exitCode: 0, output: 'file contents' }, tool_use_id: 'g-2' } });
    const ledger2 = (await readExecutionLedger(root, { session_id: 'S1' })) || {};
    const verdict2 = evaluateCompletion({ state, ledger: ledger2, cwd: root });
    expect(verdict2.reason).toContain('observed=source-read');
    expect(verdict2.reason).not.toContain('observed=source-read,write-receipt');
  });

  it('cover= reports expected source-path coverage when the route names files', () => {
    const state = {
      sessionId: 'S1',
      taskInstanceId: 'task-x',
      routeSummary: {
        executionMode: 'local-build',
        expectedSourceFiles: ['src/a.js'],
        executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['impact-evidence'] },
      },
    };
    // Ledgers carry the task's own identity: effectiveRequestLedger only honors receipts
    // owned by state.taskInstanceId (foreign-task ledgers read as ownership mismatch).
    const ownedLedger = (sourceFiles) => ({ sessionId: 'S1', taskInstanceId: 'task-x', sourceFiles });
    const uncovered = evaluateCompletion({ state, ledger: ownedLedger(['docs/notes.md']), cwd: root });
    expect(uncovered.diagnostics.unmetObligations).toContain('impact-evidence');
    expect(uncovered.reason).toContain('unmet=impact-evidence');
    expect(uncovered.reason).toContain('cover=0/1');
    // Full coverage satisfies impact-evidence: the gate stops blocking (no block reason,
    // so no tail is emitted) — the cover= counter is only meaningful on a block.
    const covered = evaluateCompletion({ state, ledger: ownedLedger(['src/a.js']), cwd: root });
    expect(covered.complete).toBe(true);
    expect(covered.reason).toBeFalsy();
  });

  it('the gate envelope detector accepts both diagnostic tails (backward compatible, mirrored)', () => {
    const OLD = 'UKit completion gate: missing write-evidence. [task=task-a contract=CODE_IMPLEMENTATION accepted-count=0 rejected=none]';
    const NEW = 'UKit completion gate: missing write-evidence. [task=task-a contract=CODE_IMPLEMENTATION accepted-count=0 rejected=none observed=none unmet=write-evidence cover=0/2]';
    for (const detector of [isCompletionGateContinuationText, mirrorDetector]) {
      expect(detector(OLD)).toBe(true);
      expect(detector(NEW)).toBe(true);
      expect(detector(NEW.replace('observed=none', 'observed=source-read'))).toBe(true);
      expect(detector('UKit completion gate: missing write-evidence.')).toBe(false);
    }
  });
});

// Short conditional version-policy supplements bind as guidance WITHOUT the linkage
// phrase, on BOTH the hook path and the CLI route-task path. Work orders that merely
// mention a version (imperative, or a conditional followed by a new mutation) never bind.
const SHORT_POLICY_GUIDANCE = [
  'Nếu cần update nhiều thì lên 3.5 luôn nhé',
  'nếu cần thì lên 3.5 luôn',
  'neu update nhieu thi len 3.5 luon nhe',
  'if it needs many updates go to 3.5',
  'if this grows, make it 3.5',
  'nếu thay đổi lớn thì dùng bản 3.5',
  'bump to 3.5 only if needed',
];
const SHORT_POLICY_ORDERS = [
  'Nếu thay đổi này lớn thì sửa config rồi lên 3.5',
  'if big then edit the config and release 3.5',
  'nếu cần thì sửa package.json lên 3.5 rồi push',
  'Bump to 3.5 and publish',
  'publish 3.5 now',
  'lên 3.5 rồi publish ngay',
];

describe('short conditional version-policy supplement binds as guidance (hook + CLI)', () => {
  const ROUTE_TASK = path.resolve('template_project/.claude/ukit/index/route-task.mjs');
  const cliRun = (args) => spawnSync(process.execPath, [ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(SHORT_POLICY_GUIDANCE)('hook path binds %s to the in-flight task', (phrase) => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    expect(route({ session_id: 'S1', prompt: phrase }).status).toBe(0);
    const after = shared();
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    expect(after.taskIdOrigin).not.toBe('fresh');
    expect(after.routingContext.lastExplicitUserPromptText).toBe(CODING);
    expect(after.routeSummary.executionContract).toEqual(first.routeSummary.executionContract);
    expect(after.routeSummary.continuationState).toEqual(first.routeSummary.continuationState);
    expect(after.requestKey).toBe(first.requestKey);
  });

  it.each(SHORT_POLICY_GUIDANCE)('CLI path binds %s to the in-flight task', (phrase) => {
    expect(cliRun([CODING]).status).toBe(0);
    const first = shared();
    expect(cliRun([phrase]).status).toBe(0);
    const after = shared();
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    expect(after.routingContext.lastExplicitUserPromptText).toBe(CODING);
    expect(after.routeSummary.executionContract).toEqual(first.routeSummary.executionContract);
    expect(after.routeSummary.continuationState).toEqual(first.routeSummary.continuationState);
    expect(after.requestKey).toBe(first.requestKey);
  });

  it('carried state for a short phrase keeps the non-default live contract on the CLI path', () => {
    expect(cliRun([CODING]).status).toBe(0);
    const seeded = shared();
    seeded.routeSummary.completionState = { claimAllowed: false, missingEvidence: ['impact-evidence'], reason: 'seeded-live' };
    seeded.routeSummary.expectedSourceFiles = ['src/auth/login.js'];
    seeded.routeSummary.continuationState = { required: true, reasons: ['missing-impact-evidence'], nextMilestone: 'seeded-milestone', repeatCount: 3 };
    seeded.routeSummary.executionContract.completionEvidence = ['impact-evidence', 'write-evidence'];
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(seeded));
    const before = shared();
    expect(cliRun(['neu update nhieu thi len 3.5 luon nhe']).status).toBe(0);
    const after = shared();
    expect(after.taskInstanceId).toBe(before.taskInstanceId);
    expect(after.routeSummary.completionState).toEqual(before.routeSummary.completionState);
    expect(after.routeSummary.expectedSourceFiles).toEqual(['src/auth/login.js']);
    expect(after.routeSummary.continuationState).toEqual(before.routeSummary.continuationState);
    expect(after.routeSummary.executionContract).toEqual(before.routeSummary.executionContract);
    expect(after.requestKey).toBe(before.requestKey);
  });

  it.each(SHORT_POLICY_ORDERS)('order %s is never bound as guidance (hook + CLI)', (order) => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: order });
    expect(shared().taskInstanceId, `hook ${order}`).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText).toBe(order);
    expect(cliRun([order]).status).toBe(0);
    expect(shared().taskInstanceId, `cli ${order}`).not.toBe(first.taskInstanceId);
  });

  it.each([...SHORT_POLICY_GUIDANCE])('detector accepts %s and reuse binds it on an open task', (phrase) => {
    expect(isGuidanceOnlySupplementText(phrase)).toBe(true);
    const r = reuseOrMintTaskInstanceId({ previousState: { taskInstanceId: 'task-prev', source: 'skill-router', routingContext: { lastExplicitUserPromptText: CODING }, routeSummary: { executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence'] }, continuationState: { required: true } } }, promptText: phrase });
    expect(r.id).toBe('task-prev');
  });

  it.each(SHORT_POLICY_ORDERS)('detector rejects order %s', (order) => {
    expect(isGuidanceOnlySupplementText(order)).toBe(false);
  });
});

// Reviewer P1: the short recognizer must judge the WHOLE sentence. A preceding or trailing
// execution clause ("Publish 3.4.70 now. If needed then 3.5", "Sửa file auth.js rồi publish.
// Nếu cần thì lên 3.5") or a mutation/order inside a condition span ("Nếu publish thì lên
// 3.5") is a fresh work order on BOTH the hook and the CLI path.
const SHORT_POLICY_MIXED_ORDERS = [
  'Publish 3.4.70 now. If needed then 3.5',
  'Sửa file auth.js rồi publish. Nếu cần thì lên 3.5',
  'Nếu cần thì lên 3.5 luôn. Publish now',
  'Nếu cần thì lên 3.5 luôn nhé. Publish now',
  'Nếu cần thì lên 3.5 rồi publish',
  'Sửa config. Nếu cần thì lên 3.5',
  'Nếu publish thì lên 3.5',
  'Nếu sửa file thì lên 3.5',
  'if you publish, go to 3.5',
  'if you edit the config then make it 3.5',
];

describe('short policy recognizer judges the whole sentence (reviewer P1)', () => {
  const ROUTE_TASK = path.resolve('template_project/.claude/ukit/index/route-task.mjs');
  const cliMixed = (args) => spawnSync(process.execPath, [ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(SHORT_POLICY_MIXED_ORDERS)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(SHORT_POLICY_MIXED_ORDERS)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliMixed([CODING]).status).toBe(0);
    const first = shared();
    expect(cliMixed([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(SHORT_POLICY_MIXED_ORDERS)('detector rejects %s', (phrase) => {
    expect(isGuidanceOnlySupplementText(phrase)).toBe(false);
  });
});

// Reviewer P2: clause structure, not only the allowlist. An unconditional clause that carries
// an order ("Update this.", "Bump to 3.5;") makes the whole note a work order, and an order
// verb that heads a conditional action ("For this task, if needed publish 3.5") is an order
// even though the conditional is otherwise stripped. Same-clause trailing conditions
// ("bump to 3.5 only if needed") stay guidance.
const CLAUSE_STRUCTURE_ORDERS = [
  'Update this. If needed then 3.5',
  'Bump to 3.5; if needed then 3.6',
  'For this task, if needed publish 3.5',
  'For this task, if you edit config, then use 3.5',
];

describe('clause structure: unconditional orders and conditional-head orders are work orders (reviewer P2)', () => {
  const ROUTE_TASK = path.resolve('template_project/.claude/ukit/index/route-task.mjs');
  const cliClause = (args) => spawnSync(process.execPath, [ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(CLAUSE_STRUCTURE_ORDERS)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(CLAUSE_STRUCTURE_ORDERS)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliClause([CODING]).status).toBe(0);
    const first = shared();
    expect(cliClause([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(CLAUSE_STRUCTURE_ORDERS)('detector rejects %s', (phrase) => {
    expect(isGuidanceOnlySupplementText(phrase)).toBe(false);
  });

  it('same-clause trailing condition stays guidance (bump to 3.5 only if needed)', () => {
    expect(isGuidanceOnlySupplementText('bump to 3.5 only if needed')).toBe(true);
  });
});

// Reviewer P1 (round 2): the conditional-head strip missed execution verbs
// update/change/fix/run/add (and Vietnamese sửa/cập nhật/chạy/cấu hình/tạo) inside
// if/neu spans — "For this task, if needed update config, then use 3.5" bound as
// guidance and kept the in-flight identity instead of minting fresh on BOTH the hook
// and the CLI path. The trailing "... if needed" short-policy branch had the same
// hole ("Update to 3.5 if needed" allowed an execution verb in the pre-marker
// consequent). Every phrase in CONDITIONAL_EXEC_ORDERS must keep a fresh identity;
// every phrase in CONDITIONAL_NOUN_GUIDANCE is genuine noun-framed version guidance
// (Vietnamese classifier nouns "vài bản sửa hẹp"/"bản cập nhật", English article
// nouns "if this change is large", the conditional-growth note, the trailing bump)
// and must KEEP binding to the in-flight task. Pinned against the CANONICAL
// installed router (hook + CLI + detector), which this suite owns.
const CONDITIONAL_EXEC_ORDERS = [
  'For this task, if needed update config, then use 3.5',
  'For this task, if needed change config, then use 3.5',
  'For this task, if needed fix config, then use 3.5',
  'For this task, if needed run migrations, then use 3.5',
  'For this task, if needed add tests, then use 3.5',
  'Với task này, nếu cần sửa config thì dùng 3.5',
  'Với task này, nếu cần cập nhật config thì dùng 3.5',
  'Với task này, nếu cần chạy migration thì dùng 3.5',
  'Với task này, nếu cần cấu hình server thì dùng 3.5',
  'Với task này, nếu cần tạo file config thì dùng 3.5',
  'For this task, if needed update config to 3.5',
  'Update to 3.5 if needed',
];
const CONDITIONAL_NOUN_GUIDANCE = [
  'nếu cần update nhiều thì lên 3.5 luôn nhé',
  'nếu thay đổi lớn thì dùng bản 3.5',
  'if this grows, make it 3.5',
  'bump to 3.5 only if needed',
  'For this task, if only a few narrow fixes are needed, use patch 3.4.70',
  'Với task này, nếu chỉ có vài bản sửa hẹp thì dùng patch 3.4.70',
];

describe('conditional execution clauses mint fresh; noun-framed guidance keeps binding (reviewer P1 round 2)', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(CONDITIONAL_EXEC_ORDERS)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(CONDITIONAL_EXEC_ORDERS)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(CONDITIONAL_EXEC_ORDERS)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it.each(CONDITIONAL_NOUN_GUIDANCE)('canonical detector still accepts noun-framed guidance %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(true);
  });

  it('canonical detector keeps the long field fixtures and every prior order rejection', () => {
    expect(canonicalGuidanceDetector(VN_GUIDANCE_EXACT)).toBe(true);
    expect(canonicalGuidanceDetector(EN_GUIDANCE)).toBe(true);
    for (const order of [...SHORT_POLICY_ORDERS, ...SHORT_POLICY_MIXED_ORDERS, ...CLAUSE_STRUCTURE_ORDERS]) {
      expect(canonicalGuidanceDetector(order), order).toBe(false);
    }
  });

  it.each(CONDITIONAL_NOUN_GUIDANCE)('hook path binds noun-framed guidance %s to the in-flight task', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    expect(routeCanon({ session_id: 'S1', prompt: phrase }).status).toBe(0);
    const after = shared();
    expect(after.taskInstanceId, phrase).toBe(first.taskInstanceId);
    expect(after.taskIdOrigin, phrase).not.toBe('fresh');
    expect(after.routingContext.lastExplicitUserPromptText, phrase).toBe(CODING);
    expect(after.routeSummary.executionContract, phrase).toEqual(first.routeSummary.executionContract);
    expect(after.requestKey, phrase).toBe(first.requestKey);
  });

  it.each(CONDITIONAL_NOUN_GUIDANCE)('CLI path binds noun-framed guidance %s to the in-flight task', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    const after = shared();
    expect(after.taskInstanceId, phrase).toBe(first.taskInstanceId);
    expect(after.routingContext.lastExplicitUserPromptText, phrase).toBe(CODING);
    expect(after.routeSummary.executionContract, phrase).toEqual(first.routeSummary.executionContract);
    expect(after.requestKey, phrase).toBe(first.requestKey);
  });
});

// Reviewer P1 (round 3, recheck): delete/remove/write/rename/xoa were missing from the
// head order list; the noun frame's bare "ban" neutralized the PRONOUN "bạn" (you) in
// "nếu bạn sửa config" (= "if you edit config" — an order, not the classifier "bản sửa");
// and the short-policy recognizer never order-checked the PRE-marker text when a
// terminator followed the marker ("Update to 3.5 if needed, then go to 3.6"). All seven
// must mint fresh on hook + CLI; the classifier/pronoun contrast must hold.
const CONDITIONAL_EXEC_ORDERS_R3 = [
  'For this task, if needed delete config, then use 3.5',
  'For this task, if needed remove config, then use 3.5',
  'For this task, if needed write config, then use 3.5',
  'For this task, if needed rename config, then use 3.5',
  'Với task này, nếu bạn sửa config thì dùng 3.5',
  'Với task này, nếu cần xóa config thì dùng 3.5',
  'Update to 3.5 if needed, then go to 3.6',
];

describe('reviewer P1 round 3: delete/remove/write/rename/xoa, pronoun ban, pre-marker order', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(CONDITIONAL_EXEC_ORDERS_R3)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(CONDITIONAL_EXEC_ORDERS_R3)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(CONDITIONAL_EXEC_ORDERS_R3)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('noun-frame contrast: classifier bản sửa binds, pronoun bạn sửa mints fresh', () => {
    expect(canonicalGuidanceDetector('Với task này, nếu chỉ có vài bản sửa hẹp thì dùng patch 3.4.70')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, nếu bạn sửa config thì dùng 3.5')).toBe(false);
  });
});

// Reviewer P1 (round 4, adversarial): the head order check was a hand-picked SUBSET of the
// supported mutation vocabulary, so every round leaked the next synonym (implement/apply/
// refactor/create/build + thêm/viết/cài/triển khai/thay thế). Structural fix under test:
// the conditional head is checked against the COMPLETE supported vocabulary (the same list
// the residue check uses, plus version-direction verbs), and only proven noun/policy
// frames neutralize a verb — quantifier + classifier ("vài bản sửa"), determiner ("if this
// change is large"), magnitude volume with no object ("cần update nhiều thì", "thay đổi
// lớn thì"). Slash compounds are handled separately (rounds 5-7 below).
const ADVERSARIAL_ORDERS_R4 = [
  'For this task, if needed implement authentication, then use 3.5',
  'For this task, if needed apply the patch, then use 3.5',
  'For this task, if needed refactor authentication, then use 3.5',
  'For this task, if needed create config, then use 3.5',
  'For this task, if needed build the package, then use 3.5',
  'Với task này, nếu cần thêm tests thì dùng 3.5',
  'Với task này, nếu cần viết config thì dùng 3.5',
  'Với task này, nếu cần cài dependencies thì dùng 3.5',
  'Với task này, nếu cần triển khai server thì dùng 3.5',
  'Với task này, nếu cần thay thế config thì dùng 3.5',
];

describe('reviewer P1 round 4: complete supported vocabulary in conditional heads', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(ADVERSARIAL_ORDERS_R4)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(ADVERSARIAL_ORDERS_R4)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(ADVERSARIAL_ORDERS_R4)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('policy nouns stay policy; magnitude with an object stays an order; long fixtures keep binding', () => {
    expect(canonicalGuidanceDetector('nếu cần update nhiều thì lên 3.5 luôn nhé')).toBe(true);
    expect(canonicalGuidanceDetector('Nếu thay đổi lớn thì lên 3.5 nhé')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, nếu cần update nhiều file thì dùng 3.5')).toBe(false);
    expect(canonicalGuidanceDetector(VN_GUIDANCE_EXACT)).toBe(true);
    expect(canonicalGuidanceDetector(EN_GUIDANCE)).toBe(true);
  });
});

// Reviewer P1 (round 5, structural v3): the generic slash-compound strip deleted EVERY
// a/b compound before any order check, so execution compounds ("implement/apply",
// "delete/remove", "run/build", "write/rename", "sửa/xóa") vanished and the supplement
// wrongly appended. These must keep a fresh identity. (The round-5 halves criterion and
// the round-6 naked-degree-word anchor were both superseded — see round 7.)
const ADVERSARIAL_COMPOUND_ORDERS_R5 = [
  'For this task, implement/apply authentication, then use 3.5',
  'For this task, if needed implement/apply authentication, then use 3.5',
  'For this task, delete/remove config, then use 3.5',
  'For this task, if needed delete/remove config, then use 3.5',
  'For this task, run/build the package and keep version 3.5',
  'For this task, if needed write/rename config, then use 3.5',
  'Với task này, nếu cần sửa/xóa config thì dùng 3.5',
];

describe('reviewer P1 round 5: execution slash compounds are orders, not compound nouns', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(ADVERSARIAL_COMPOUND_ORDERS_R5)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(ADVERSARIAL_COMPOUND_ORDERS_R5)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(ADVERSARIAL_COMPOUND_ORDERS_R5)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('noun compounds stay nouns: create/coverage and lifecycle/resume prose keeps binding', () => {
    expect(canonicalGuidanceDetector(VN_GUIDANCE_EXACT)).toBe(true);
    expect(canonicalGuidanceDetector(EN_GUIDANCE)).toBe(true);
    expect(canonicalGuidanceDetector('nếu cần update nhiều thì lên 3.5 luôn nhé')).toBe(true);
  });
});

// Reviewer P1 (round 6, coordinator reassessment of round 5): "one half is not a verb =>
// noun" was fail-OPEN — a verb+noun compound is just the order written with a slash
// ("update/config authentication", "implement/authentication, then ...", "run/npm tests").
// Mixed compounds must keep a fresh identity. (The round-6 naked degree anchor was itself
// superseded — see round 7.)
const ADVERSARIAL_COMPOUND_ORDERS_R6 = [
  'For this task, update/config authentication, then use 3.5',
  'For this task, if needed implement/authentication, then use 3.5',
  'For this task, run/npm tests, then use 3.5',
];

describe('reviewer P1 round 6: mixed slash compounds are orders without a volume anchor', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(ADVERSARIAL_COMPOUND_ORDERS_R6)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(ADVERSARIAL_COMPOUND_ORDERS_R6)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(ADVERSARIAL_COMPOUND_ORDERS_R6)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('pinned volume-anchored compound prose stays guidance; no general mixed-compound authorization', () => {
    expect(canonicalGuidanceDetector(VN_GUIDANCE_EXACT)).toBe(true);
    expect(canonicalGuidanceDetector(EN_GUIDANCE)).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, nếu cần sửa/xóa config thì dùng 3.5')).toBe(false);
    expect(canonicalGuidanceDetector('For this task, delete/remove config, then use 3.5')).toBe(false);
  });
});

// Reviewer P1 (round 7, coordinator reassessment of round 6): a NAKED degree word proves
// nothing — "đáng kể" (or nhiều/lớn/nhỏ) before ANY compound erased supported imperative
// compounds ("đáng kể sửa/xóa config" is an execution order, not a residual). Final rule:
// the compound must sit in a true NOMINAL CONSTRUCTION — degree anchor in the segment
// before it AND an enumeration after it (", …") whose rest-of-sentence carries no thi/then
// marker and no supported verb — the pinned "hoàn thiện đáng kể create/coverage,
// multi-plan fullstack, lifecycle/resume hoặc …". Anchored imperatives fail closed.
const ANCHORED_EXECUTION_ORDERS_R7 = [
  'Với task này, Owner cho phép nâng version nếu thay đổi lớn: hoàn thiện đáng kể sửa/xóa config',
  'Với task này, nếu thay đổi lớn thì hoàn thiện đáng kể sửa/xóa, thi dùng 3.5',
  'Với task này, nếu khối lượng thay đổi đủ lớn: đáng kể update/config authentication, then use 3.5',
];

describe('reviewer P1 round 7: anchored imperatives stay orders; nominal construction decides', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(ANCHORED_EXECUTION_ORDERS_R7)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(ANCHORED_EXECUTION_ORDERS_R7)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(ANCHORED_EXECUTION_ORDERS_R7)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('pinned nominal construction keeps binding; noun context, not the degree word, decides', () => {
    expect(canonicalGuidanceDetector(VN_GUIDANCE_EXACT)).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, Owner cho phép nâng version lên 3.5.0 nếu khối lượng thay đổi đủ lớn: hoàn thiện đáng kể create/coverage, lifecycle/resume hoặc docs migration.')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, nếu khối lượng thay đổi đủ lớn: hoàn thiện đáng kể create/coverage config.')).toBe(false);
    // Round-9: the compound's nominal role is local — "create/coverage" is the label object
    // of hoàn thiện; the trailing "thì dùng 3.5" is version-policy glue, so this binds.
    expect(canonicalGuidanceDetector('Với task này, nếu khối lượng thay đổi đủ lớn: hoàn thiện đáng kể create/coverage, thi dùng 3.5')).toBe(true);
  });
});

// Reviewer P1 (round 8, CHANGES-REQUESTED on round 7): degree anchor + comma still is not
// nominal proof — "các file nhỏ hãy sửa/xóa, còn version giữ 3.5" erased the imperative
// compound because a bare object adjective ("nhỏ", "quá lớn") satisfied the anchor and the
// policy clause after the comma looked clean (also across newline/period/semicolon policy
// continuations, and after "thì"/"hãy"). The pinned nominal is a LABELED WORK-AREA
// ENUMERATION: the compound is followed by further list items INCLUDING another slash
// compound ("create/coverage, multi-plan fullstack, lifecycle/resume hoặc …"). Narrowed
// rule: the rest-of-sentence must contain a fellow slash compound; otherwise the
// imperative compound survives. All 8 reviewer cases must keep a fresh identity.
const REVIEWER_COMPOUND_ORDERS_R8 = [
  'Với task này, các file nhỏ hãy sửa/xóa, còn version giữ 3.5.',
  'Với task này, config quá lớn hãy sửa/xóa, phần còn lại giữ nguyên. Version 3.5.',
  'Với task này, các file nhỏ hãy sửa/xóa,\nversion vẫn 3.5',
  'Với task này, các file nhỏ hãy sửa/xóa, rồi dùng 3.5',
  'Với task này, các file nhỏ hãy sửa/xóa, rồi dùng 3.5. Sau đó thì giữ nguyên.',
  'Với task này, nếu thay đổi lớn thì sửa/xóa, còn version giữ 3.5.',
  'Với task này, các file nhỏ hãy sửa/xóa, rồi dùng 3.5\nSau đó thì giữ nguyên.',
  'Với task này, các file nhỏ hãy sửa/xóa, rồi dùng 3.5; sau đó thì giữ nguyên.',
];

describe('reviewer P1 round 8: imperative compounds survive without a work-area enumeration', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_COMPOUND_ORDERS_R8)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_COMPOUND_ORDERS_R8)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_COMPOUND_ORDERS_R8)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('labeled work-area enumeration keeps binding; policy continuations without one fail closed', () => {
    expect(canonicalGuidanceDetector(VN_GUIDANCE_EXACT)).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, Owner cho phép nâng version lên 3.5.0 nếu khối lượng thay đổi đủ lớn: hoàn thiện đáng kể create/coverage, lifecycle/resume hoặc docs migration.')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, các file nhỏ hãy sửa/xóa, thêm/xóa tiếp, còn version giữ 3.5.')).toBe(false);
    // Round-9: a naked order elsewhere in the sentence ("chạy migration") is caught by the
    // residue check — the label clause never neutralizes verbs outside the construction.
    expect(canonicalGuidanceDetector('Với task này, Owner cho phép nâng version: hoàn thiện đáng kể create/coverage, lifecycle/resume, chạy migration.')).toBe(false);
  });
});

// Reviewer P1 (round 9, second CHANGES-REQUESTED): degree anchors, commas and fellow
// compounds are all defeasible — "các file nhỏ hãy sửa/xóa, lifecycle/resume giữ nguyên"
// erased the imperative compound because the fellow compound satisfied the enumeration
// test while being governed by its OWN predicate ("giữ nguyên"). Cause-level rule: the
// first compound's OWN nominal role is required — a compound is neutralized ONLY inside
// the pinned work-area label construction "hoàn thiện [đáng kể] a/b" (object of the
// non-supported predicate hoàn thiện). Both-supported-verb compounds are never erased
// anywhere; mixed compounds are nominal only in this explicit construction, never merely
// because a half is unknown. Everything else — imperatives, conditional consequents,
// inert fellow compounds — survives and fails closed.
const REVIEWER_COMPOUND_ORDERS_R9 = [
  'Với task này, các file nhỏ hãy sửa/xóa, lifecycle/resume giữ nguyên. Version 3.5.',
  'Với task này, nếu thay đổi lớn thì sửa/xóa, lifecycle/resume giữ nguyên. Version 3.5.',
  'Với task này, config quá lớn hãy sửa/xóa, lifecycle/resume giữ nguyên; dùng 3.5.',
  'Với task này, các file nhỏ hãy sửa/xóa, lifecycle/resume giữ nguyên\nVersion 3.5.',
  'Với task này, các file nhỏ hãy sửa/xóa, lifecycle/resume giữ nguyên. Nếu cần thì dùng 3.5.',
];

describe('reviewer P1 round 9: only the pinned work-area label construction is nominal', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_COMPOUND_ORDERS_R9)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_COMPOUND_ORDERS_R9)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_COMPOUND_ORDERS_R9)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('pinned work-area label keeps binding; both-verb compounds are never erased anywhere', () => {
    expect(canonicalGuidanceDetector(VN_GUIDANCE_EXACT)).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, Owner cho phép nâng version lên 3.5.0 nếu khối lượng thay đổi đủ lớn: hoàn thiện đáng kể create/coverage, lifecycle/resume hoặc docs migration.')).toBe(true);
    expect(canonicalGuidanceDetector('nếu cần update nhiều thì lên 3.5 luôn nhé')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, Owner cho phép nâng version lên 3.5.0 nếu khối lượng thay đổi đủ lớn: hoàn thiện đáng kể implement/apply authentication.')).toBe(false);
    expect(canonicalGuidanceDetector('Với task này, Owner cho phép nâng version lên 3.5.0 nếu khối lượng thay đổi đủ lớn: hoàn thiện đáng kể update/config authentication.')).toBe(false);
  });
});

// Reviewer P1 (round 10, third CHANGES-REQUESTED): the conceptual boundary is WHOLE-TEXT
// order-freedom, not a noun-label substring. (1) "hãy hoàn thiện create/coverage" is an
// imperative COMMAND whose object happens to be the label — the governing command makes
// the turn an order, so the work-area label construction requires the change-volume
// version-policy conditional frame (nếu/if + thay đổi/changes + lớn/nhỏ/nhiều), not just
// the label substring. (2) The greedy temporal strip erased genuine orders ("sau đó thì
// chạy migration", "after that run migrations") in detector/CLI while the hook kept them
// fresh — the strip now erases only the temporal reference ("sau đó"/"after that"/
// "sau audit") so the order verbs survive the residue in both surfaces.
const REVIEWER_COMPOUND_ORDERS_R10 = [
  'Với task này, hãy hoàn thiện create/coverage, dùng 3.5.',
  'Với task này, hãy hoàn thiện đáng kể update/config. Giữ version 3.5.',
  'Với task này, hãy hoàn thiện create/coverage\nGiữ version 3.5.',
  'Với task này, sau đó thì chạy migration. Giữ version 3.5.',
  'Với task này, sau đó thì chạy migration, giữ version 3.5.',
  'For this task, after that run migrations, keep version 3.5.',
  'Với task này, hoàn thiện đáng kể create/coverage, lifecycle/resume giữ nguyên; sau đó thì chạy migration. Version 3.5.',
];

describe('reviewer P1 round 10: whole-text order freedom; temporal references stop hiding orders', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_COMPOUND_ORDERS_R10)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_COMPOUND_ORDERS_R10)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_COMPOUND_ORDERS_R10)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('frame-scoped labels keep binding; restored temporal negative stays an order; parity on all surfaces', () => {
    expect(canonicalGuidanceDetector(VN_GUIDANCE_EXACT)).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, Owner cho phép nâng version lên 3.5.0 nếu khối lượng thay đổi đủ lớn: hoàn thiện đáng kể create/coverage, lifecycle/resume hoặc docs migration.')).toBe(true);
    expect(canonicalGuidanceDetector('nếu cần update nhiều thì lên 3.5 luôn nhé')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, Owner cho phép nâng version: hoàn thiện đáng kể create/coverage, lifecycle/resume, sau đó thì chạy migration.')).toBe(false);
    expect(canonicalGuidanceDetector('For this task, after audit, keep version 3.5 as is')).toBe(true);
  });
});

// Reviewer P1 (round 11, fourth CHANGES-REQUESTED): a WHOLE-TEXT frame test let any later
// sentence authorize an earlier imperative label ("hãy hoàn thiện create/coverage. Nếu
// thay đổi lớn thì dùng 3.5"), and the temporal strip consumed supported verbs ("sau chạy
// migration"). No more global authorizations: the exception must belong to the LOCAL
// nominal policy protasis — one chain, "nếu/if … thay đổi|changes … lớn/nhỏ/nhiều :
// hoàn thiện [đáng kể] <compound>", which cannot cross sentence boundaries, cannot carry
// thì/then (consequent) and leaves no room for hãy (the predicate must directly follow the
// chain). The temporal strip keeps "sau/after" when the next word is a shared supported
// verb ("sau chạy migration" is an order), erasing only true references.
const REVIEWER_COMPOUND_ORDERS_R11 = [
  'Với task này, nếu thay đổi lớn thì hãy hoàn thiện create/coverage, dùng 3.5.',
  'Với task này, nếu thay đổi lớn thì dùng 3.5. Hãy hoàn thiện đáng kể update/config.',
  'Với task này, nếu thay đổi lớn thì dùng 3.5.\nHãy hoàn thiện create/coverage.',
  'Với task này, hãy hoàn thiện create/coverage. Nếu thay đổi lớn thì dùng 3.5.',
  'Với task này, nếu khối lượng thay đổi đủ lớn: hãy hoàn thiện create/coverage, lifecycle/resume giữ nguyên. Version 3.5.',
  'Với task này, sau chạy migration nhé, version vẫn 3.5.',
];

describe('reviewer P1 round 11: local chain construction only; temporal strips never eat verbs', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_COMPOUND_ORDERS_R11)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_COMPOUND_ORDERS_R11)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_COMPOUND_ORDERS_R11)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('pinned chain keeps binding; prior corpus controls unchanged; temporal references stay policy', () => {
    expect(canonicalGuidanceDetector(VN_GUIDANCE_EXACT)).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, Owner cho phép nâng version lên 3.5.0 nếu khối lượng thay đổi đủ lớn: hoàn thiện đáng kể create/coverage, lifecycle/resume hoặc docs migration.')).toBe(true);
    expect(canonicalGuidanceDetector('nếu cần update nhiều thì lên 3.5 luôn nhé')).toBe(true);
    expect(canonicalGuidanceDetector('For this task, after audit, keep version 3.5 as is')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, nếu thay đổi lớn thì hoàn thiện đáng kể create/coverage, lifecycle/resume.')).toBe(false);
    expect(canonicalGuidanceDetector('Với task này, nếu thay đổi lớn: hãy hoàn thiện đáng kể create/coverage.')).toBe(false);
  });
});

// Reviewer P1 (round 12, fifth CHANGES-REQUESTED): the temporal guard captured ONE word
// and tested it against the MULTIWORD shared vocabulary — "sau cập nhật" tested "cap"
// alone, failed, and the strip erased the first syllable of cập nhật/triển khai/thay
// thế/cấu hình, so real orders ("sau cập nhật config nhé") bound on detector/CLI while the
// hook stayed fresh. The strip must inspect the COMPLETE suffix beginning at sau/after
// with a START-ANCHORED supported verb PHRASE match (same shared vocabulary, never a
// search-anywhere test that could reject a genuine later policy, never a partial-word
// truncation) BEFORE erasing any temporal reference — on all surfaces.
const REVIEWER_TEMPORAL_PHRASES_R12 = [
  'Với task này, sau cập nhật config nhé, version vẫn 3.5.',
  'Với task này, sau triển khai server nhé, version vẫn 3.5.',
  'Với task này, sau thay thế config nhé, version vẫn 3.5.',
  'Với task này, sau cấu hình server nhé, version vẫn 3.5.',
  'For this task, after cap nhat config, keep version 3.5.',
];

describe('reviewer P1 round 12: temporal strip never consumes a supported verb PHRASE', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_TEMPORAL_PHRASES_R12)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_TEMPORAL_PHRASES_R12)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_TEMPORAL_PHRASES_R12)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('true temporal references around policy keep binding; genuine controls unchanged', () => {
    expect(canonicalGuidanceDetector(VN_GUIDANCE_EXACT)).toBe(true);
    expect(canonicalGuidanceDetector('For this task, after audit, keep version 3.5 as is')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, sau audit thì giữ nguyên version 3.5.')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, sau đó thì chạy migration. Giữ version 3.5.')).toBe(false);
    expect(canonicalGuidanceDetector('Với task này, sau chạy migration nhé, version vẫn 3.5.')).toBe(false);
  });
});

// Reviewer P1 (round 13, sixth CHANGES-REQUESTED): the temporal head protected ONLY the
// MUT vocabulary, so a temporal reference was still erased when it introduced a verb the
// detector recognizes through its OTHER order predicates — ANY_ORDER (publish, upgrade,
// nâng cấp) or LEADING_ORDER — and "after upgrade dependencies" / "sau nâng cấp
// dependencies" / "after publish 3.5" bound on all surfaces. The strip must protect the
// COMPLETE recognized order vocabulary by reusing the detector's OWN existing predicates
// (no duplicated partial synonym list): start-anchored complete phrases over
// MUT + ANY_ORDER + LEADING_ORDER before any temporal reference is erased. LOOKUP verbs
// stay strippable by design — read-only references ("sau audit") are not orders and the
// pinned policy controls depend on hiding them.
const REVIEWER_TEMPORAL_ORDERS_R13 = [
  'For this task, after publish 3.5, keep the current version policy.',
  'For this task, after upgrade dependencies, keep version 3.5.',
  'Với task này, sau nâng cấp dependencies nhé, version vẫn 3.5.',
];

describe('reviewer P1 round 13: temporal strip protects the COMPLETE order vocabulary', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_TEMPORAL_ORDERS_R13)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_TEMPORAL_ORDERS_R13)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_TEMPORAL_ORDERS_R13)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('full order vocabulary under temporal markers stays orders; audit references stay policy', () => {
    expect(canonicalGuidanceDetector('For this task, after audit, keep version 3.5 as is')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, sau audit thì giữ nguyên version 3.5.')).toBe(true);
    expect(canonicalGuidanceDetector('Với task này, sau cập nhật config nhé, version vẫn 3.5.')).toBe(false);
    expect(canonicalGuidanceDetector('Với task này, sau chạy migration nhé, version vẫn 3.5.')).toBe(false);
    expect(canonicalGuidanceDetector('Với task này, sau deploy server nhé, version vẫn 3.5.')).toBe(false);
    expect(canonicalGuidanceDetector('Với task này, sau publish patch nhé, version vẫn 3.5.')).toBe(false);
    expect(canonicalGuidanceDetector('Với task này, sau phát hành patch nhé, version vẫn 3.5.')).toBe(false);
  });
});

// Reviewer P1 (round 15, rejected 125/3): the negation sanitizer ran to the next . , ; or
// newline, so "do not change config but after that publish 3.5" erased the AFFIRMATIVE
// clause after the contrast conjunction and the temporal execution check never saw it.
// The negation scope now ends at a contrast conjunction (but / nhưng / nhung / tuy nhien /
// however / although), so the later clause stays visible to the effective order checks.
// Negated and quoted controls keep their outcomes because their scope is unchanged.
const REVIEWER_CONTRAST_EXECUTION_R16 = [
  'For this task, do not change config but after that publish 3.5 now.',
  'For this task, do not change config but after that, release 3.5 now.',
  'Với task này, không sửa config nhưng sau đó thì phát hành 3.5 nhé.',
];

describe('reviewer P1 round 15: negation scope ends at a contrast conjunction', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_CONTRAST_EXECUTION_R16)('hook path keeps a fresh identity for contrast execution %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_CONTRAST_EXECUTION_R16)('CLI path keeps a fresh identity for contrast execution %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_CONTRAST_EXECUTION_R16)('canonical detector rejects contrast execution %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });
});

// Reviewer P1 (round 20, rejected 151/3): the round-19 exemption still accepted a bare "unchanged"
// as the predicate of a verb-plus-noun head ("release config unchanged to production now"), and
// it inspected only the clause head, so an affirmative coordinated execution tail ("... remains
// unchanged and release 3.5 now") bound. The exemption now requires a finite declarative
// preservation predicate (not a bare object complement), and the clause tail after a preservation
// clause is checked for an affirmative execution order.
const REVIEWER_DECLARATIVE_TAIL_R20 = [
  'For this task, keep version 3.5; release config unchanged to production now.',
  'For this task, keep version 3.5; release policy unchanged to production now.',
  'For this task, keep version 3.5; release policy remains unchanged and release 3.5 now.',
];

describe('reviewer P1 round 20: finite declarative predicate and affirmative clause tail', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_DECLARATIVE_TAIL_R20)('hook path keeps a fresh identity for execution tail %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_DECLARATIVE_TAIL_R20)('CLI path keeps a fresh identity for execution tail %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_DECLARATIVE_TAIL_R20)('canonical detector rejects execution tail %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });
});

// Reviewer P1 (round 21, rejected 155/3 of 158): the round-20 optional "release/phat hanh" subject
// prefix let "phat hanh config theo policy" exempt (theo is a modifier there, not a finite
// predicate), and an "and release notes stay unchanged" tail was treated as an order although it
// is a second declarative subject-predicate. Each coordinated clause is classified by its own
// grammatical role: a preservation clause is subject + FINITE predicate; an order clause is an
// order verb acting as the predicate.
const REVIEWER_CLAUSE_ROLE_R21 = [
  'Với task này, giữ version 3.5; phát hành config theo policy hiện tại ngay nhé.',
  'Với task này, giữ version 3.5; phát hành version theo policy hiện tại ngay nhé.',
];

describe('reviewer P1 round 21: clause-by-clause grammatical role of coordinated preservation', () => {
  const CANONICAL_HOOK_R21 = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK_R21 = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeR21 = (input) => spawnSync(CANONICAL_HOOK_R21, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliR21 = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK_R21, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_CLAUSE_ROLE_R21)('hook path keeps a fresh identity for order clause %s', (phrase) => {
    routeR21({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeR21({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_CLAUSE_ROLE_R21)('CLI path keeps a fresh identity for order clause %s', (phrase) => {
    expect(cliR21([CODING]).status).toBe(0);
    const first = shared();
    expect(cliR21([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_CLAUSE_ROLE_R21)('canonical detector rejects order clause %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });
});

// Reviewer P1 (round 19, rejected 148/3): the round-18 exemption accepted an OPTIONAL subject verb
// and an optional "please" before any predicate word, so "release unchanged artifacts to
// production now" and "please release config unchanged" were exempted as preservation. The
// exemption now requires a real declarative subject–predicate construction (a policy/version/
// config subject noun followed directly by a predicate), with no leading order verb, no
// "please", and no object or delivery tail.
const REVIEWER_DECLARATIVE_BIND_R19 = [
  'For this task, keep version 3.5; release unchanged artifacts to production now.',
  'For this task, keep version 3.5; please release config unchanged to production now.',
  'Với task này, giữ version 3.5; phát hành theo policy hiện tại ngay nhé.',
];

describe('reviewer P1 round 19: exemption requires a real declarative subject-predicate construction', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_DECLARATIVE_BIND_R19)('hook path keeps a fresh identity for delivery order %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_DECLARATIVE_BIND_R19)('CLI path keeps a fresh identity for delivery order %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_DECLARATIVE_BIND_R19)('canonical detector binds delivery order %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });
});

// Reviewer P1 (round 18, rejected 143/3): the round-17 clause-head LEADING check treated a
// declarative subject noun ("release policy remains unchanged", "phát hành vẫn theo policy")
// as an imperative, so a preservation note minted a fresh identity. An order verb heading a
// clause is an imperative only when it is not the subject of a declarative predicate; the
// actual release orders and their object tails are still bound.
const REVIEWER_DECLARATIVE_PRESERVE_R18 = [
  'For this task, keep version 3.5; release policy remains unchanged.',
  'For this task, keep version 3.5. Release policy remains unchanged.',
  'Với task này, giữ version 3.5; phát hành vẫn theo policy hiện tại.',
  'For this task, keep version 3.5; release policy remains unchanged and release notes stay unchanged.',
];

describe('reviewer P1 round 18: declarative subject noun is not an imperative clause head', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_DECLARATIVE_PRESERVE_R18)('hook path keeps obligation state for declarative preservation %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).toBe(first.taskInstanceId);
  });

  it.each(REVIEWER_DECLARATIVE_PRESERVE_R18)('CLI path keeps obligation state for declarative preservation %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).toBe(first.taskInstanceId);
  });

  it.each(REVIEWER_DECLARATIVE_PRESERVE_R18)('canonical detector binds declarative preservation %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(true);
  });
});

// Reviewer P1 (round 17, rejected 135/4): the residue LEADING check is anchored to the WHOLE
// residue, so an affirmative order that opens a clause after a boundary ("then release",
// "rồi phát hành", ": release", "but release") was never tested. Effective order detection now
// applies at each affirmative clause boundary, reusing the same recognized vocabulary.
const REVIEWER_CLAUSE_EXECUTION_R17 = [
  'For this task, do not change config then release 3.5 now.',
  'Với task này, không sửa config rồi phát hành 3.5 nhé.',
  'For this task, do not change config: release 3.5 now.',
  'For this task, do not change config but release 3.5 now.',
];

describe('reviewer P1 round 17: effective order check applies at affirmative clause boundaries', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_CLAUSE_EXECUTION_R17)('hook path keeps a fresh identity for clause execution %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_CLAUSE_EXECUTION_R17)('CLI path keeps a fresh identity for clause execution %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_CLAUSE_EXECUTION_R17)('canonical detector rejects clause execution %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });
});

// Reviewer P1 (round 16, rejected 128/4): a negation still erased an affirmative temporal
// execution after a sequence word (then / rồi / and after that / và sau), a colon, or an
// em dash. Negation scope now ends at those clause boundaries; a coordinated negated
// "or publish" stays inside the negation (control).
const REVIEWER_SEQUENCE_EXECUTION_R16 = [
  'For this task, do not change config and then after that publish 3.5 now.',
  'Với task này, không sửa config rồi sau đó thì phát hành 3.5 nhé.',
  'For this task, do not change config: after that release 3.5 now.',
  'For this task, do not change config — after that release 3.5 now.',
];

describe('reviewer P1 round 16: negation scope ends at sequence and clause boundaries', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_SEQUENCE_EXECUTION_R16)('hook path keeps a fresh identity for sequenced execution %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_SEQUENCE_EXECUTION_R16)('CLI path keeps a fresh identity for sequenced execution %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_SEQUENCE_EXECUTION_R16)('canonical detector rejects sequenced execution %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it('canonical detector keeps a coordinated negated "or publish" bound (control)', () => {
    expect(canonicalGuidanceDetector('For this task, do not change config or publish 3.5 now.')).toBe(true);
  });
});

// Reviewer P1 (round 14, CHANGES-REQUESTED 119/7): execution tails with punctuation between
// the linkage and the verb ("sau đó, phát hành", "after that: raise", "after that, release")
// stayed fail-open, and the pre-strip temporal rejection ran BEFORE quote/negation handling,
// so genuine policy ("keep version 3.5; do not change config after update", a quoted
// "after release 3.5") lost identity. Ordering is repaired: quotes and nonexecuting
// negations are neutralized FIRST, then the temporal execution check runs on the cleaned
// clause; linkage may cross separator punctuation (, : ;) but never a sentence boundary.
const REVIEWER_TEMPORAL_EXECUTION_R15 = [
  'For this task, after that, release 3.5 now.',
  'Với task này, sau đó, phát hành 3.5 nhé.',
  'For this task, after that: raise version to 3.5.',
];
const REVIEWER_TEMPORAL_GENUINE_R15 = [
  'For this task, do not publish after release 3.5; preserve the current scope.',
  'For this task, keep version 3.5; do not change config after update.',
  'For this task, the phrase "after release 3.5" is quoted context only; keep the current version policy.',
  'Với task này, giữ version 3.5; không chạy migration sau cập nhật config.',
];

describe('reviewer P1 round 14: quote/negation first; temporal execution linkage crosses separators only', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_TEMPORAL_EXECUTION_R15)('hook path keeps a fresh identity for execution tail %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_TEMPORAL_EXECUTION_R15)('CLI path keeps a fresh identity for execution tail %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_TEMPORAL_EXECUTION_R15)('canonical detector rejects execution tail %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });

  it.each(REVIEWER_TEMPORAL_GENUINE_R15)('hook path binds genuine temporal policy and keeps state for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).toBe(first.taskInstanceId);
  });

  it.each(REVIEWER_TEMPORAL_GENUINE_R15)('CLI path binds genuine temporal policy and keeps state for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).toBe(first.taskInstanceId);
  });

  it.each(REVIEWER_TEMPORAL_GENUINE_R15)('canonical detector binds genuine temporal policy %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(true);
  });
});

// Reviewer P1 (round 13 follow-up, CHANGES-REQUESTED 111/6): a temporal reference followed
// by an EXECUTION tail — "sau phát hành 3.5", "sau đó thì phát hành 3.5", "after release
// 3.5", "after that raise version to 3.5" — bound on all surfaces because the reference
// (and its tail) was removed before the order predicates ran. LEADING verbs are anchored
// to the residue start by design, so after a temporal marker they were never seen. The
// fix rejects an effective temporal tail BEFORE reference removal, using the three existing
// complete order predicates after optional đó/that and thì/then linkage. "sau audit" stays
// a read-only reference (LOOKUP is not an execution tail) and the genuine controls hold.
const REVIEWER_TEMPORAL_EXECUTION_R14 = [
  'Với task này, sau phát hành 3.5 nhé.',
  'Với task này, sau đó thì phát hành 3.5 nhé.',
  'For this task, after release 3.5, preserve the API.',
  'For this task, after that release 3.5 now.',
  'For this task, after that raise version to 3.5.',
  'Với task này, sau đó nâng version lên 3.5 nhé.',
];

describe('reviewer P1 round 13 follow-up: effective temporal execution tail is rejected before reference removal', () => {
  const CANONICAL_HOOK = path.resolve('.claude/hooks/skill-router.sh');
  const CANONICAL_ROUTE_TASK = path.resolve('.claude/ukit/index/route-task.mjs');
  const routeCanon = (input) => spawnSync(CANONICAL_HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
  const cliCanon = (args) => spawnSync(process.execPath, [CANONICAL_ROUTE_TASK, ...args, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });

  it.each(REVIEWER_TEMPORAL_EXECUTION_R14)('hook path keeps a fresh identity and new prompt for %s', (phrase) => {
    routeCanon({ session_id: 'S1', prompt: CODING });
    const first = shared();
    routeCanon({ session_id: 'S1', prompt: phrase });
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_TEMPORAL_EXECUTION_R14)('CLI path keeps a fresh identity and new prompt for %s', (phrase) => {
    expect(cliCanon([CODING]).status).toBe(0);
    const first = shared();
    expect(cliCanon([phrase]).status).toBe(0);
    expect(shared().taskInstanceId, phrase).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, phrase).toBe(phrase);
  });

  it.each(REVIEWER_TEMPORAL_EXECUTION_R14)('canonical detector rejects %s', (phrase) => {
    expect(canonicalGuidanceDetector(phrase)).toBe(false);
  });
});

// P0 routing/recap drift (Deploy-the-Signed-Artifact class): a guidance-shaped note whose
// linkage phrase is RE-ANCHORED to a named scope ("keep this work on the X") defines X as
// the note's own topic. When X shares no content word with the open task's explicit prompt,
// the note introduces DIFFERENT work (receipt/backlog reading) and must NOT bind to the
// in-flight task — binding carried the foreign contract onto the new turn (a receipt-reading
// turn inherited release-publication deploy evidence). Same-topic re-anchors keep binding;
// the stateless detector is unchanged (wording shape); task identity is decided with context.
const DEPLOY_TASK = 'Deploy the signed artifact to production and publish the package';
const FOREIGN_SCOPE_NOTE = 'Reading receipts stay the focus; keep this work on the BAGuide backlog.';
const SAME_TOPIC_NOTE = 'Reading receipts stay the focus; keep this work on the artifact.';

describe('re-anchored linkage to a foreign scope mints fresh instead of binding (receipt/backlog drift)', () => {
  const openDeployState = () => ({
    taskInstanceId: 'task-prev',
    source: 'skill-router',
    routingContext: { lastExplicitUserPromptText: DEPLOY_TASK },
    routeSummary: {
      executionContract: { taskKind: 'MIXED', completionEvidence: ['release-publication'] },
      continuationState: { required: true },
    },
  });

  it('hook path mints fresh, keeps the new prompt and drops the deploy contract for the foreign-scope note', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    expect(first.routeSummary.executionContract.completionEvidence).toContain('release-publication');
    route({ session_id: 'S1', prompt: FOREIGN_SCOPE_NOTE });
    const after = shared();
    expect(after.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(after.routingContext.lastExplicitUserPromptText).toBe(FOREIGN_SCOPE_NOTE);
    expect(after.routeSummary.executionContract?.completionEvidence ?? []).not.toContain('release-publication');
  });

  it('hook path keeps binding when the re-anchored scope names the open work itself', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    route({ session_id: 'S1', prompt: SAME_TOPIC_NOTE });
    const after = shared();
    expect(after.taskInstanceId, SAME_TOPIC_NOTE).toBe(first.taskInstanceId);
    expect(after.routeSummary.executionContract.taskKind, SAME_TOPIC_NOTE).toBe(first.routeSummary.executionContract.taskKind);
  });

  it('canonical hook copy stays in parity: the foreign-scope note never binds', () => {
    const routeCanon = (input) => spawnSync(path.resolve('.claude/hooks/skill-router.sh'), [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
    routeCanon({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    expect(first.routeSummary.executionContract.completionEvidence).toContain('release-publication');
    routeCanon({ session_id: 'S1', prompt: FOREIGN_SCOPE_NOTE });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText).toBe(FOREIGN_SCOPE_NOTE);
  });

  it('CLI mirror mints fresh for the foreign-scope note and keeps the task for the same-topic note', () => {
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: FOREIGN_SCOPE_NOTE }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: SAME_TOPIC_NOTE }).id).toBe('task-prev');
  });

  it('hook path mints fresh when only a generic word is shared (production backlog is not deploying to production)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    const note = 'Reading receipts stay the focus; keep this work on the production backlog.';
    route({ session_id: 'S1', prompt: note });
    expect(shared().taskInstanceId, note).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, note).toBe(note);
  });

  it('hook path mints fresh when the named scope ends at a newline (terminator, not string end)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    const note = 'Reading receipts stay the focus; keep this work on the BAGuide backlog\nTriage it next.';
    route({ session_id: 'S1', prompt: note });
    expect(shared().taskInstanceId, note).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, note).toBe(note);
  });

  it('hook path keeps binding for a morphological same-topic scope (deployment vs deploy)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Reading receipts stay the focus; keep this work on the deployment.' });
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
  });

  it('CLI mirror: generic-word-only scope mints fresh, stem-matched scope keeps the task', () => {
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the production backlog.' }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the deployment.' }).id).toBe('task-prev');
  });

  it('hook path mints fresh when the scope contains slashes or parentheticals (BAGuide/backlog, BAGuide (receipts) backlog)', () => {
    for (const note of [
      'Reading receipts stay the focus; keep this work on the BAGuide/backlog scope.',
      'Reading receipts stay the focus; keep this work on the BAGuide (receipts) backlog.',
    ]) {
      route({ session_id: 'S1', prompt: DEPLOY_TASK });
      const first = shared();
      route({ session_id: 'S1', prompt: note });
      expect(shared().taskInstanceId, note).not.toBe(first.taskInstanceId);
      expect(shared().routingContext.lastExplicitUserPromptText, note).toBe(note);
    }
  });

  it('hook path binds a short meaningful scope only when the task itself names it (API)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Reading receipts stay the focus; keep this work on the MCP API.' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
    route({ session_id: 'S1', prompt: 'Extend the public API for uploads and add tests' });
    const api = shared();
    route({ session_id: 'S1', prompt: 'Reading receipts stay the focus; keep this work on the API.' });
    expect(shared().taskInstanceId).toBe(api.taskInstanceId);
  });

  it('hook path mints fresh when the scope only prefix-shares a different word (contractor vs contract)', () => {
    route({ session_id: 'S1', prompt: 'Update the handoff contract in docs/AI_HANDOFF/RUN.md then verify' });
    const first = shared();
    const note = 'Reading receipts stay the focus; keep this work on the contractor.';
    route({ session_id: 'S1', prompt: note });
    expect(shared().taskInstanceId, note).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, note).toBe(note);
  });

  it('hook path keeps binding when the scope ends in a quantifier fragment (signed artifact only)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Reading receipts stay the focus; keep this work on the signed artifact only.' });
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
  });

  it('CLI mirror: slash/paren/short-scope and contractor mint fresh; signed-artifact-only binds', () => {
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the BAGuide/backlog scope.' }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the BAGuide (receipts) backlog.' }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the MCP API.' }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({
      previousState: {
        taskInstanceId: 'task-prev',
        source: 'skill-router',
        routingContext: { lastExplicitUserPromptText: 'Update the handoff contract in docs/AI_HANDOFF/RUN.md then verify' },
        routeSummary: {
          executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence'] },
          continuationState: { required: true },
        },
      },
      promptText: 'Reading receipts stay the focus; keep this work on the contractor.',
    }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the signed artifact only.' }).id).toBe('task-prev');
  });

  it('hook path mints fresh when the scope is a dotted filename absent from the task (package.json vs publish-the-package)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    const note = 'Reading receipts stay the focus; keep this work on the package.json.';
    route({ session_id: 'S1', prompt: note });
    expect(shared().taskInstanceId, note).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, note).toBe(note);
  });

  it('hook path keeps binding when the task itself is the dotted file (package.json named by the task)', () => {
    route({ session_id: 'S1', prompt: 'Update the version in package.json and publish the release notes' });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Reading receipts stay the focus; keep this work on the package.json.' });
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
  });

  it('hook path keeps binding when the scope ends in a temporal fragment (signed artifact for now)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Reading receipts stay the focus; keep this work on the signed artifact for now.' });
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
  });

  it('CLI mirror: dotted filename foreign mints and named-file binds; temporal fragment binds', () => {
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the package.json.' }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({
      previousState: {
        taskInstanceId: 'task-prev',
        source: 'skill-router',
        routingContext: { lastExplicitUserPromptText: 'Update the version in package.json and publish the release notes' },
        routeSummary: {
          executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence'] },
          continuationState: { required: true },
        },
      },
      promptText: 'Reading receipts stay the focus; keep this work on the package.json.',
    }).id).toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the signed artifact for now.' }).id).toBe('task-prev');
  });

  it('hook path mints fresh when ! ? : ; delimit the scope even before a word (BAGuide backlog!Thanks.)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    const note = 'Reading receipts stay the focus; keep this work on the BAGuide backlog!Thanks.';
    route({ session_id: 'S1', prompt: note });
    expect(shared().taskInstanceId, note).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, note).toBe(note);
  });

  it('CLI mirror: !-delimited foreign scope mints fresh', () => {
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the BAGuide backlog!Thanks.' }).id).not.toBe('task-prev');
  });

  it('hook path mints fresh when a comma delimits a foreign scope (BAGuide backlog, thanks.)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    const note = 'Reading receipts stay the focus; keep this work on the BAGuide backlog, thanks.';
    route({ session_id: 'S1', prompt: note });
    expect(shared().taskInstanceId, note).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, note).toBe(note);
  });

  it('hook path keeps binding when a comma delimits a same-topic scope (artifact, thanks.)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Reading receipts stay the focus; keep this work on the artifact, thanks.' });
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
  });

  it('CLI mirror: comma-delimited foreign scope mints fresh and same-topic scope binds', () => {
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the BAGuide backlog, thanks.' }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openDeployState(), promptText: 'Reading receipts stay the focus; keep this work on the artifact, thanks.' }).id).toBe('task-prev');
  });

  it('hook path mints fresh when a parenthetical holds the foreign scope (production (backlog) only is not the deploy scope)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    expect(first.routeSummary.executionContract.completionEvidence).toContain('release-publication');
    const note = 'Note: keep this work on the production (backlog) only.';
    route({ session_id: 'S1', prompt: note });
    expect(shared().taskInstanceId, note).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText, note).toBe(note);
  });

  it('hook path keeps binding when a modifier qualifies the same-topic scope (deployment focused)', () => {
    route({ session_id: 'S1', prompt: DEPLOY_TASK });
    const first = shared();
    expect(first.routeSummary.executionContract.completionEvidence).toContain('release-publication');
    const note = 'Note: keep this work on the deployment focused.';
    route({ session_id: 'S1', prompt: note });
    expect(shared().taskInstanceId, note).toBe(first.taskInstanceId);
  });

  it('CLI mirror: parenthetical foreign scope mints fresh and modifier-qualified same-topic scope binds', () => {
    const openFor = (prior) => ({ ...openDeployState(), routingContext: { lastExplicitUserPromptText: prior } });
    expect(reuseOrMintTaskInstanceId({ previousState: openFor(DEPLOY_TASK), promptText: 'Note: keep this work on the production (backlog) only.' }).id).not.toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: openFor(DEPLOY_TASK), promptText: 'Note: keep this work on the deployment focused.' }).id).toBe('task-prev');
  });

  it('the stateless detector still classifies the note as guidance-shaped (context decides binding)', () => {
    expect(isGuidanceOnlySupplementText(FOREIGN_SCOPE_NOTE)).toBe(true);
    expect(canonicalGuidanceDetector(FOREIGN_SCOPE_NOTE)).toBe(true);
  });
});
