// @test-size medium — shared helper module (no tests of its own): the b41 lane-3 row machinery.
// Honest resource profile: constants, byte-guards, fixture writers for per-test temp project
// roots, console capture, and the long-lived evidence-artifact record/read guards. No child
// processes, no sleeps, no network, no real-HOME mutation. All fixture state lives in per-test
// temp directories; evidence artifacts land in the worktree under
// docs/release/evidence/v5-batch41-lane3/ (one JSON per item id, written from REAL recorded
// drive output at run time and refused if any fact is a placeholder).
//
// Batch 41 lane 3 — shared helper (mirrors the tests/trace/b37..b40 lane machinery, adapted to
// the MIXED-LANE convention and the b41 node:test runner; SELF-CONTAINED — no cross-lane imports):
//   - SENTENCES is the single-source table of this lane's 20 master sentences, byte-exact from
//     the b41 master source, keyed by the FULL ITEM ID ('V5-14:NNN' / 'V5-15:NNN') because the
//     lane pools TWO workstreams (V5-14 "Apply recommendations and keep owner decisions simple"
//     + V5-15 "Control scope and prioritize verified developer speed") whose 3-digit id spaces
//     would collide on bare 'NNN' keys — exactly 20 entries;
//   - rowTitle(item, sentence, drive) builds the driving title and THROWS if the passed sentence
//     differs from the SENTENCES entry (the byte-exactness guard);
//   - assertSentence(item, sentence) is the per-row byte-guard: THROWS on any sentence mismatch,
//     THROWS if sha16(SENTENCES[item]) (node:crypto sha256 hex, 16-char slice) differs from the
//     row's textSha in the batch lane-rows file (lane3-rows.json), and THROWS unless the table
//     holds exactly 20 entries matching lane3-rows.json one-for-one.
//
// The real driving entry points this lane drives (pool-plan §"Lane 3 — Recommendation application
// + scope/speed control recorded evidence artifacts — b40 lane-3 continuation (V5-14 + V5-15,
// class=report)"):
//   src/cli/commands/feedback.js (runFeedback — the `ukit feedback` recommendation/interaction
//     lanes: usage policy, canonical manual label capture, --list read path, write-time outcome
//     emit),
//   src/diagnostics/feedbackEvents.js (collectFeedbackEvents — the derived evidence lane over
//     real route-audit + exec-ledger telemetry; evidence artifact
//     .ukit/storage/learning/feedback-events.json),
//   src/diagnostics/laneStats.js (collectLaneStats — the verified developer speed lane rollup),
//   src/core/observability/{emit/config.js,emit/lifecycle.js,evaluation/outcomes.js} (the stage
//     gate, the segment store, the canonical outcome signal),
//   temp-HOME / fixture repos (every drive runs in its own temp project root),
//   docs/release/evidence/v5-batch41-lane3/<item>.json (the long-lived recorded evidence
//     artifacts this lane's class=report gaps name — created from real drive output, never
//     fabricated).
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR_REL = path.join('docs', 'release', 'evidence', 'v5-batch41-lane3');

// The batch lane-rows file (planned ref + textSha per item). Override with B41_LANE3_ROWS for
// relocated batch artifacts; the default is the b41 batch artifacts location.
const ROWS_PATH = process.env.B41_LANE3_ROWS || fileURLToPath(new URL('../rows/b41/lane3-rows.json', import.meta.url));

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');

export const must = (cond, label) => { if (!cond) throw new Error(`b41 lane3 assertion failed: ${label}`); };

