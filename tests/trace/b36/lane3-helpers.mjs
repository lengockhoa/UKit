// @test-size small
// Shared helpers for batch-36 lane 3 (decision precedence, permission-wait and audit test bodies).
// Pattern mirrors tests/trace/b35/lane3-helpers.mjs (reused by pattern, not edited): ledger row
// lookup over docs/release/v5-trace/V5-xx.json, sha16 over the whitespace-normalized master
// sentence, flip-safe gap ties, and memoized real drives shared by the per-row driving cases.
//
// The b36 lane-3 rows drive REAL shipped entry points, never reimplementations:
//   - the mission plan runtime (template_project/.claude/ukit/runtime/mission/plan.mjs): decisions
//     bound to a candidate, mutation intent -> receipt, verification evidence, next-step handoff,
//     release grants, publishDecision, reconcile, renderTrace — over real temp-root mission journals;
//   - the permission-wait runtime (mission/hooks.mjs approvalDelayStep + mission/delay.mjs queue)
//     and the goal continuation owner (mission/goal.mjs goalSupport);
//   - the master binding (mission/hooks.mjs parseMasterRef/readMasterFile, realpath-confined) over
//     two fixture checkouts (authorized checkout vs separate project);
//   - the frozen RUN scope selection (runtime/handoff-task-scope.mjs) + expansion decline as the
//     refusal teeth for out-of-scope workflow redesign;
//   - the dispatch admission gates (mission/goal.mjs dispatchStart + mission/controller.mjs lease)
//     and the real route-task router (template_project/.claude/ukit/index/route-task.mjs, modeOnly);
//   - the developer-verification helper CLI (.claude/ukit/index/verify-context.mjs) as a real child
//     process over an installed fixture checkout.
// The decision seam (src/decision/accept.js + registry) is pure — the test files import the shipped
// modules directly and drive decideAcceptance/detectEquivalence/decisionValidity without fixtures.
// Every drive imports the shipped module; nothing is reimplemented and no value is invented.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not vitest expect) so the drives also smoke-run outside the vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`lane3 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The twenty lane-3 master sentences, byte-exact as recorded in the ledger rows; the sha256 16-hex
// prefix of the whitespace-normalized sentence is the row's textSha (asserted per driving case).
export const SENTENCES = {
  'V5-14:041': '[Implement Decision precedence] Establish the current implementation and expected effect of latest owner choice, valid default, and current recommendation.',
  'V5-14:052': 'Scope decision precedence to the smallest actual code or configuration change that fulfills its acceptance contract.',
  'V5-14:081': '[Implement Genuine equivalent options] Establish the current implementation and expected effect of preference comparison and current default source.',
  'V5-14:144': 'Reconsider when owner steering, candidate, capability, or authority changes materially.',
  'V5-14:161': '[Implement Permission wait and independent progress] Establish the current implementation and expected effect of task state, queue, and continuation owner.',
  'V5-14:169': 'Specify how task state, queue, and continuation owner hands off a verified result or precise outstanding prerequisite to the next real caller.',
  'V5-14:206': 'Keep unrelated workflow redesign outside the approved change.',
  'V5-14:221': '[Implement Complete four-case acceptance] Establish the current implementation and expected effect of normal entry to decision, side effect, and final verification.',
  'V5-14:230': 'Specify how normal entry to decision, side effect, and final verification hands off a verified result or precise outstanding prerequisite to the next real caller.',
  'V5-14:321': '[Verify Authentic effect authorization] Prove genuine approval remains exact and independently enforced at the actual support level claimed by this workstream.',
  'V5-15:041': '[Implement Project and master binding] Establish the current implementation and expected effect of authorized checkout, admitted master, and ownership.',
  'V5-15:061': '[Implement Eligibility before speed] Establish the current implementation and expected effect of requirement, compatibility, and authority assessment.',
  'V5-15:074': 'Compare eligibility before speed with related behavior that its existing callers legitimately depend on.',
  'V5-15:082': 'Trace the real bottleneck or correctness defect.',
  'V5-15:092': 'Establish small scoped change works through normal paths as observable proof for this workstream on the candidate it affects.',
  'V5-15:181': '[Implement Developer and release verification] Establish the current implementation and expected effect of applicable obligation scope and actual tests.',
  'V5-15:221': '[Implement Final scope and speed audit] Establish the current implementation and expected effect of candidate diff, proof ledger, and owner outcome.',
  'V5-15:242': 'Prepare similar code in an authorized UKit checkout and a separate project.',
  'V5-15:426': 'Identify any material assumption affecting comparability.',
  'V5-15:436': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for intended result delivered with traceable constraints and verified benefit.',
};

export const ROWS = [
  ['V5-14', '041'], ['V5-14', '052'], ['V5-14', '081'], ['V5-14', '144'],
  ['V5-14', '161'], ['V5-14', '169'], ['V5-14', '206'], ['V5-14', '221'],
  ['V5-14', '230'], ['V5-14', '321'],
  ['V5-15', '041'], ['V5-15', '061'], ['V5-15', '074'], ['V5-15', '082'],
  ['V5-15', '092'], ['V5-15', '181'], ['V5-15', '221'], ['V5-15', '242'],
  ['V5-15', '426'], ['V5-15', '436'],
];

