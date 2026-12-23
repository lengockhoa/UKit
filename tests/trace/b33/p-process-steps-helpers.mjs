// @test-size small
// Shared helpers for the b33 process-step lane (P) tests — mirror of tests/trace/b32/h-proof-step-helpers.mjs
// (records + per-row closure files). All read-only over the committed tree: the ledger rows
// (docs/release/v5-trace/V5-xx.json), git ls-files, and the batch-33 closure evidence JSON. The
// closure bar for a lane-P row: (1) docs/release/evidence/v5-batch33-closures.json carries a record
// for the row's item with lane 'process-step' and outcome 'accepted', AND the evidence's process-step
// audit record shows a passing verdict whose accepted count equals the accepted process-step records
// (an independent read-only audit accepted the row BEFORE the ledger flip — this record is one of the
// accepted set), (2) every ref the record cites resolves to a tracked repo path (+#L<n> within EOF, or
// +#<exact text> present in the file), (3) the record's textSha equals the row's ledger textSha, (4)
// the record cites its family's committed driving test under tests/trace/b33/ by the family's EXACT
// driving-test title (a title from another family does not satisfy it), and (5) the record's basis is
// the row's pinned per-workstream record: for 036 the routed-playbook mapping record, for 037 the
// dated first-seam-slice record (workstream id + first-seam commit sha + date, pinned by the driving
// test — never re-resolved at close time), and for the artifact-demand 029 rows the raw captured
// mission-plan artifact byte-for-byte. Never loosened to hit a count; evidence is never invented.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE = 'docs/release/evidence/v5-batch33-closures.json';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The three lane-P family sentences (process-step requirements), sha-verified against the ledger
// (b33-lane-rows.json in the batch-33 tmp dir, 0 mismatches; identical text in every pooled
// workstream master carrying the number — one 16-hex textSha per family). The driving tests quote
// these sentences and assert each pooled row's ledger textSha is the sha of the exact text.
// drivingTitle is the byte-exact it() title of the family's driving test in p-process-steps-records.test.js —
// closeRow clause 4 matches BOTH the file and this exact title (auditor observation: a file-only match
// let an 037 title satisfy an 036 row).
export const STEP_SENTENCES = {
  '036': {
    step: 'playbook-rule-action',
    text: 'Identify relevant Playbook rules and state which real action or proof obligation they govern.',
    drivingTest: 'tests/trace/b33/p-process-steps-records.test.js',
    drivingTitle: 'process-step 036: the real playbook router identifies the shipped Playbook rules and each numbered rule states the real action or proof obligation it governs',
  },
  '037': {
    step: 'production-seam-slice',
    text: 'Select a small first integrated correction that can prove the production seam.',
    drivingTest: 'tests/trace/b33/p-process-steps-records.test.js',
    drivingTitle: 'process-step 037: the FIRST seam slice is pinned to the earliest commit introducing the fault seam, bounded small across the whole committed slice, cited against the shipped playbook instructions, and proven through the real install pipeline entry point',
  },
  '029': {
    step: 'expected-result-first',
    text: 'Define an independently observable expected result for the important cases before changing implementation.',
    drivingTest: 'tests/trace/b33/p-process-steps-records.test.js',
    drivingTitle: 'process-step 029: the mission plan records an independently observable expected result for each important case before the implementation marker',
  },
};

