// @test-size large — shared helper for b39 lane 4 (V5-03 Auto Decision recorded evidence
// artifacts). The drives are in-process over the real decision plane; the only child process in
// the lane is the ONE installed-hook journey (row 424), which runs the shipped skill-router.sh in
// a disposable root. No network, no sleeps, no un-restored process.env mutation.
//
// Batch 39 lane 4 — shared helper (mirrors the b38 helpers-lane3 machinery, adapted; the b37
// lane-1 single-workstream title grammar; SELF-CONTAINED — no cross-lane imports):
//   - SENTENCES is the single-source table of the 20 master sentences of this lane, byte-exact
//     from the master prompt source (resolved from docs/release/v5-trace/V5-03.json sources[0]
//     line range, `NNN. ` prefix stripped), keyed by the 3-digit row id — unambiguous because the
//     whole lane shares ONE workstream (V5-03);
//   - expectRowIdentity asserts the closure bar per row: sha256(whitespace-normalized master
//     sentence) 16-hex prefix === the ledger row's textSha === the pool-plan sha, plus a flip-safe
//     gap tie while the row is still partial (a done row carries its tie in the closure record
//     instead — never hard-require 'partial', anything else throws);
//   - title builds the driving it() title keyed by the 3-digit row id:
//     `[V5-03:NNN] <sentence> — <drive>`.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const WS = 'V5-03';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha32 = (s) => createHash('sha256').update(String(s ?? '').trim(), 'utf8').digest('hex').slice(0, 32);

// ------------------------------------------------------------------ SENTENCES (single source)
// The 20 lane-4 master sentences, byte-exact (sha16-verified against the live ledger rows below
// by expectRowIdentity — a drift on either side fails loudly).
export const SENTENCES = {
  '004': 'Use A06, A07, A08, A11, A13, and A25 as acceptance references for the cases and support levels applicable to this slice.',
  '073': 'Verify which component owns the persistent or externally visible effect along owner steering, established defaults, and repository policy.',
  '115': 'Keep enough exact evidence for another authorized session to continue deterministic and inferred routing from current state.',
  '195': 'Verify which component owns the persistent or externally visible effect along V5-14 interaction and guard enforcement.',
  '224': 'Compare the real decision chain before and after with equivalent outcome requirements.',
  '255': 'Confirm affected dependents are verified before accepting advice causes an observable selected operation on the integrated result.',
  '278': 'Confirm affected dependents are verified before accepting exact source that governed the selected option on the integrated result.',
  '299': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect supported actions derived from current evidence and resources.',
  '309': 'Inspect real case selection and result scope before calling deterministic and inferred routing verified.',
  '333': 'Match the behavior of ordinary task classification and applicable guidance to its baseline where compatibility or measured improvement is claimed.',
  '335': 'Recheck accepted proof for ordinary task classification and applicable guidance after a corrective change instead of reusing a result invalidated by that change.',
  '339': 'Confirm the relevant user-facing result or supported diagnostic of ordinary task classification and applicable guidance is usable in the normal workflow.',
  '355': 'Inspect real case selection and result scope before calling lane and dependency selection verified.',
  '368': 'Record the expected observation for verification and release decisions before inspecting its output.',
  '374': 'Record any genuinely inapplicable case for verification and release decisions with its actual scope condition.',
  '378': 'Inspect real case selection and result scope before calling verification and release decisions verified.',
  '391': 'Record the expected observation for prompt and permission behavior before inspecting its output.',
  '395': 'Link automatic choices, brief preference selection, and actual authority remain distinct to the exact requirement it can establish and retain any genuine remaining dependency.',
  '420': 'Record any genuinely inapplicable case for fallback, reuse, and recovery with its actual scope condition.',
  '424': 'Run intake, Playbook, routing, tests, and recovery in one installed journey.',
};

// The pool-plan per-row textSha16 (docs/release/v5-trace/V5-03.json agrees — asserted 3-way by
// expectRowIdentity).
export const PLAN_SHA = {
  '004': '582445d688a4203e',
  '073': '17263eed4341fb61',
  '115': 'd90708a943ccfbfb',
  '195': '48c7cad75cfd4f70',
  '224': '0d7a67d3bffb45cc',
  '255': 'bc9f91f69de6db42',
  '278': '8b6f8111f7744c8e',
  '299': 'c86345e99b57a729',
  '309': 'b56de529659a8e8c',
  '333': 'ab6982d45f07551f',
  '335': '501b12a7bf728038',
  '339': '00406c101768de33',
  '355': '459738e6d87b7919',
  '368': '517b60917b0ac3c9',
  '374': 'b2aa53b5e618b5ce',
  '378': 'e7ca4f94d47098b8',
  '391': '26e5a4603a5e48ec',
  '395': '40f5caab0874c2df',
  '420': '4b06ea0c233613c5',
  '424': '712d16844386bd4b',
};