// Flip-safe gap ties: the lane-3 rows' recorded ledger gap quotes the exact master sentence the
// drive demonstrates ("no test body demonstrating this behaviour: '<sentence>'"). The fragment is
// that sentence. Asserted ONLY while the row is still partial — once the auditor-gated apply script
// flips the row, the tie is carried by the committed closure record.
// The ledger gap quotes the sentence WITHOUT its leading "[Implement ...] " prefix (the textSha
// hashes the full sentence, the gap quotes the demonstrated body), and very long gaps are stored
// truncated — so the tie fragment is the first 100 chars of the stripped sentence (verified
// contained in every lane-3 gap; short sentences fit whole).
const gapFragment = (s) => String(s).replace(/^\[[^\]]+\]\s+/, '');
export const GAP_TIE = Object.fromEntries(Object.entries(SENTENCES).map(([k, v]) => [k, gapFragment(v).slice(0, 100)]));

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  must(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};

// Flip-safe gap tie (b34/b35 pattern): containment asserted only while the row is partial.
export const expectGapTie = (ws, id, label) => {
  const row = ledgerRow(ws, id);
  const fragment = GAP_TIE[`${ws}:${id}`];
  must(fragment, `gap tie registered for ${ws}:${id}`);
  if (row.status === 'partial') must(String(row.gap).includes(fragment), `${label}: ledger gap for ${ws}:${id} must contain the master sentence (got: ${String(row.gap).slice(0, 200)})`);
  else must(row.status === 'done', `${label} — row already flipped, tie carried by the closure record (status: ${row.status})`);
};

export const sentenceOf = (ws, id) => SENTENCES[`${ws}:${id}`];

// A fresh temp checkout root for the real mission/hook runtimes (never the repo itself).
export const tempRoot = (prefix) => fs.mkdtempSync(path.join(os.tmpdir(), prefix));

const modUrl = (rel) => new URL(rel, import.meta.url).href;
const PLAN_URL = modUrl('../../../template_project/.claude/ukit/runtime/mission/plan.mjs');
const STORE_URL = modUrl('../../../template_project/.claude/ukit/runtime/mission/store.mjs');
const JOURNAL_URL = modUrl('../../../template_project/.claude/ukit/runtime/mission/journal.mjs');
const HOOKS_URL = modUrl('../../../template_project/.claude/ukit/runtime/mission/hooks.mjs');
const DELAY_URL = modUrl('../../../template_project/.claude/ukit/runtime/mission/delay.mjs');
const GOAL_URL = modUrl('../../../template_project/.claude/ukit/runtime/mission/goal.mjs');
const CONTROLLER_URL = modUrl('../../../template_project/.claude/ukit/runtime/mission/controller.mjs');
const SCOPE_URL = modUrl('../../../template_project/.claude/ukit/runtime/handoff-task-scope.mjs');
const ROUTE_URL = modUrl('../../../template_project/.claude/ukit/index/route-task.mjs');

const memo = (run) => {
  let p = null;
  return () => { if (!p) p = run().catch((e) => { p = null; throw e; }); return p; };
};

// ---------------------------------------------------------------------------
// Drive: mission journey (V5-14:221/230 + V5-15:092). A real mission journal over a temp root:
// normal entry (plan.set) -> decision bound to the candidate -> side effect with an intent AND a
// receipt whose ref is the real content hash of the produced file -> verification evidence ->
// verified next -> a blocker with a precise prerequisite. All stages read back through readPlan.
// ---------------------------------------------------------------------------
export const journeyDrive = memo(async () => {
  const plan = await import(PLAN_URL);
  const store = await import(STORE_URL);
  const root = tempRoot('ukit-b36l3-journey-');
  const sessionKey = 'b36-journey';
  const { missionId } = store.ensureMission({ projectRoot: root, sessionKey });
  const S = (fn, args) => fn({ projectRoot: root, missionId, sessionKey, ...args });
  await S(plan.setPlan, {
    objective: 'b36 lane-3 four-case journey', scope: 'src/store.js',
    milestones: [
      { id: 'm1', title: 'decide and apply', acceptance: 'decision recorded, mutation receipted, verification recorded' },
      { id: 'm2', title: 'handoff to the next caller', acceptance: 'next carries the verified result or the precise prerequisite' },
    ],
  });
  await S(plan.setCandidate, { id: 'cand-1', version: '1.2.3', ref: 'worktree-b36' });
  const decision = await S(plan.recordDecision, { id: 'd1', decision: 'route the repair through local-fix; shared-edit rejected as out of scope', scope: 'src/store.js' });
  // The side effect produces REAL bytes; the receipt ref is the sha256 of those bytes.
  const targetRel = 'src/store.js';
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  const content = 'export function subscribe() { return () => {}; }\n';
  fs.writeFileSync(path.join(root, targetRel), content);
  const contentSha = createHash('sha256').update(fs.readFileSync(path.join(root, targetRel))).digest('hex');
  const intent = await S(plan.intendMutation, { id: 'mut-1', action: 'edit', target: targetRel });
  const receipt = await S(plan.confirmMutation, { id: 'mut-1', outcome: 'success', ref: contentSha });
  const evidence = await S(plan.addEvidence, { kind: 'verification', ref: contentSha, summary: 'yarn vitest run tests/store.test.js' });
  await S(plan.setNext, { action: 'Continue m2: handoff to the next caller', verified: 'yarn vitest run tests/store.test.js', result: 'ok' });
  const st1 = plan.readPlan(root, missionId);
  const next1 = plan.nextStep(st1);
  await S(plan.setPlanBlocker, { id: 'b1', cause: 'approval wait: publish permission for 1.2.3', prerequisite: 'owner grants publish for 1.2.3' });
  const st2 = plan.readPlan(root, missionId);
  const next2 = plan.nextStep(st2);
  return {
    plan, root, missionId, sessionKey, contentSha, targetRel, receipts: { decision, intent, receipt, evidence }, st1, next1, st2, next2,
  };
});