// The lane-P pooled rows (54): workstream x process-step requirement, per the batch-33 plan §Lane P.
// V5-02 and V5-20 rows are excluded from every family (baseline-shaped live-artifact gaps — the
// recurring batch-33 obstacle; structurally keep-partial for test-only lanes).
export const CANDIDATES = {
  '036': ['V5-01', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19'],
  '037': ['V5-01', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19'],
  '029': ['V5-01', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19'],
};

export const ROWS = Object.entries(CANDIDATES).flatMap(([id, wsList]) => wsList.map((w) => ({ item: `${w}:${id}`, ws: w, id })));

// Rows this lane proposes to KEEP PARTIAL after the audit round (audit-laneP.json CHANGES-REQUESTED):
// every remaining rows-file it() closes an ACCEPTED row; these are guarded (not closed) — the guard
// test asserts they stay not-done in the ledger, and the evidence carries their precise remaining gap.
// V5-11:029, :036 and :037 left this set in batch 48: tests/trace/b48/l4-update-journey-b.test.js now drives them.
export const KEEP_PARTIAL_ROWS = [
  'V5-07:036', 'V5-13:036',
  'V5-13:037',
  'V5-12:029', 'V5-13:029',
];

// Per-workstream prompt family routed through the REAL playbook router by both driving tests (036 and
// 037). playbook: null = the honest recorded disposition — the router resolves that workstream's
// prompt family to no-route-match, so no shipped playbook governs that surface (the family-level
// bug-fix/migration citations still carry the shipped-instruction requirement for those rows).
// Every entry below was observed against the shipped tier (template_user/playbooks) — the driving
// tests re-drive each one and fail if the shipped router's resolution drifts.
export const WS_ROUTES = [
  { ws: 'V5-01', prompt: 'cho Sol review the owner master goal before completion', playbook: null },
  { ws: 'V5-03', prompt: 'should we choose between gateway A versus B for the decision service', playbook: 'architecture-decision' },
  { ws: 'V5-04', prompt: 'delegate the subagent scheduling work to concurrent workers and implement it', playbook: 'small-feature' },
  { ws: 'V5-05', prompt: 'bind the director and pick the right lane and effort for this shared edit', playbook: null },
  { ws: 'V5-06', prompt: 'make this repeated fix flow a skill', playbook: 'skill-evaluation' },
  { ws: 'V5-07', prompt: 'nhờ Sol phản biện mục tiêu batch-33 trước khi hoàn thành', playbook: null },
  { ws: 'V5-08', prompt: 'resume the interrupted task from the last session', playbook: 'session-pickup' },
  { ws: 'V5-09', prompt: 'the owner pressed STOP and revokes authorization for this write', playbook: 'small-feature' },
  { ws: 'V5-10', prompt: 'verify the integrated result against the complete master and prove it', playbook: 'verification' },
  { ws: 'V5-12', prompt: 'the stage bench takes 40 seconds; optimize the measured latency', playbook: 'performance' },
  { ws: 'V5-14', prompt: 'pick between the two designs for the recommendation flow', playbook: 'architecture-decision' },
  { ws: 'V5-15', prompt: 'add a trim label to the scope summary', playbook: 'small-feature' },
  { ws: 'V5-16', prompt: 'try a spike for the Rust native prototype', playbook: 'prototype' },
  { ws: 'V5-17', prompt: 'implement the project memory feature', playbook: 'small-feature' },
  { ws: 'V5-18', prompt: 'understand how the file intelligence pipeline reads the source', playbook: 'investigation' },
  { ws: 'V5-19', prompt: 'fix the telemetry crash when the counter overflows', playbook: 'bug-fix' },
];

const ROUTE_BY_WS = Object.fromEntries(WS_ROUTES.map((r) => [r.ws, r]));

// The shipped playbook instruction each routed playbook contributes to the mapping, quoted verbatim
// from the packaged asset (template_user/playbooks/<id>.md) and asserted inside its own numbered rule
// block by the driving tests. `governs` names the real action or proof obligation the rule governs
// (036 mapping); `seamRole` names what the instruction governs for the small-first-correction step
// (037 mapping). Rule numbers are the shipped text's own numbering.
export const PLAYBOOK_CITATIONS = {
  'bug-fix': [
    { n: 3, quote: 'Make the smallest fix that kills the mechanism', governs: 'action: the smallest mechanism-killing fix', seamRole: 'the small first correction is the smallest fix that kills the mechanism' },
    { n: 4, quote: 'Verify on the same surface: the original repro now passes', governs: 'proof obligation: same-surface verification of the fix', seamRole: 'proof obligation: the seam proof verifies on the same surface' },
  ],
  'small-feature': [
    { n: 2, quote: 'Build the smallest usable slice', governs: 'action: the smallest usable slice, no spec phase', seamRole: 'the small first correction is the smallest usable slice' },
    { n: 3, quote: 'Wire it into the usage flow', governs: 'action: wiring with an import plus a callsite as the minimum proof of wiring', seamRole: 'proof obligation: the correction is wired into the real usage flow' },
    { n: 4, quote: 'Verify on the real surface', governs: 'proof obligation: real-surface verification, build-pass proves nothing', seamRole: 'proof obligation: the seam proof verifies on the real surface' },
  ],
  'architecture-decision': [
    { n: 1, quote: 'Gather constraints: restate the fork as a checkable question', governs: 'action: restate the fork as a checkable question with its forces', seamRole: 'action: the correction targets a checkable question, not a vibe' },
    { n: 4, quote: 'Record the decision: the call, the alternatives considered with their kill or', governs: 'proof obligation: the recorded decision with a falsifiable rationale', seamRole: 'proof obligation: the correction choice is recorded with its rationale' },
    { n: 5, quote: 'Settle the fork, then stop: the recorded decision, not a spike, is the', governs: 'proof obligation: the recorded decision is the deliverable', seamRole: 'proof obligation: the first correction settles, it does not spike' },
  ],
  'skill-evaluation': [
    { n: 3, quote: 'Pressure-test: RED run without the skill, record the verbatim rationalization', governs: 'proof obligation: the verbatim rationalization is recorded (RED/GREEN/REFACTOR)', seamRole: 'proof obligation: the correction is pressure-tested RED before GREEN' },
  ],
  'session-pickup': [
    { n: 2, quote: 'Verify the record against the actual worktree before trusting it', governs: 'proof obligation: the record is verified against the actual worktree', seamRole: 'proof obligation: the resumed correction verifies against the actual worktree' },
    { n: 3, quote: 'Continue from the confirmed cursor', governs: 'action: continue the confirmed correction, no re-done or skipped steps', seamRole: 'action: the first correction continues from the confirmed cursor' },
    { n: 4, quote: 'Checkpoint progress', governs: 'proof obligation: progress is checkpointed (done, next, open questions)', seamRole: 'proof obligation: the correction checkpoints its progress' },
  ],
  'verification': [
    { n: 1, quote: 'Name the check and its verdict predicate', governs: 'action: name the check and its pass/fail predicate', seamRole: 'action: the seam proof names its verdict predicate' },
    { n: 2, quote: 'Run it and capture the output verbatim', governs: 'proof obligation: the output is captured verbatim, never a fabricated pass', seamRole: 'proof obligation: the seam proof captures its output verbatim' },
  ],
  'performance': [
    { n: 1, quote: 'Baseline: identify the harness', governs: 'action: identify or build the smallest harness that reproduces the symptom', seamRole: 'action: the correction keeps the measuring harness honest' },
    { n: 3, quote: 'Improve: make the smallest change aimed at that hot path', governs: 'action: the smallest change aimed at the hot path, harness untouched', seamRole: 'the small first correction is the smallest change aimed at the hot path' },
    { n: 4, quote: 'Re-measure: run the same harness again', governs: 'proof obligation: re-measurement on the same harness until the stated margin', seamRole: 'proof obligation: the seam proof re-measures on the same harness' },
  ],
  'prototype': [
    { n: 1, quote: 'State the design question this spike answers and the observation that settles', governs: 'action: state the question and the settling observation up front', seamRole: 'action: the correction states the observation that settles the seam' },
    { n: 2, quote: 'Build the cheapest artifact that produces that evidence', governs: 'action: the cheapest artifact that produces the evidence', seamRole: 'the small first correction is the cheapest artifact that proves the seam' },
    { n: 3, quote: 'Measure or observe against the criterion from step 1; capture the output', governs: 'proof obligation: observed evidence captured verbatim, never an estimate', seamRole: 'proof obligation: the seam evidence is captured, not estimated' },
  ],
  'investigation': [
    { n: 1, quote: 'Frame the question as a checkable claim', governs: 'action: frame the question as a checkable claim', seamRole: 'action: the seam claim is framed as checkable' },
    { n: 2, quote: 'Gather evidence read-only', governs: 'action: read-only evidence gathering, no edits or scaffolds', seamRole: 'proof obligation: the correction selection gathers read-only evidence first' },
    { n: 5, quote: 'Confirm zero mutation', governs: 'proof obligation: zero mutation confirmed (clean status)', seamRole: 'proof obligation: the read-only selection confirms zero mutation' },
  ],
  'migration': [
    { n: 4, quote: 'Verify on the target: read and exercise the moved data/system through the new shape', governs: 'proof obligation: verify the moved data on the target', seamRole: 'proof obligation: the seam proof exercises the target shape' },
    { n: 5, quote: 'Demonstrate rollback on a safe surface', governs: 'proof obligation: a demonstrated rollback', seamRole: 'proof obligation: the seam slice demonstrates rollback safety' },
  ],
};

// The FIRST integrated seam slice, pinned. Pinned facts (asserted against git by the 037 driving test,
// never re-resolved at close time): 080f5542 is the EARLIEST commit that introduces UKIT_TEST_FAULT_AT
// in src/core/installJournal.js (`git log --reverse -S`), dated 2026-12-06 — the newest -S hit
// (0e3a2fda, 2026-12-17, 'fault seam only in a disposable consumer') is NOT the first. The whole
// committed slice (all 5 files of the introducing commit) is bounded: 304 changed lines total
// (<= 310 asserted), of which the production-source correction (src/core/installJournal.js +
// src/core/runInstallPipeline.js) is 44 lines (<= 50 asserted); the two new integration tests are the
// slice's committed driving tests.
export const SEAM_SLICE_037 = {
  sha: '080f554232808e616563940d54dfbda969d6394d',
  date: '2026-12-06',
  subject: 'test(migration): interrupted-update + mixed v3/v4 acceptance; fix resumed install dropping written files from install.json',
  files: 5,
  changedLines: 304,
  sliceCap: 310,
  productionLines: 44,
  productionCap: 50,
  addedTests: ['tests/integration/interruptedUpdate.test.js', 'tests/integration/mixedV3V4Update.test.js'],
};

// The pinned 037 per-workstream record content: dated, carries the workstream id + the first-seam
// commit sha + date + the whole-slice bounds + the workstream's routed shipped playbook (or the honest
// no-route disposition). The map (and therefore the committed evidence) carries this string verbatim;
// the driving test asserts the pinned slice facts against git so the record cannot drift.
export const basis037 = (ws) => {
  const r = ROUTE_BY_WS[ws];
  const routed = r.playbook
    ? 'routed shipped playbook ' + r.playbook + ' (template_user/playbooks/' + r.playbook + '.md)'
    : 'no-route-match disposition (no shipped playbook governs this prompt family; the family-level bug-fix/migration citations carry the shipped-instruction requirement)';
  return (
    ws + ':037 dated record (first-seam commit ' + SEAM_SLICE_037.sha + ' dated ' + SEAM_SLICE_037.date + '): the small FIRST integrated correction is pinned to the earliest commit that introduces the UKIT_TEST_FAULT_AT production seam in src/core/installJournal.js — subject "' + SEAM_SLICE_037.subject + '", ' + SEAM_SLICE_037.files + ' files, ' + SEAM_SLICE_037.changedLines + ' changed lines across the WHOLE committed slice (asserted <= ' + SEAM_SLICE_037.sliceCap + '), production-source portion ' + SEAM_SLICE_037.productionLines + ' lines (asserted <= ' + SEAM_SLICE_037.productionCap + '); the shipped playbook instruction governing the small-first-correction action and its proof obligation is cited verbatim from the packaged asset for this workstream\'s ' + routed + '; the slice is exercised through the real runInstallPipeline entry point with the fault injection in a disposable OS-temp consumer (interruption + journal) and an injection-free run completes'
  );
};

// The pinned 036 per-workstream record content: dated, carries the workstream id + the workstream's
// real routed playbook (or the recorded no-route-match disposition) whose numbered rules are mapped to
// the real actions/proof obligations they govern, verbatim from the packaged asset.
export const basis036 = (ws) => {
  const r = ROUTE_BY_WS[ws];
  const routed = r.playbook
    ? 'the real playbook router (resolvePlaybookRoute, template_project/.claude/ukit/index/playbook-registry.mjs) resolves this workstream\'s prompt family ("' + r.prompt + '") to the shipped playbook ' + r.playbook + ' (template_user/playbooks/' + r.playbook + '.md)'
    : 'the real playbook router (resolvePlaybookRoute, template_project/.claude/ukit/index/playbook-registry.mjs) resolves this workstream\'s prompt family ("' + r.prompt + '") to no-route-match — no shipped playbook governs this surface, recorded as the honest disposition';
  return (
    ws + ':036 dated record (first audited 2026-12-18): ' + routed + '; the routed shipped playbook\'s numbered rules are mapped to the real action or proof obligation each governs, quoted verbatim from the packaged asset, and the per-workstream routing + mapping is machine-checked inside the family driving test p-process-steps-records.test.js'
  );
};

// The pinned 029 artifact: the RAW events.jsonl lines (unmodified, as captured) of a real mission-plan
// run through template_project/.claude/ukit/runtime/mission/plan.mjs — setPlan recorded the important
// case expected results of the artifact-demand workstreams (V5-04, V5-08, V5-09, V5-16) while every
// milestone was still pending, and only then landed the first milestone.update (the raw line order in
// this artifact IS the precedence proof). The map (and therefore the committed evidence) carries these
// lines byte-for-byte; the driving test re-drives the same runtime and asserts the data payload of a
// fresh capture equals this artifact's payload and each acceptance fragment is byte-present here.
export const RECORD_029_BASIS = [
  '{"v":1,"seq":1,"id":"ef897df9b6dc02a3e26d1df586dcc94d105ca7ca","ts":1797606202733,"hostTs":null,"missionId":"m-b33-p029-record","sessionKey":null,"engine":null,"kind":"plan.set","ref":{},"data":{"v":1,"objective":"b33 lane P pre-registered expected results for the artifact-demand rows (V5-04, V5-08, V5-09, V5-16)","scope":"","revision":null,"milestones":[{"id":"V5-04","title":"subagent schedule","acceptance":"the scheduler dispatches exactly one primary agent and at most eight concurrent subagents; the ninth concurrent dispatch is refused with a bounded error while the primary completes and is journaled","status":"pending","note":""},{"id":"V5-08","title":"interrupted resume","acceptance":"an interrupted install resumes from the committed journal without redoing completed steps: the resume lists the carried-over steps and finishes the remaining ones into install.json","status":"pending","note":""},{"id":"V5-09","title":"owner STOP halt","acceptance":"after owner STOP no further mutation lands: the run halts before the next write and the journal shows the last completed step with no post-STOP event","status":"pending","note":""},{"id":"V5-16","title":"native parity","acceptance":"the native op and the JS twin return byte-identical results on the same committed payload and the measured delta is recorded with the harness name","status":"pending","note":""}],"maxJobAttempts":2,"releaseGates":null,"roleFlow":null}}',
  '{"v":1,"seq":2,"id":"79fb6fb11722092d0a3d2c284818e5a55f9ff467","ts":1797606202751,"hostTs":null,"missionId":"m-b33-p029-record","sessionKey":null,"engine":null,"kind":"milestone.update","ref":{},"data":{"id":"V5-08","status":"in_progress","note":"driving the interrupted-resume proof after the expected results were recorded","evidenceRefs":[]}}',
].join('\n');

// The 029 rows whose ledger gap demands a durable pre-registered artifact (audit round 1: V5-04, V5-08,
// V5-09, V5-16). Their committed record basis is exactly RECORD_029_BASIS.
export const ARTIFACT_ROWS_029 = ['V5-04:029', 'V5-08:029', 'V5-09:029', 'V5-16:029'];

// The 029 milestone ids the artifact pre-registers (one important case per artifact-demand workstream).
export const ARTIFACT_029_MILESTONES = [
  { id: 'V5-04', title: 'subagent schedule', acceptance: 'the scheduler dispatches exactly one primary agent and at most eight concurrent subagents; the ninth concurrent dispatch is refused with a bounded error while the primary completes and is journaled' },
  { id: 'V5-08', title: 'interrupted resume', acceptance: 'an interrupted install resumes from the committed journal without redoing completed steps: the resume lists the carried-over steps and finishes the remaining ones into install.json' },
  { id: 'V5-09', title: 'owner STOP halt', acceptance: 'after owner STOP no further mutation lands: the run halts before the next write and the journal shows the last completed step with no post-STOP event' },
  { id: 'V5-16', title: 'native parity', acceptance: 'the native op and the JS twin return byte-identical results on the same committed payload and the measured delta is recorded with the harness name' },
];
export const ARTIFACT_029_OBJECTIVE = 'b33 lane P pre-registered expected results for the artifact-demand rows (V5-04, V5-08, V5-09, V5-16)';
export const ARTIFACT_029_MISSION_ID = 'm-b33-p029-record';

const ledgerCache = new Map();
export const ledgerRefs = (ws) => JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')).refs;
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  expect(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`).toBeTruthy();
  return req;
};

// Every cited ref must be a TRACKED repo path that exists — the suffix after '#' is either a line
// pin (+#L<n> within EOF, mirroring the renderer's --check ref walk) or an exact quoted text anchor
// (+#<text> must appear in the file). Leading test:/doc:/ref: lane prefixes are stripped.
const trackedFiles = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n'));
export const refResolves = (refStr) => {
  const p = String(refStr).replace(/^(ref|test|doc):/, '');
  const hashIdx = p.indexOf('#');
  const filePart = hashIdx >= 0 ? p.slice(0, hashIdx) : p;
  if (!filePart || !trackedFiles.has(filePart) || !fs.existsSync(path.join(ROOT, filePart))) return false;
  if (hashIdx >= 0) {
    const frag = p.slice(hashIdx + 1);
    const linePin = /^L(\d+)$/.exec(frag);
    if (linePin) {
      const lines = fs.readFileSync(path.join(ROOT, filePart), 'utf8').split('\n').length;
      if (Number(linePin[1]) > lines) return false;
    } else if (!fs.readFileSync(path.join(ROOT, filePart), 'utf8').includes(frag)) {
      return false;
    }
  }
  return true;
};

// Lazy evidence loader. docs/release/evidence/v5-batch33-closures.json does NOT exist in the repo
// until apply-b33 commits it — the per-row closure cases stay RED on exactly this missing-file error
// path (the expected pre-apply state); the family driving tests never touch it and run green.
let evidenceDoc = null;
export const loadEvidence = () => {
  if (evidenceDoc) return evidenceDoc;
  const p = path.join(ROOT, EVIDENCE);
  if (!fs.existsSync(p)) {
    throw new Error(
      `batch-33 closure evidence not committed yet: ${EVIDENCE} is absent — the lane-P per-row closure cases stay RED until apply-b33 commits the audited per-row records (expected before apply-b33; not a test bug)`,
    );
  }
  evidenceDoc = JSON.parse(fs.readFileSync(p, 'utf8'));
  return evidenceDoc;
};

// The full closure bar for one lane-P row (clauses 1-5 above), parameterized over the row's own
// family tail (FAMILIES via STEP_SENTENCES[id]). Used by every per-row it() in
// p-process-steps-rows-a/b.test.js.
export const closeRow = (ws, id) => {
  const item = `${ws}:${id}`;
  const fam = STEP_SENTENCES[id];
  const row = ledgerRow(ws, id);
  const ev = loadEvidence();
  expect(ev.batch, `${item}: evidence is the batch-33 closure doc`).toBe('b33');
  // clause 1 (auditor tightening): the process-step audit record must exist with a passing verdict,
  // and its accepted count must equal the accepted process-step records — so THIS record (outcome
  // 'accepted') is provably one of the audit's accepted set, not just "some audit exists".
  const audit = (Array.isArray(ev.audits) ? ev.audits : []).find((a) => a && a.lane === 'process-step');
  expect(audit, `${item}: the evidence carries the process-step audit record (clause 1)`).toBeTruthy();
  expect(
    /^APPROVED\b/.test(String(audit.fixVerdict ?? '')) || audit.fixVerdict === 'accepted',
    `${item}: the independent audit verdict accepted the process-step lane (clause 1)`,
  ).toBe(true);
  const entries = Array.isArray(ev.entries) ? ev.entries : [];
  const acceptedRecords = entries.filter((r) => r && r.lane === 'process-step' && r.outcome === 'accepted').length;
  expect(
    audit.accepted,
    `${item}: the audit accepted exactly the ${acceptedRecords} accepted process-step records — this record is one of them (clause 1)`,
  ).toBe(acceptedRecords);
  const rec = entries.find((r) => r.item === item);
  expect(rec, `${item}: committed closure record exists (clause 1)`).toBeTruthy();
  expect(rec.lane, `${item}: record lane is process-step (clause 1)`).toBe('process-step');
  expect(rec.outcome, `${item}: audit accepted the row (clause 1)`).toBe('accepted');
  expect(rec.textSha, `${item}: record textSha === ledger textSha (clause 3)`).toBe(row.textSha);
  expect(typeof rec.basis === 'string' && rec.basis.trim().length > 0, `${item}: basis names the real drive (clause 1)`).toBe(true);
  const refs = [rec.ref, ...(Array.isArray(rec.refs) ? rec.refs : [])].filter(Boolean);
  expect(refs.length > 0, `${item}: cites refs (clause 2)`).toBe(true);
  for (const r of refs) {
    expect(refResolves(r), `${item}: ref ${r} is a tracked repo path that resolves (clause 2)`).toBe(true);
  }
  // clause 4 (auditor tightening): a ref must cite the family driving test BY ITS EXACT TITLE —
  // matching the file alone let an 037 title satisfy an 036 row.
  expect(
    refs.some((r) => {
      const p = String(r).replace(/^(ref|test|doc):/, '');
      const i = p.indexOf('#');
      return i >= 0 && p.slice(0, i) === fam.drivingTest && p.slice(i + 1) === fam.drivingTitle;
    }),
    `${item}: cites the family driving test ${fam.drivingTest} by its exact driving title (clause 4)`,
  ).toBe(true);
  // clause 5 (audit round 1 fixes): the record basis is the row's pinned per-workstream record.
  if (id === '037') {
    expect(rec.basis, `${item}: dated per-workstream record pins the FIRST seam slice by sha + date (clause 5)`).toBe(basis037(ws));
  } else if (id === '036') {
    expect(rec.basis, `${item}: dated per-workstream record names this workstream's real routed playbook (clause 5)`).toBe(basis036(ws));
  } else if (ARTIFACT_ROWS_029.includes(item)) {
    expect(rec.basis, `${item}: the raw captured mission-plan artifact is byte-recorded in the committed record (clause 5)`).toBe(RECORD_029_BASIS);
  }
};