// ------------------------------------------------------------------ SENTENCES (single source)
// The 20 lane-3 master sentences, byte-exact. Keyed by the FULL ITEM ID: this lane pools V5-14
// and V5-15, and both workstreams use the same 3-digit id space (259 appears in BOTH), so bare
// 'NNN' keys are ambiguous here.
export const SENTENCES = {
  'V5-14:237': 'Keep enough exact evidence for another authorized session to continue complete four-case acceptance from current state.',
  'V5-14:259': 'Distinguish supported live observation from controlled replay when reporting effective selection follows the actual governing source.',
  'V5-14:287': 'Record A07 with the resulting decision and downstream effect.',
  'V5-14:308': 'Capture owner can select in one simple interaction where supported with a direct reference to the actual observed operation.',
  'V5-14:328': 'Record any genuinely inapplicable case for authentic effect authorization with its actual scope condition.',
  'V5-14:351': 'Record any genuinely inapplicable case for candidate and policy changes with its actual scope condition.',
  'V5-14:374': 'Record any genuinely inapplicable case for permission wait and independent progress with its actual scope condition.',
  'V5-14:411': 'Distinguish supported live observation from controlled replay when reporting observed reduction in routine questions with equivalent outcomes.',
  'V5-14:414': 'Record the expected observation for scope, performance, and evidence before inspecting its output.',
  'V5-14:415': 'Include preserved relevant behavior in the verification of scope, performance, and evidence.',
  'V5-15:226': 'Record external or other-project state only where relevant to a verified boundary.',
  'V5-15:236': 'Identify the canonical evidence producer for final scope and speed audit and keep diagnostic observations linked to that producer.',
  'V5-15:247': 'Record A25 with actual observed inputs and effects.',
  'V5-15:250': 'Keep a missing authentic observation for project and master binding visible with an exact prerequisite rather than recording a pass.',
  'V5-15:259': 'Distinguish supported live observation from controlled replay when reporting exact source and requirement boundaries for actual work.',
  'V5-15:261': '[Verify Eligibility before speed] Prove faster option retains the same legitimate outcomes and controls at the actual support level claimed by this workstream.',
  'V5-15:278': 'Confirm affected dependents are verified before accepting faster option retains the same legitimate outcomes and controls on the integrated result.',
  'V5-15:296': 'Keep a missing authentic observation for narrow implementation and reuse visible with an exact prerequisite rather than recording a pass.',
  'V5-15:368': 'Record the expected observation for authorized alternatives and waits before inspecting its output.',
  'V5-15:388': 'Distinguish supported live observation from controlled replay when reporting appropriate outcome achieved without irrelevant gates.',
};

// The batch lane rows: [{ item, textSha, ref }, ...] — exactly 20 rows matching SENTENCES.
export const LANE_ROWS = (() => {
  let rows;
  try {
    rows = JSON.parse(fs.readFileSync(ROWS_PATH, 'utf8'));
  } catch (err) {
    throw new Error(`b41 lane3: cannot read the batch lane-rows file ${ROWS_PATH}: ${err?.message ?? err}`);
  }
  if (!Array.isArray(rows) || rows.length !== 20) throw new Error(`b41 lane3: ${ROWS_PATH} must hold exactly 20 rows, got ${Array.isArray(rows) ? rows.length : typeof rows}`);
  return rows;
})();

export const wsOf = (fullId) => {
  const m = /^((?:V5-\d+|UVE(?:-P2)?|G22)):(\d+)$/.exec(String(fullId));
  if (!m) throw new Error(`b41 lane3 row key ${fullId} is not a full item id ('V5-XX:NNN')`);
  return m[1];
};
export const idOf = (fullId) => {
  const m = /^.+:(\d+)$/.exec(String(fullId));
  if (!m) throw new Error(`b41 lane3 row key ${fullId} is not a full item id ('V5-XX:NNN')`);
  return m[1];
};

// The it() title contract: byte-contains the `[V5-XX:NNN]` item id prefix AND the exact master
// sentence in quotes. THROWS if the passed sentence differs from the SENTENCES entry — the
// byte-exactness guard.
export const rowTitle = (fullId, sentence, drive = '') => {
  const registered = SENTENCES[fullId];
  if (!registered) throw new Error(`rowTitle: no SENTENCES entry for ${fullId} (keys are FULL item ids)`);
  if (sentence !== registered) throw new Error(`rowTitle sentence for ${fullId} differs from the SENTENCES entry (byte-exactness guard)`);
  return `[${fullId}] "${registered}"${drive ? ` — ${drive}` : ''}`;
};