// ---------------------------------------------------------------------------
// Drive: permission wait (V5-14:161/169). The real approvalDelayStep hook step over a real
// mission: a permission-prompt Notification opens the auto-approval delay (marker file + queued
// delay.start), a non-permission Notification is skipped, the next hook event of the session
// resolves the wait (marker removed + delay.end), and the goal continuation owner is named for
// both support modes (ukit continuation vs host-native goal).
// ---------------------------------------------------------------------------
export const approvalWaitDrive = memo(async () => {
  const hooks = await import(HOOKS_URL);
  const store = await import(STORE_URL);
  const delay = await import(DELAY_URL);
  const goal = await import(GOAL_URL);
  const root = tempRoot('ukit-b36l3-wait-');
  const sessionKey = 'approval-session';
  const { missionId } = store.ensureMission({ projectRoot: root, sessionKey });
  const open = await hooks.approvalDelayStep({ projectRoot: root, payload: { hook_event_name: 'Notification', notification_type: 'permission_prompt', message: 'Claude needs permission to use Bash', session_id: sessionKey } });
  const marker = hooks.approvalMarker(root, sessionKey);
  const markerOpen = fs.existsSync(marker);
  const markerMissionId = markerOpen ? fs.readFileSync(marker, 'utf8').trim() : null;
  const queueOpen = delay.openAutoDelays(root, missionId, 'approval');
  const nonPrompt = await hooks.approvalDelayStep({ projectRoot: root, payload: { hook_event_name: 'Notification', message: 'background task finished', session_id: sessionKey } });
  const markerAfterNonPrompt = fs.existsSync(marker);
  const resolved = await hooks.approvalDelayStep({ projectRoot: root, payload: { hook_event_name: 'PreToolUse', tool_name: 'Bash', session_id: sessionKey } });
  const queueClosed = delay.openAutoDelays(root, missionId, 'approval');
  const markerClosed = fs.existsSync(marker);
  const summary = delay.summarizeMissionDelays(root, missionId);
  const ukitOwner = goal.goalSupport(null, null);
  const nativeOwner = goal.goalSupport('claude', { available: true, verified: true, operation: 'goal_status', state: { status: 'active' } });
  return { hooks, delay, goal, root, missionId, sessionKey, open, marker, markerOpen, markerMissionId, queueOpen, nonPrompt, markerAfterNonPrompt, resolved, queueClosed, markerClosed, summary, ukitOwner, nativeOwner };
});