// Flip-safe gap tie: each row's recorded ledger gap still names the missing artifact with the
// exact phrase below — the artifact this lane's proof produces. Asserted only while the row is
// partial; a done row carries its tie in the auditor-gated closure record instead (b37 pattern —
// never hard-require 'partial').
export const GAP = {
  '004': 'no per-case acceptance record linking all six to evidence for this row',
  '073': 'no record identifying the owner of persistent/visible effects for Authority precedence',
  '115': 'no persisted continuation record for Deterministic and inferred routing that another session could resume from',
  '195': 'no record identifying the owner of persistent/visible effects for Prompt and permission behavior',
  '224': 'no before/after comparison of the real decision chain at equivalent outcome',
  '255': 'no record verifying affected dependents before acceptance (Production decision seam)',
  '278': 'no record verifying affected dependents before acceptance (Authority precedence)',
  '299': 'no captured candidate/host/inputs/terminal result for Decision input and readiness',
  '309': 'no review record of case selection/result scope for Deterministic and inferred routing',
  '333': 'no recorded evidence artifact yet',
  '335': 'no recorded evidence artifact yet',
  '339': 'no recorded evidence artifact yet',
  '355': 'no review record of case selection/result scope for Lane and dependency selection',
  '368': 'no recorded evidence artifact yet',
  '374': 'no record of inapplicable cases with scope conditions for Verification and release decisions',
  '378': 'no review record of case selection/result scope for Verification and release decisions',
  '391': 'no recorded evidence artifact yet',
  '395': 'no link of this proof to its exact requirement id with remaining dependency recorded (Prompt and permission behavior)',
  '420': 'no record of inapplicable cases with scope conditions for Fallback, reuse, and recovery',
  '424': 'no recorded evidence artifact yet',
};

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has(WS)) ledgerCache.set(WS, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${WS}.json`), 'utf8')));
  const req = ledgerCache.get(WS).requirements.find((r) => String(r.id) === id);
  if (!req) throw new Error(`ledger row ${WS}:${id} exists in ${TRACE_DIR}/${WS}.json`);
  return req;
};

// Sentence identity for one pooled row (the closure bar): sha256(whitespace-normalized master
// sentence) 16-hex prefix === the row's ledger textSha === the pool-plan sha, plus the flip-safe
// gap tie while the row is partial. `titleText` (the vitest current test name) must byte-contain
// the `[V5-03:NNN]` prefix AND the exact master sentence.
export const expectRowIdentity = (expect, id, titleText) => {
  const row = ledgerRow(id);
  const sentence = SENTENCES[id];
  const got = sha16(sentence);
  expect(row.textSha, `${WS}:${id} sha256(master sentence) prefix`).toBe(got);
  expect(got, `${WS}:${id} pool-plan sha`).toBe(PLAN_SHA[id]);
  if (titleText !== undefined) {
    expect(titleText, `${WS}:${id} the it() title carries the [${WS}:${id}] prefix`).toContain(`[${WS}:${id}]`);
    expect(titleText, `${WS}:${id} the it() title byte-contains the master sentence`).toContain(sentence);
  }
  if (row.status === 'partial') {
    expect(String(row.gap ?? ''), `${WS}:${id} partial gap still names the missing artifact this proof closes`).toContain(GAP[id]);
  } else if (row.status !== 'done') {
    throw new Error(`${WS}:${id} unexpected ledger status ${row.status}`);
  }
  return row;
};

// The it() title contract (b37 lane-1 grammar, keyed by the 3-digit row id): byte-contains the
// `[V5-03:NNN]` prefix AND the exact master sentence (asserted against vitest's current test
// name by the driving tests).
export const title = (id, drive) => `[${WS}:${id}] ${SENTENCES[id]} — ${drive}`;

// ------------------------------------------------------------------ temp roots
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    // track() registers a directory the drives did not create with tmp() so teardown still
    // removes it.
    track: (d) => { dirs.push(d); },
    teardown: () => { while (dirs.length) { try { fs.rmSync(dirs.pop(), { recursive: true, force: true }); } catch { /* gone */ } } },
  };
};

// ------------------------------------------------------------------ entry-point contract
export const DECISION_ACCEPT_ENTRY = 'template_project/.claude/ukit/index/decision-accept.mjs';
export const DECISION_ACCEPT_ROUTE_ENTRY = 'template_project/.claude/ukit/index/decision-accept-route.mjs';
export const UNIC_DECISION_ENTRY = 'template_project/.claude/ukit/index/unic-decision.mjs';
export const EXECUTION_LEDGER_ENTRY = 'template_project/.claude/ukit/runtime/execution-ledger.mjs';
export const DECISION_LEASE_ENTRY = 'template_project/.claude/ukit/runtime/decision-lease.mjs';
export const ROUTE_TASK_ENTRY = 'template_project/.claude/ukit/index/route-task.mjs';
export const SKILL_ROUTER_HOOK = 'template_project/.claude/hooks/skill-router.sh';
export const SRC_ACCEPT_ENTRY = 'src/decision/accept.js';
export const SRC_CLIENT_ENTRY = 'src/decision/client.js';
export const SRC_RUNTIME_DECIDE_ENTRY = 'src/decision/runtimeDecide.js';
export const SRC_REGISTRY_ENTRY = 'src/decision/registry.js';
export const SRC_PREFLIGHT_ENTRY = 'src/decision/preflight.js';
export const SRC_SHADOW_ENTRY = 'src/decision/shadow.js';
export const SRC_STATE_PACKET_ENTRY = 'src/decision/statePacket.js';
export const SRC_GATEWAY_PROBE_ENTRY = 'src/core/gatewayProbe.js';
export const DECISION_CLI_ENTRY = 'src/cli/commands/decision.js';
export const ACCEPT_AB_BENCH = 'scripts/bench/v5-03-accept-ab.mjs';
export const GRANT_SCOPE_TEST = 'tests/mission/v5DecisionGrantScope.test.js';
export const PREF_GRANT_TEST = 'tests/mission/v5PreferenceGrantExpansion.test.js';
export const ACCEPTANCE_MATRIX = 'docs/release/v5-acceptance-matrix.md';
export const NA_ARTIFACT = 'docs/release/evidence/v5-batch23-na-decisions.json';

// The lane's real entry points exist, and the raw source of the driven surfaces resolves the
// owning code for every recorded owner-component claim (byte-exact raw source substrings).
export const expectEntryPoints = () => {
  const rels = [
    DECISION_ACCEPT_ENTRY, DECISION_ACCEPT_ROUTE_ENTRY, UNIC_DECISION_ENTRY, EXECUTION_LEDGER_ENTRY,
    DECISION_LEASE_ENTRY, ROUTE_TASK_ENTRY, SKILL_ROUTER_HOOK,
    SRC_ACCEPT_ENTRY, SRC_CLIENT_ENTRY, SRC_RUNTIME_DECIDE_ENTRY, SRC_REGISTRY_ENTRY,
    SRC_PREFLIGHT_ENTRY, SRC_SHADOW_ENTRY, SRC_STATE_PACKET_ENTRY, SRC_GATEWAY_PROBE_ENTRY,
    DECISION_CLI_ENTRY, ACCEPT_AB_BENCH, GRANT_SCOPE_TEST, PREF_GRANT_TEST, ACCEPTANCE_MATRIX,
    NA_ARTIFACT, TRACE_DIR, `${TRACE_DIR}/${WS}.json`,
  ];
  for (const rel of rels) {
    if (!fs.existsSync(path.join(ROOT, rel))) throw new Error(`the lane's real entry point is missing: ${rel}`);
  }
  return true;
};

