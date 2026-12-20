// Batch 37 lane 1 shared helper — telemetry remaining pins (V5-19).
//
// Conventions copied from tests/trace/b36/lane1-helpers.mjs (batch 36 lane 1):
//   - one shared helper module per lane; every row gets its own driving it() whose title
//     byte-contains `[V5-19:<id>]` and the exact master sentence from the batch pool plan
//     (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b37/pool-plan.md, "Lane 1" table);
//   - each test FIRST asserts the ledger row identity: docs/release/v5-trace/V5-19.json row
//     `textSha` equals sha256(master sentence) first 16 hex (raw UTF-8 bytes), then drives the
//     real entry points named in the pool-plan design column — never a synthetic store;
//   - partial rows also byte-check the ledger `gap` text against a hard-coded directive
//     fragment (flip-safe: `done` rows are accepted, anything else hard-errors);
//   - temp project roots + isolated HOMEs are tracked and torn down; heavy CLI drives are
//     memoized once per test-file process.
//
// Read-only vs the ledger: this lane only READS docs/release/**; the row status flip is a
// separate later stage run by the orchestrator. These tests never edit docs/**, scripts/** or src/**.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { telemetryDirFor } from '../../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const WS = 'V5-19';

// Master sentences exactly as in the batch 37 pool plan lane 1 table (byte-exact, pipe/backtick-free).
export const SENTENCES = {
  '046': 'Identify a concrete current diagnostic failure before changing collection.',
  '054': 'Keep enough exact evidence for another authorized session to continue authoritative state and telemetry ownership from current state.',
  '099': 'Keep the owner of observable state progression responsible for canonical state and permit other roles to contribute scoped evidence.',
  '188': 'Reuse findings from unchanged evidence when they already establish the real behavior of authentic owner events and gate observations.',
  '192': 'Identify dependencies that must be resolved before authentic owner events and gate observations can safely perform the intended effect.',
  '051': 'Reassess the chosen change for authoritative state and telemetry ownership if it expands affected callers, supported behavior, or owner authority.',
  '112': 'Reassess the chosen change for replay, stale evidence, and no-progress if it expands affected callers, supported behavior, or owner authority.',
  '173': 'Reassess the chosen change for bounded storage and delayed sinks if it expands affected callers, supported behavior, or owner authority.',
  '189': 'Retain explicit requirement and scope references while changing authentic owner events and gate observations.',
  '195': 'Verify which component owns the persistent or externally visible effect along authentic owner events and gate observations.',
  '132': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps missing data and support truth.',
  '155': 'Use a credible measured comparison when selecting a new primitive for supported local or authorized support output.',
  '158': 'Reuse findings from unchanged evidence when they already establish the real behavior of supported local or authorized support output.',
  '200': 'Specify how authentic owner events and gate observations hands off a verified result or precise outstanding prerequisite to the next real caller.',
  '220': 'Retain explicit requirement and scope references while changing support digest through canonical state owner.',
  '094': 'Use a credible measured comparison when selecting a new primitive for admission, routing, job, review, and release observations.',
  '216': 'Use a credible measured comparison when selecting a new primitive for support digest through canonical state owner.',
  '219': 'Reuse findings from unchanged evidence when they already establish the real behavior of support digest through canonical state owner.',
  '227': 'Keep final package evidence tied to verified installed functionality.',
  '229': 'Treat mismatched source identity or candidate scope at final installed package and measured overhead as a condition to reconcile before using the result.',
};

// textSha16 from the batch 37 lane1-rows.json — asserted against the live ledger row below.
export const PLAN_SHA = {
  '046': 'fe1f5da305b6382b', '054': '269138cd676a2825', '099': '52ec7c3713f8ebf3', '188': '7502d35a950a6259',
  '192': '8a72abde3bc05b75', '051': '2f2881d2b7a9e5e3', '112': '397230b27cf32436', '173': '9f11b2e6835040c3',
  '189': 'd85926945a03fd7a', '195': '6fd11f7c2a2cf3b4', '132': '2e42df248def1c96', '155': '1e6968ca8ab97e40',
  '158': '3a842854c5152647', '200': '39ec76bf26a8f9da', '220': 'a716d1eaac1233ef', '094': 'da7bec86d986cdbd',
  '216': '65ac6288c78bf20a', '219': 'd5ba108f59968fa2', '227': 'd42d78da8d81a505', '229': '42f6d8ebe6e3740d',
};