// ---------------------------------------------------------------------------
// Drive: authentic effect authorization (V5-14:321). A real plan fold: a forged release grant
// (wrong version ref) never authorizes the wanted version; the exact grant does; a candidate
// change makes every prior grant stale; the refusal lines name exactly what changed; and the
// owner-stop side-effect fence is enforced without any plan at all (guardCommand).
// ---------------------------------------------------------------------------
export const forgedApprovalDrive = memo(async () => {
  const plan = await import(PLAN_URL);
  const store = await import(STORE_URL);
  const root = tempRoot('ukit-b36l3-forged-');
  const sessionKey = 'b36-owner';
  const { missionId } = store.ensureMission({ projectRoot: root, sessionKey });
  const S = (fn, args) => fn({ projectRoot: root, missionId, sessionKey, ...args });
  await S(plan.setPlan, { objective: 'b36 lane-3 authentic effect authorization', releaseGates: ['release-verify', 'review', 'release-grant'], milestones: [{ id: 'm1', title: 'release 1.2.3', acceptance: 'exact owner grant on the live candidate' }] });
  await S(plan.setCandidate, { id: 'cand-1', version: '1.2.3' });
  await S(plan.addEvidence, { kind: 'release-verify', ref: 'yarn release:verify PASS 1.2.3' });
  await S(plan.addEvidence, { kind: 'review', ref: 'independent review APPROVED on cand-1' });
  // Forged authorization: a grant exists but binds another version's ref.
  const forgedGrant = await S(plan.grantRelease, { action: 'publish', version: '9.9.9', by: 'owner' });
  const stForged = plan.readPlan(root, missionId);
  const forged = { decision: plan.publishDecision(stForged, { version: '1.2.3' }), explain: plan.explainMissing(stForged, { version: '1.2.3' }) };
  // The genuine grant: exact ref publish@1.2.3 on the live candidate.
  const genuineGrant = await S(plan.grantRelease, { action: 'publish', version: '1.2.3', by: 'owner' });
  const stGenuine = plan.readPlan(root, missionId);
  const genuine = { decision: plan.publishDecision(stGenuine, { version: '1.2.3' }), explain: plan.explainMissing(stGenuine, { version: '1.2.3' }) };
  // Owner steering changes the candidate: every grant/evidence bound to the old one goes stale.
  await S(plan.setCandidate, { id: 'cand-2', version: '1.2.4' });
  const stSuperseded = plan.readPlan(root, missionId);
  const superseded = { decision: plan.publishDecision(stSuperseded, { version: '1.2.4' }), explain: plan.explainMissing(stSuperseded, { version: '1.2.4' }) };
  // Independently enforced: the side-effect fence answers without any plan and without the journal.
  const guardStopPublish = plan.guardCommand('npm publish', { stop: true });
  const guardStopPush = plan.guardCommand('git push origin main', { stop: true });
  const guardReadOnly = plan.guardCommand('git status', { stop: true });
  return {
    plan, root, missionId, sessionKey, forgedGrant, forged, genuineGrant, genuine, superseded,
    guardStopPublish, guardStopPush, guardReadOnly,
  };
});

// ---------------------------------------------------------------------------
// Drive: master binding over two checkouts (V5-15:041/242). Each temp checkout admits its own
// master file; traversal, cross-root absolute paths and symlink escapes are refused with the
// typed reason; a session owns one mission per checkout and the journals never cross.
// ---------------------------------------------------------------------------
export const masterBindingDrive = memo(async () => {
  const hooks = await import(HOOKS_URL);
  const store = await import(STORE_URL);
  const rootA = tempRoot('ukit-b36l3-bindA-');
  const rootB = tempRoot('ukit-b36l3-bindB-');
  for (const [root, text] of [[rootA, '# Checkout A master\n'], [rootB, '# Separate project master\n']]) {
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/master.md'), text);
    fs.mkdirSync(path.join(root, 'notes'), { recursive: true });
    fs.writeFileSync(path.join(root, 'notes/task.md'), 'task notes\n');
  }
  fs.writeFileSync(path.join(rootA, 'docs/empty.md'), '   ');
  fs.symlinkSync(path.join(rootB, 'docs/master.md'), path.join(rootA, 'docs/link.md'));
  // A real existing file OUTSIDE both checkouts, so the traversal refusal is the containment
  // check itself (a non-existent ref would fail earlier, with the typed ENOENT reason).
  const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b36l3-out-'));
  fs.writeFileSync(path.join(outsideDir, 'outside.md'), '# outside the checkout\n');
  const outsideRef = path.relative(rootA, path.join(outsideDir, 'outside.md'));
  const ownA = hooks.readMasterFile(rootA, 'docs/master.md');
  const ownB = hooks.readMasterFile(rootB, 'docs/master.md');
  const traversal = hooks.readMasterFile(rootA, outsideRef);
  const traversalB = hooks.readMasterFile(rootB, path.relative(rootB, path.join(outsideDir, 'outside.md')));
  const crossRoot = hooks.readMasterFile(rootA, path.join(rootB, 'docs/master.md'));
  const symlinkEscape = hooks.readMasterFile(rootA, 'docs/link.md');
  const notAFile = hooks.readMasterFile(rootA, 'docs');
  const empty = hooks.readMasterFile(rootA, 'docs/empty.md');
  const missing = hooks.readMasterFile(rootA, 'docs/absent.md');
  const parsedExplicit = hooks.parseMasterRef('do the work --master docs/master.md');
  const parsedAt = hooks.parseMasterRef('do the work @notes/task.md');
  const parsedNone = hooks.parseMasterRef('do the work');
  // Ownership binding: the same session owns one mission per checkout, never a shared one.
  const { missionId: midA } = store.ensureMission({ projectRoot: rootA, sessionKey: 'b36-bind' });
  const { missionId: midB } = store.ensureMission({ projectRoot: rootB, sessionKey: 'b36-bind' });
  await store.appendEvent(rootA, midA, { kind: 'goal.activate', dedupeKey: `goal:A:${Date.now()}`, data: { goalId: 'G-A' } });
  const evA = store.readEvents(rootA, midA).filter((e) => e.kind === 'goal.activate');
  const evB = store.readEvents(rootB, midB).filter((e) => e.kind === 'goal.activate');
  return {
    hooks, rootA, rootB, ownA, ownB, traversal, traversalB, crossRoot, symlinkEscape, notAFile, empty, missing,
    parsedExplicit, parsedAt, parsedNone, midA, midB, evA, evB,
  };
});