// Per-row byte-guard (the closure bar for this lane): sentence byte-identity against the
// SENTENCES table, sha16 identity against lane3-rows.json's textSha, and the 20/20 table shape.
// Called FIRST in every driving test.
export const assertSentence = (fullId, sentence) => {
  const ids = new Set(LANE_ROWS.map((r) => r.item));
  if (ids.size !== 20) throw new Error(`lane3-rows.json must hold 20 distinct item ids, got ${ids.size}`);
  const keys = Object.keys(SENTENCES);
  if (keys.length !== 20) throw new Error(`SENTENCES must hold exactly 20 entries, got ${keys.length}`);
  for (const k of keys) if (!ids.has(k)) throw new Error(`SENTENCES key ${k} has no lane3-rows.json row`);
  for (const id of ids) if (!SENTENCES[id]) throw new Error(`lane3-rows.json row ${id} has no SENTENCES entry`);
  const registered = SENTENCES[fullId];
  if (!registered) throw new Error(`assertSentence: no SENTENCES entry for ${fullId} (keys are FULL item ids 'V5-XX:NNN')`);
  if (sentence !== registered) throw new Error(`assertSentence: sentence for ${fullId} differs from the SENTENCES entry (byte-exactness guard)`);
  const row = LANE_ROWS.find((r) => r.item === fullId);
  const got = sha16(registered);
  if (got !== row.textSha) throw new Error(`${fullId} sha16(SENTENCES entry) ${got} !== lane3-rows.json textSha ${row.textSha}`);
  return registered;
};

// ------------------------------------------------------------------ entry-point contract
export const FEEDBACK_CMD_ENTRY = 'src/cli/commands/feedback.js';
export const FEEDBACK_EVENTS_ENTRY = 'src/diagnostics/feedbackEvents.js';
export const LANE_STATS_ENTRY = 'src/diagnostics/laneStats.js';
export const LEDGER_FILES_ENTRY = 'src/diagnostics/ledgerFiles.js';
export const EMIT_CONFIG_ENTRY = 'src/core/observability/emit/config.js';
export const EMIT_LIFECYCLE_ENTRY = 'src/core/observability/emit/lifecycle.js';
export const OUTCOMES_ENTRY = 'src/core/observability/evaluation/outcomes.js';

// The lane's real entry points exist (missing surface → the lane cannot drive it, fail loudly).
export const expectEntryPoints = () => {
  const rels = [
    FEEDBACK_CMD_ENTRY, FEEDBACK_EVENTS_ENTRY, LANE_STATS_ENTRY, LEDGER_FILES_ENTRY,
    EMIT_CONFIG_ENTRY, EMIT_LIFECYCLE_ENTRY, OUTCOMES_ENTRY,
    TRACE_DIR, `${TRACE_DIR}/V5-14.json`, `${TRACE_DIR}/V5-15.json`,
    'docs/release/evidence',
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

// ------------------------------------------------------------------ temp roots
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    track: (d) => { dirs.push(d); },
    teardown: () => { while (dirs.length) { try { fs.rmSync(dirs.pop(), { recursive: true, force: true }); } catch { /* gone */ } } },
  };
};

// ------------------------------------------------------------------ fixture seeding (real files)
// Route audit (the recommendation lane's on-disk record; feedbackEvents reads entries newest-first).
export const seedAudit = (proj, entries) => {
  const dir = path.join(proj, '.ukit', 'storage', 'cache');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'route-audit.json'), JSON.stringify({ entries }, null, 2));
  return path.join(dir, 'route-audit.json');
};

// Exec ledger rows (the requirement side of the requestKey join; ledgerFiles globs *.json).
export const seedLedger = (proj, name, doc) => {
  const dir = path.join(proj, '.ukit', 'storage', 'cache', 'exec-ledger');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), JSON.stringify(doc, null, 2));
  return path.join(dir, name);
};

// Stored runtime config (the owner policy surface the gates read back).
export const seedConfig = (proj, config) => {
  const dir = path.join(proj, '.ukit', 'storage');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config, null, 2));
  return path.join(dir, 'config.json');
};