// Exact directive fragment of the live ledger `gap` text per partial row (byte-checked below).
// 046 and 227 have short sentences, so the ledger quotes them in full (no ellipsis); the others
// are truncated by the ledger at its own byte boundary — copied verbatim from docs/release/v5-trace/V5-19.json.
export const GAP = {
  '046': 'Implement directive "Identify a concrete current diagnostic failure before changing collection.": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '054': 'Implement directive "Keep enough exact evidence for another authorized session to continue authoritative state and …": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '099': 'Implement directive "Keep the owner of observable state progression responsible for canonical state and permit othe…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '188': 'Implement directive "Reuse findings from unchanged evidence when they already establish the real behavior of authen…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '192': 'Implement directive "Identify dependencies that must be resolved before authentic owner events and gate observation…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '051': 'Implement directive "Reassess the chosen change for authoritative state and telemetry ownership if it expands affec…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '112': 'Implement directive "Reassess the chosen change for replay, stale evidence, and no-progress if it expands affected …": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '173': 'Implement directive "Reassess the chosen change for bounded storage and delayed sinks if it expands affected caller…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '189': 'Implement directive "Retain explicit requirement and scope references while changing authentic owner events and gat…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '195': 'Implement directive "Verify which component owns the persistent or externally visible effect along authentic owner …": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '132': 'Implement directive "Use actual workflow impact to decide whether extra caching, configuration, or abstraction help…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '155': 'Implement directive "Use a credible measured comparison when selecting a new primitive for supported local or autho…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '158': 'Implement directive "Reuse findings from unchanged evidence when they already establish the real behavior of suppor…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '200': 'Implement directive "Specify how authentic owner events and gate observations hands off a verified result or precis…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '220': 'Implement directive "Retain explicit requirement and scope references while changing support digest through canonic…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '094': 'Implement directive "Use a credible measured comparison when selecting a new primitive for admission, routing, job,…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '216': 'Implement directive "Use a credible measured comparison when selecting a new primitive for support digest through c…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '219': 'Implement directive "Reuse findings from unchanged evidence when they already establish the real behavior of suppor…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '227': 'Implement directive "Keep final package evidence tied to verified installed functionality.": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
  '229': 'Implement directive "Treat mismatched source identity or candidate scope at final installed package and measured ov…": existing v5Telemetry/dispatchSpan/delay tests do not pin this exact behaviour',
};

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

let ledgerCache = null;
function ledger() {
  if (!ledgerCache) ledgerCache = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', `${WS}.json`), 'utf8'));
  return ledgerCache;
}

// Live ledger row for one workstream item (ids are the 3-digit strings inside V5-19.json).
export function ledgerRow(id) {
  const row = ledger().requirements.find((r) => String(r.id) === String(id));
  if (!row) throw new Error(`[b37 lane1] ${WS} ledger has no row ${id}`);
  return row;
}

/**
 * (a) of every row: the ledger row's textSha equals sha256(master sentence) first 16 hex.
 * Also cross-checks the lane-rows sha so a drift on either side fails loudly, and asserts the
 * it() title carries the id prefix + the exact master sentence (b of every row).
 * Flip-safe gap pin (c): a `partial` row must still contain its hard-coded ledger directive
 * fragment; a `done` row is accepted as closed; any other status hard-errors.
 */
export function expectRowIdentity(expect, id, title) {
  const row = ledgerRow(id);
  expect(row.textSha).toBe(sha16(SENTENCES[id]));
  expect(row.textSha).toBe(PLAN_SHA[id]);
  expect(sha16(SENTENCES[id])).toBe(PLAN_SHA[id]);
  if (title !== undefined) {
    expect(title).toContain(`[${WS}:${id}]`);
    expect(title).toContain(SENTENCES[id]);
  }
  if (row.status === 'partial') {
    expect(row.gap, `ledger gap for ${id} must still carry the directive fragment`).toContain(GAP[id]);
  } else if (row.status !== 'done') {
    throw new Error(`[b37 lane1] ${WS}:${id} has unexpected ledger status ${row.status}`);
  }
  return row;
}