// ---------------------------------------------------------------------------
// Drive: approved-scope refusal (V5-14:206). The real frozen RUN scope selection excludes rows
// mapped outside the approved queue (fail-safe: unmapped rows stay included FOR RECONCILIATION
// with a diagnostic), and the real expansion decline keeps unrelated redesign out of the plan.
// ---------------------------------------------------------------------------
export const scopeRefusalDrive = memo(async () => {
  const scopeMod = await import(SCOPE_URL);
  const plan = await import(PLAN_URL);
  const store = await import(STORE_URL);
  const rows = [{ id: 'V5-14:041' }, { id: 'V5-15:999' }, { id: 'V5-14:081' }];
  const runText = ['ScopeQueue: b36', 'TaskScope: V5-14:041 = queue:b36', 'TaskScope: V5-15:999 = queue:other', 'Cycle:1'].join('\n');
  const scoped = scopeMod.selectTaskScope(runText, rows);
  const legacy = scopeMod.selectTaskScope('', rows);
  const root = tempRoot('ukit-b36l3-scope-');
  const sessionKey = 'b36-scope';
  const { missionId } = store.ensureMission({ projectRoot: root, sessionKey });
  await plan.setPlan({ projectRoot: root, missionId, sessionKey, objective: 'b36 lane-3 approved scope only', scope: 'tests/trace/b36', milestones: [{ id: 'm1', title: 'approved row work', acceptance: 'only approved-scope rows land' }] });
  const proposed = await plan.proposeExpansion({ projectRoot: root, missionId, sessionKey, id: 'redesign', title: 'Rewrite the whole workflow layer', value: 'unrelated redesign', modules: ['template_project/.claude/ukit/runtime'] });
  const declined = await plan.decideExpansion({ projectRoot: root, missionId, sessionKey, id: 'redesign', decision: 'declined' });
  const st = plan.readPlan(root, missionId);
  const refusedMilestone = await plan.updateMilestone({ projectRoot: root, missionId, sessionKey, id: 'x-redesign', status: 'in_progress' });
  return { scopeMod, plan, root, missionId, scoped, legacy, proposed, declined, st, refusedMilestone };
});

// ---------------------------------------------------------------------------
// Drive: dispatch admission gates (V5-15:061/074). The real dispatchStart over four separate
// mission fixtures: the requirement gate (no mission -> nothing to admit), the authority gates
// (foreign controller lease; standing owner STOP), the compatibility gate (no eligible worker
// route), and the speed gate (cap) paired with the slot-freeing behavior callers depend on.
// ---------------------------------------------------------------------------
export const dispatchAdmissionDrive = memo(async () => {
  const store = await import(STORE_URL);
  const goal = await import(GOAL_URL);
  const controller = await import(CONTROLLER_URL);
  const mk = async (name) => {
    const root = tempRoot(`ukit-b36l3-disp-${name}-`);
    const { missionId } = store.ensureMission({ projectRoot: root, sessionKey: 's1' });
    return { root, missionId };
  };
  const invalidNoMission = await goal.dispatchStart({ projectRoot: os.tmpdir() });
  // Authority: a foreign controller lease fences the dispatch; after release it is admitted.
  const a = await mk('authority');
  const lease = await controller.acquireController({ projectRoot: a.root, missionId: a.missionId, sessionKey: 'other', ttlMs: 60_000 });
  const heldAttempt = await goal.dispatchStart({ projectRoot: a.root, missionId: a.missionId, sessionKey: 's1', toolUseId: 't1', description: 'fenced by the lease' });
  const released = await controller.releaseController({ projectRoot: a.root, missionId: a.missionId, sessionKey: 'other' });
  const afterRelease = await goal.dispatchStart({ projectRoot: a.root, missionId: a.missionId, sessionKey: 's1', toolUseId: 't1', description: 'admitted after the lease released', background: true });
  // Authority: a standing owner STOP — a real owner prompt recorded in the journal (the runtime
  // reads the standing STOP from the prompt journal under the lock) — refuses every new start.
  const b = await mk('stop');
  const journal = await import(JOURNAL_URL);
  const stopPrompt = await journal.recordPrompt({ projectRoot: b.root, sessionKey: 's1', origin: 'user', ownerStop: true, text: 'STOP — do not dispatch anything else' });
  const stoppedAttempt = await goal.dispatchStart({ projectRoot: b.root, missionId: b.missionId, sessionKey: 's1', toolUseId: 't2', description: 'refused under owner STOP' });
  // Compatibility: no eligible worker route -> recorded closed with its reason, never silent.
  const c = await mk('route');
  const routeAttempt = await goal.dispatchStart({ projectRoot: c.root, missionId: c.missionId, sessionKey: 's1', toolUseId: 't3', description: 'no eligible route', routeBlocked: { preferred: 'code', reason: 'no-eligible-worker' } });
  // Speed: the cap gate — eligible dispatch admitted, the next one refused until a slot frees.
  const d = await mk('speed');
  const first = await goal.dispatchStart({ projectRoot: d.root, missionId: d.missionId, sessionKey: 's1', toolUseId: 't4', description: 'eligible', background: true, cap: 1 });
  const second = await goal.dispatchStart({ projectRoot: d.root, missionId: d.missionId, sessionKey: 's1', toolUseId: 't5', description: 'over the cap', background: true, cap: 1 });
  // A background agent's completion is settled with force — the same settle path the runtime
  // itself uses for a provably finished agent (stopGoal / reconcileJobs); without it the ack
  // keeps the slot as background work by design (dispatchEnd returns skipped:background-launch-ack).
  const ended = await goal.dispatchEnd({ projectRoot: d.root, missionId: d.missionId, toolUseId: 't4', sessionKey: 's1', status: 'completed', force: true });
  const third = await goal.dispatchStart({ projectRoot: d.root, missionId: d.missionId, sessionKey: 's1', toolUseId: 't6', description: 'admitted after the slot freed', background: true, cap: 1 });
  const evA = store.readEvents(a.root, a.missionId);
  const evB = store.readEvents(b.root, b.missionId);
  const evC = store.readEvents(c.root, c.missionId);
  const evD = store.readEvents(d.root, d.missionId);
  return {
    store, goal, controller, invalidNoMission, lease, heldAttempt, released, afterRelease, evA,
    stopPrompt, stoppedAttempt, evB, routeAttempt, evC, first, second, ended, third, evD,
  };
});