export const manualFileOf = (proj) => path.join(proj, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
export const artifactFileOf = (proj) => path.join(proj, '.ukit', 'storage', 'learning', 'feedback-events.json');

// Canonical manual rows (the owner's own record — the canonical state this lane defends).
export const readManual = (proj) => {
  try {
    return fs.readFileSync(manualFileOf(proj), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
};

// Derived evidence artifact as the real collector wrote it (tmp+rename, JSON).
export const readArtifact = (proj) => {
  try {
    return JSON.parse(fs.readFileSync(artifactFileOf(proj), 'utf8'));
  } catch {
    return null;
  }
};

// Emitted outcome.observed segment records (the write-time emit seam's flushed side effect).
export const readOutcomes = (proj, segmentsRootFn) => {
  const out = [];
  const visit = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) visit(p);
      else if (e.name.endsWith('.jsonl')) {
        for (const line of fs.readFileSync(p, 'utf8').split('\n').filter(Boolean)) {
          try { const rec = JSON.parse(line); if (rec && rec.semantic_name === 'outcome.observed') out.push(rec); } catch { /* torn line */ }
        }
      }
    }
  };
  visit(segmentsRootFn(proj));
  return out;
};

// ------------------------------------------------------------------ drive harnesses
// runFeedback signals errors through process.exitCode (never throws); bracket every call.
export const callFeedback = async (runFeedback, proj, argv, config) => {
  const saved = process.exitCode;
  process.exitCode = 0;
  try {
    await runFeedback({ projectRoot: proj, argv, config });
  } finally {
    const code = process.exitCode;
    process.exitCode = saved;
    return { exitCode: code, ok: code === 0 };
  }
};

// Capture console.log/console.error around a drive — the recorded usage/help/diagnostic output
// IS the recorded evidence for the policy rows. Output capture only; nothing under test is mocked.
export const captureConsole = async (fn) => {
  const out = [];
  const err = [];
  const origLog = console.log;
  const origErr = console.error;
  console.log = (...a) => out.push(a.map(String).join(' '));
  console.error = (...a) => err.push(a.map(String).join(' '));
  let result;
  try {
    result = await fn();
  } finally {
    console.log = origLog;
    console.error = origErr;
  }
  return { out, err, result };
};

// Fixed audit entry factory (explicit requirement/scope references the rows assert are retained).
export const auditEntry = (over = {}) => ({
  ts: 1763613600000,
  requestKey: 'rk-lane3-default',
  routeFingerprint: 'fp-lane3-default',
  targetFile: 'src/lane3-fixture.js',
  taskType: 'feature',
  executionMode: 'ask',
  ...over,
});

// ------------------------------------------------------------------ long-lived evidence artifacts
// The class=report gap this lane closes is "no recorded evidence artifact": each driving test
// CREATES the artifact the gap names under docs/release/evidence/v5-batch41-lane3/ with REAL
// recorded content from its drive, then asserts the persisted file exists, parses, and satisfies
// the sentence's clauses. recordEvidence refuses placeholder facts (UNKNOWN/UNRECORDED/PLACEHOLDER/
// TBD/TODO), a missing item identity, a missing real timestamp, or an unnamed surface — a record
// that cannot show where its facts came from is not evidence.
export const evidencePathOf = (fullId) => evidenceOut(path.join(ROOT, EVIDENCE_DIR_REL, `${wsOf(fullId)}-${idOf(fullId)}.json`));

export const recordEvidence = (fullId, doc) => {
  if (!doc || typeof doc !== 'object') throw new Error(`evidence record for ${fullId} must be an object`);
  if (doc.item !== fullId) throw new Error(`evidence record for ${fullId} must carry item === '${fullId}'`);
  if (typeof doc.recordedAt !== 'string' || Number.isNaN(Date.parse(doc.recordedAt))) throw new Error(`evidence record for ${fullId} needs a real recordedAt ISO timestamp`);
  if (typeof doc.surface !== 'string' || doc.surface.length < 8) throw new Error(`evidence record for ${fullId} must name the real driven surface`);
  const enriched = { item: fullId, workstream: wsOf(fullId), sentence: SENTENCES[fullId], ...doc };
  const text = JSON.stringify(enriched);
  const placeholder = /UNKNOWN|UNRECORDED|PLACEHOLDER|TBD|TODO/.exec(text);
  if (placeholder) throw new Error(`evidence record for ${fullId} carries a placeholder instead of a recorded fact: ${placeholder[0]}`);
  const p = evidencePathOf(fullId);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, `${JSON.stringify(enriched, null, 2)}\n`);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
};

export const readEvidence = (fullId) => {
  const p = evidencePathOf(fullId);
  if (!fs.existsSync(p)) throw new Error(`long-lived evidence artifact missing: ${path.relative(ROOT, p)} (run the driving test for ${fullId})`);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
};