// it() title for one row: `[V5-19:<id>] <exact master sentence> — <drive description>`.
export const title = (id, drive) => `[${WS}:${id}] ${SENTENCES[id]} — ${drive}`;

// ---------------------------------------------------------------- temp roots / homes

const tracked = [];
export function trackDir(d) { tracked.push(d); return d; }
export function mkTmp(tag) { return trackDir(fs.mkdtempSync(path.join(os.tmpdir(), tag))); }
export function mkHome() {
  const home = mkTmp('b37home-');
  fs.mkdirSync(path.join(home, 'Documents'), { recursive: true });
  return home;
}
export function teardownSharedDrives() {
  while (tracked.length) {
    try { fs.rmSync(tracked.pop(), { recursive: true, force: true }); } catch { /* already gone */ }
  }
}

// ---------------------------------------------------------------- mission store seeding

export const MID = 'M-1';

// Minimal real mission store: the active.json the runtime itself reads. Every mission API
// (goal.mjs / plan.mjs / journal.mjs) then writes its own canonical files from real events.
export function seedMission(root, sessions = ['s1']) {
  const m = path.join(root, '.ukit', 'storage', 'mission');
  fs.mkdirSync(path.join(m, MID), { recursive: true });
  const map = {};
  for (const s of sessions) map[s] = { missionId: MID };
  fs.writeFileSync(path.join(m, 'active.json'), JSON.stringify({ v: 1, activeMissionId: MID, sessions: map }));
  return m;
}

export const missionDirOf = (root, missionId = MID) => path.join(root, '.ukit', 'storage', 'mission', missionId);
export const eventsFileOf = (root, missionId = MID) => path.join(missionDirOf(root, missionId), 'events.jsonl');

// JSONL readers that mirror the runtime's own tolerant reader (a torn trailing line is skipped,
// never fatal) — goal.mjs readEventsTail and the observability ingest both behave this way.
const readJsonlTolerant = (file) => (fs.existsSync(file)
  ? fs.readFileSync(file, 'utf8').split('\n').map((l) => {
    const s = l.trim();
    if (!s) return null;
    try { return JSON.parse(s); } catch { return null; } // torn/partial line: skipped, as the runtime does
  }).filter(Boolean)
  : []);

export function readMissionEvents(root, missionId = MID) {
  return readJsonlTolerant(eventsFileOf(root, missionId));
}

export function parseJsonl(file) {
  return readJsonlTolerant(file);
}

// Hook-latency telemetry rows for one session, from the canonical owner store.
export const rowsOf = (root, sessionId) => parseJsonl(path.join(telemetryDirFor(root), `${sessionId}.jsonl`));

export function walkFiles(dir, rel = '') {
  let out = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const rp = `${rel}${e.name}`;
    if (e.isDirectory()) out = out.concat(walkFiles(path.join(dir, e.name), `${rp}/`));
    else out.push(rp);
  }
  return out;
}

// Byte snapshot of a whole directory tree: relative path -> sha256. Used to prove that a
// read-only drive really changed nothing (no new files, no rewritten bytes).
export function snapshotHashes(dirs) {
  const snap = {};
  for (const d of dirs) {
    for (const rel of walkFiles(d)) snap[`${d}::${rel}`] = sha256File(path.join(d, rel));
  }
  return snap;
}

// ---------------------------------------------------------------- child-process drives

// Real CLI drive: `node bin/ukit telemetry <args>` in the given HOME (child os.homedir()
// follows $HOME), so support bundles land in the temp home's Documents — never the dev repo's.
export function runUkitTelemetry(args, { root, home, timeout = 60000 } = {}) {
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_DOCUMENTS_DIR: '',
  };
  const r = spawnSync('node', [path.join(ROOT, 'bin', 'ukit'), 'telemetry', ...args], {
    cwd: root, env, encoding: 'utf8', timeout,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// Generic node child run (e.g. a fresh authorized session continuing the mission store).
export function runNode(args, { cwd, env = {}, timeout = 60000 } = {}) {
  const r = spawnSync('node', args, {
    cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// provenance for measured rows: the worktree commit this drive really ran on (read-only git query)
let commitCache = null;
export function worktreeCommit() {
  if (!commitCache) {
    const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 15000 });
    commitCache = r.status === 0 ? String(r.stdout).trim() : 'b37-lane1-worktree-unknown-commit';
  }
  return commitCache;
}