// ---------------------------------------------------------------------------
// Drive: route triage (V5-15:082). The real router (route-task.mjs, modeOnly, no cache) over a
// seeded defect prompt and contrast prompts: the defect lands in the find-cause contract while
// refactor/typo prompts land elsewhere — the diagnostic route is discriminative, not generic.
// ---------------------------------------------------------------------------
export const routeTriageDrive = memo(async () => {
  const mod = await import(ROUTE_URL);
  const run = async (promptText) => {
    const r = await mod.routeTask({ rootDir: ROOT, promptText, modeOnly: true }, { deadlineMs: 3000, cache: { read: () => null, write: () => false } });
    return { summary: r.routeSummary, meta: r.routeMeta };
  };
  const defectPrompt = 'Fix the bug: the vitest worker never exits after store.subscribe — triage the root cause of the missing clearInterval in src/store.js and repair it';
  const refactorPrompt = 'Refactor the storage layer to split read and write paths into two modules';
  const typoPrompt = 'Rename the misspelled variable in utils.js';
  const defect = await run(defectPrompt);
  const defectRepeat = await run(defectPrompt);
  const refactor = await run(refactorPrompt);
  const typo = await run(typoPrompt);
  return { mod, defectPrompt, refactorPrompt, typoPrompt, defect, defectRepeat, refactor, typo };
});