// Raw source substring resolvable in the real surface (owner-component mapping evidence).
export const sourceContains = (rel, ...needles) => {
  const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
  for (const n of needles) {
    if (!src.includes(n)) throw new Error(`${rel} no longer contains the driven surface: ${n}`);
  }
  return true;
};

export const pathOf = (rel) => path.join(ROOT, rel);

// Persist a recorded evidence artifact under a temp project root and re-read it — proves the
// record survives as a file another session could read, not just an in-memory object.
export const persistRecord = (root, name, obj) => {
  const file = path.join(root, '.ukit', 'storage', name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(obj, null, 2)}\n`);
  return { file, reloaded: JSON.parse(fs.readFileSync(file, 'utf8')) };
};

// ------------------------------------------------------------------ drive helpers
// The decision-plane config the drives run at: plane enabled at the default stage, accept opt-in
// enabled with the shipped threshold. Fresh roots get this written as their .ukit/storage/config.
export const enabledConfig = () => ({
  routing: { routeSchema: { stage: 'default' } },
  decisionPlane: { enabled: true, stage: 'default', timeoutMs: 5000, accept: { enabled: true, confidenceThreshold: 0.8 } },
});

// A fetch-like fake transport for createDecisionClient: `respond(bodyJson, url)` returns the
// gateway payload object; the transport wraps it in the { ok, status, text } shape the client's
// readResponseBody consumes.
export const mkTransport = (respond, calls = []) => async (url, init) => {
  let body = {};
  try { body = JSON.parse(String(init?.body ?? '{}')); } catch { /* leave empty */ }
  calls.push({ url: String(url), body });
  return { ok: true, status: 200, text: async () => JSON.stringify(respond(body, String(url))) };
};

// ------------------------------------------------------------------ batch-23 NA-decisions artifact
// The recorded evidence artifact the six batch-23 rows of this lane cite in their ledger
// `evidence` field (r303): docs/release/evidence/v5-batch23-na-decisions.json — the owner-class
// re-triage record whose entry for the row carries verdict 'artifact' + the reason quoting the
// master sentence.
let naCache = null;
export const naArtifact = () => {
  if (!naCache) naCache = JSON.parse(fs.readFileSync(path.join(ROOT, NA_ARTIFACT), 'utf8'));
  return naCache;
};
export const naDecisionOf = (id) => {
  const artifact = naArtifact();
  const entry = (artifact.decisions ?? []).find((d) => d.key === `${WS}:${id}`);
  if (!entry) throw new Error(`${WS}:${id} missing from ${NA_ARTIFACT}`);
  return { ...entry, artifact };
};