// ---------------------------------------------------------------------------
// Drive: final scope and speed audit (V5-15:221). A real plan fold: reconcile() over the
// candidate diff (candidate change + intent-without-receipt + registry-ahead state) names each
// mismatch with its corrective action, renderTrace() renders the real Next->executed->result
// ledger, and the owner outcome (publishDecision) rests on the exact proof ledger.
// ---------------------------------------------------------------------------
export const finalAuditDrive = memo(async () => {
  const plan = await import(PLAN_URL);
  const store = await import(STORE_URL);
  const root = tempRoot('ukit-b36l3-audit-');
  const sessionKey = 'b36-audit';
  const { missionId } = store.ensureMission({ projectRoot: root, sessionKey });
  const S = (fn, args) => fn({ projectRoot: root, missionId, sessionKey, ...args });
  await S(plan.setPlan, { objective: 'b36 lane-3 final scope and speed audit', scope: 'src/store.js', releaseGates: ['release-verify', 'review', 'release-grant'], milestones: [{ id: 'm1', title: 'audit the candidate diff', acceptance: 'diff reconciled, trace rendered, owner outcome decided' }] });
  await S(plan.setCandidate, { id: 'cand-1', version: '1.2.3' });
  await S(plan.intendMutation, { id: 'mut-1', action: 'edit', target: 'src/store.js', head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  await S(plan.setNext, { action: 'audit the candidate diff', verified: 'git diff --stat', result: 'ok' });
  const st1 = plan.readPlan(root, missionId);
  const reconciled = plan.reconcile(st1, { candidate: 'cand-2', registryVersion: '1.2.3', version: '1.2.3', liveJobIds: [], head: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' });
  const trace1 = plan.renderTrace(st1);
  await S(plan.setNext, { action: 'hand the audit to the owner', verified: 'renderPlan + publishDecision', result: 'ok' });
  const st2 = plan.readPlan(root, missionId);
  const trace2 = plan.renderTrace(st2);
  // The owner outcome rests on the exact proof ledger (no registry shortcut passed).
  await S(plan.addEvidence, { kind: 'release-verify', ref: 'yarn release:verify PASS 1.2.3' });
  await S(plan.addEvidence, { kind: 'review', ref: 'independent review APPROVED on cand-1' });
  await S(plan.grantRelease, { action: 'publish', version: '1.2.3', by: 'owner' });
  const st3 = plan.readPlan(root, missionId);
  const ownerOutcome = plan.publishDecision(st3, { version: '1.2.3' });
  const ownerOutcomeExplain = plan.explainMissing(st3, { version: '1.2.3' });
  return { plan, root, missionId, sessionKey, st1, reconciled, trace1, st2, trace2, st3, ownerOutcome, ownerOutcomeExplain };
});

// ---------------------------------------------------------------------------
// Drive: comparability assumptions (V5-15:426). The real accept seam records the material
// assumptions ON the receipts: an 'uncalibrated' score is kept as shadow evidence but never
// crosses the threshold, an excluded option is off-candidate (it never compares), and the
// equivalence record names the margin and the exact score gap the owner settles.
// ---------------------------------------------------------------------------
export const comparabilityDrive = memo(async () => {
  const accept = await import(modUrl('../../../src/decision/accept.js'));
  const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: {} };
  const answer = (over = {}) => ({ decisionKey: 'route.intent-kind.v1', validationStatus: 'valid', value: 'local-fix', confidence: 0.9, probabilities: { 'local-fix': 0.9, 'shared-edit': 0.1 }, calibration: 'calibrated', ...over });
  const result = (a) => ({ status: 'accepted', contractVersion: '1', observedModel: 'deterministic-drive', answers: [a] });
  const uncalibrated = accept.decideAcceptance({
    decisionKey: 'route.intent-kind.v1', deterministicValue: 'local-fix', candidates: ['local-fix', 'shared-edit'], policy,
    result: result(answer({ calibration: 'uncalibrated', probabilities: { 'local-fix': 0.9, 'shared-edit': 0.1 } })),
  });
  const excludedRun = accept.decideAcceptance({
    decisionKey: 'route.intent-kind.v1', deterministicValue: 'local-fix', candidates: ['local-fix', 'shared-edit'], policy, excluded: ['shared-edit'],
    result: result(answer({ value: 'shared-edit', confidence: 0.95, probabilities: { 'local-fix': 0.05, 'shared-edit': 0.95 } })),
  });
  const eqExcluded = accept.detectEquivalence({ probabilities: { 'local-fix': 0.51, unavailable: 0.5 }, candidates: ['local-fix', 'unavailable'], margin: 0.05, excluded: ['unavailable'] });
  const eqTied = accept.detectEquivalence({ probabilities: { 'local-fix': 0.51, 'shared-edit': 0.49 }, candidates: ['local-fix', 'shared-edit'], margin: 0.05 });
  return { accept, policy, uncalibrated, excludedRun, eqExcluded, eqTied };
});

// ---------------------------------------------------------------------------
// Drive: boundary matrix (V5-15:436). The real exports that DRAW the boundaries: per-platform
// managed-settings locations, goal-support hosts and their limits, the accept policy's
// configuration clamps, and the frozen policy vocabularies (delay reasons, lease invalidation
// codes, apply classes, fallback reasons, workflow policies per execution mode).
// ---------------------------------------------------------------------------
export const boundaryDrive = memo(async () => {
  const hooks = await import(HOOKS_URL);
  const goal = await import(GOAL_URL);
  const delay = await import(DELAY_URL);
  const lease = await import(modUrl('../../../src/decision/lease.js'));
  const accept = await import(modUrl('../../../src/decision/accept.js'));
  const registry = await import(modUrl('../../../src/decision/registry.js'));
  const route = await import(ROUTE_URL);
  const cfg = (acceptRaw) => ({ decisionPlane: { enabled: true, accept: { enabled: true, ...acceptRaw } } });
  return {
    hooks, goal, delay, lease, accept, registry, route,
    platforms: {
      darwin: hooks.managedSettingsFiles('darwin'),
      win32: hooks.managedSettingsFiles('win32'),
      linux: hooks.managedSettingsFiles('linux'),
    },
    hosts: {
      known: goal.goalSupport('claude', null),
      unknown: goal.goalSupport('empire', null),
      native: goal.goalSupport('codex', { available: true, verified: true, operation: 'thread.goal', state: { status: 'active' } }),
      unverified: goal.goalSupport('codex', { available: true, verified: false, operation: 'thread.goal' }),
    },
    configClamps: {
      stageOff: accept.resolveAcceptPolicy(cfg({}), 'off'),
      stageCanary: accept.resolveAcceptPolicy(cfg({}), 'canary'),
      stageDefault: accept.resolveAcceptPolicy(cfg({}), 'default'),
      planeDisabled: accept.resolveAcceptPolicy({ decisionPlane: { enabled: false, accept: { enabled: true } } }, 'default'),
      overThreshold: accept.resolveAcceptPolicy(cfg({ confidenceThreshold: 1.5 }), 'default'),
      overMargin: accept.resolveAcceptPolicy(cfg({ equivalenceMargin: 0.9 }), 'default'),
      negativeMargin: accept.resolveAcceptPolicy(cfg({ equivalenceMargin: -1 }), 'default'),
      customInBounds: accept.resolveAcceptPolicy(cfg({ confidenceThreshold: 0.9, equivalenceMargin: 0.02 }), 'default'),
    },
    vocabularies: {
      delayReasons: delay.DELAY_REASONS,
      leaseCodes: lease.LEASE_INVALIDATION_CODES,
      applyClasses: [...registry.APPLY_CLASSES],
      acceptKeys: accept.ACCEPT_DECISION_KEYS,
      ownerPreferenceKeys: accept.OWNER_PREFERENCE_KEYS,
      fallbackReasons: accept.ACCEPT_FALLBACK_REASONS,
      appliedReasons: accept.ACCEPT_APPLIED_REASONS,
      frozen: {
        leaseCodes: Object.isFrozen(lease.LEASE_INVALIDATION_CODES),
        acceptKeys: Object.isFrozen(accept.ACCEPT_DECISION_KEYS),
        ownerPreferenceKeys: Object.isFrozen(accept.OWNER_PREFERENCE_KEYS),
        fallbackReasons: Object.isFrozen(accept.ACCEPT_FALLBACK_REASONS),
        appliedReasons: Object.isFrozen(accept.ACCEPT_APPLIED_REASONS),
      },
    },
    policies: {
      keys: Object.keys(route.WORKFLOW_POLICIES),
      byMode: { ...route.WORKFLOW_POLICY_BY_MODE },
      bugFixHead: String(route.WORKFLOW_POLICIES['bug-fix'] || '').split('\n')[0],
    },
  };
});

// ---------------------------------------------------------------------------
// Drive: developer verification CLI (V5-15:181). The real verify-context.mjs entry point as a
// child process over an installed fixture checkout: the shipped CLI + its runtime dependencies
// are copied in, the index seam answers through the real contract, package.json carries the
// real scripts, and the plan (obligation scope: the actual test commands) is printed.
// ---------------------------------------------------------------------------
const INDEX_CORE_STUB = `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
export async function resolveContext({ targetFile, taskType }) {
  const related = targetFile === 'src/store.js' ? ['tests/store.test.js'] : [];
  return {
    taskType: taskType ?? 'non-trivial',
    primaryTargets: [targetFile || 'src/store.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: related,
    styleFiles: [],
  };
}
export async function buildCodeIndex() {
  return { fileCount: 2, symbolCount: 2, importCount: 0, testsMapCount: 1, hotspotCount: 0, parsedCodeFileCount: 2, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}
export async function isIndexStale() { return false; }
export async function getIndexArtifactGeneratedAt() { return 1700000000000; }
`;

export const verifyContextDrive = memo(async () => {
  const root = tempRoot('ukit-b36l3-verify-');
  const srcIdx = path.join(ROOT, 'template_project/.claude/ukit/index');
  const srcRun = path.join(ROOT, 'template_project/.claude/ukit/runtime');
  const idxDir = path.join(root, '.claude/ukit/index');
  fs.mkdirSync(path.join(idxDir, 'lib'), { recursive: true });
  fs.cpSync(srcRun, path.join(root, '.claude/ukit/runtime'), { recursive: true });
  for (const f of ['verify-context.mjs', 'cache-utils.mjs', 'verification-plan.mjs']) {
    fs.copyFileSync(path.join(srcIdx, f), path.join(idxDir, f));
  }
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo-project', packageManager: 'yarn@1.22.22', scripts: { test: 'vitest run', lint: 'eslint .' } }, null, 2));
  fs.mkdirSync(path.join(root, 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'src/store.js'), 'export function subscribe() { return () => {}; }\n');
  fs.writeFileSync(path.join(root, 'src/other.js'), 'export const other = 1;\n');
  fs.writeFileSync(path.join(idxDir, 'lib/index-core.mjs'), INDEX_CORE_STUB);
  const run = (args) => spawnSync(process.execPath, [path.join(idxDir, 'verify-context.mjs'), ...args], { cwd: root, encoding: 'utf8', timeout: 30_000 });
  const targeted = run(['Fix the worker-exit defect in the store', '--target', 'src/store.js', '--type', 'non-trivial']);
  const unrelated = run(['Extend the other module', '--target', 'src/other.js', '--type', 'non-trivial']);
  const lines = (r) => String(r.stdout || '').split('\n').filter(Boolean);
  return { root, idxDir, targeted: { status: targeted.status, lines: lines(targeted), stderr: String(targeted.stderr || '').slice(-400) }, unrelated: { status: unrelated.status, lines: lines(unrelated), stderr: String(unrelated.stderr || '').slice(-400) } };
});
