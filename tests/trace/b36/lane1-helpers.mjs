// Batch 36 lane 1 shared helper — telemetry + dispatch-span behaviour pins (V5-19).
//
// Conventions copied from tests/trace/b35/lane1-helpers.mjs (batch 35):
//   - one shared helper module per lane; every row gets its own driving it() whose title
//     byte-contains `[V5-19:<id>]` and the exact master sentence from the batch pool plan
//     (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b36/pool-plan.md, "Lane 1" table);
//   - each test FIRST asserts the ledger row identity: docs/release/v5-trace/V5-19.json row
//     `textSha` equals sha256(master sentence) first 16 hex (raw UTF-8 bytes), then drives the
//     real entry points named in the pool-plan design column — never a synthetic store;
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

// Master sentences exactly as in the batch pool plan lane 1 table (byte-exact, pipe/backtick-free).
export const SENTENCES = {
  '002': 'Your task is to provide accurate low-overhead lifecycle correlation that traces an actual blocker to authoritative job, task, review, permission, or registry state.',
  '041': '[Implement Authoritative state and telemetry ownership] Establish the current implementation and expected effect of existing events, support path, and task state.',
  '042': 'Trace the current installed telemetry and task state owners.',
  '044': 'Locate actual authoritative receipts, policy decisions, and registry observations.',
  '049': 'Use the repository’s real schema and entry points for authoritative state and telemetry ownership where their semantics are sufficient.',
  '052': 'Scope authoritative state and telemetry ownership to the smallest actual code or configuration change that fulfills its acceptance contract.',
  '055': 'Define the real ready condition for authoritative state and telemetry ownership using observable policy, source, and execution state.',
  '068': 'Keep the owner of correlation and compact event schema responsible for canonical state and permit other roles to contribute scoped evidence.',
  '071': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps correlation and compact event schema.',
  '087': 'Record registry and consumer status when applicable without inferring completion.',
  '129': 'Keep the owner of missing data and support truth responsible for canonical state and permit other roles to contribute scoped evidence.',
  '150': 'Keep legitimate custom settings and ownership protections effective along supported local or authorized support output.',
  '160': 'Keep the owner of redaction and access responsible for canonical state and permit other roles to contribute scoped evidence.',
  '162': 'Measure startup cost, write latency, event throughput, and storage.',
  '181': '[Implement STOP, resume, and authorization trace] Establish the current implementation and expected effect of authentic owner events and gate observations.',
  '190': 'Keep the owner of sTOP, resume, and authorization trace responsible for canonical state and permit other roles to contribute scoped evidence.',
  '201': '[Implement Useful diagnostic journey] Establish the current implementation and expected effect of support digest through canonical state owner.',
  '221': '[Implement Integrated telemetry verification] Establish the current implementation and expected effect of final installed package and measured overhead.',
  '223': 'Measure relevant latency, storage, and write overhead in comparable workloads.',
  '235': 'Scope integrated telemetry verification to the smallest actual code or configuration change that fulfills its acceptance contract.',
};

// textSha16 from the pool plan lane 1 table — asserted against the live ledger row below.
export const PLAN_SHA = {
  '002': 'c53cd29c7534a8f4', '041': 'ea7ed709724dde5f', '042': 'fe1aaa3fdb0ad573', '044': '888eaf0190e4fcfd',
  '049': '13264be00b3d5f27', '052': 'a6d17b05ea0f1929', '055': '67b86786f8ee1f03', '068': 'ae727d6a85498b48',
  '071': 'fb3763940032ce8a', '087': 'de1cba1321562530', '129': 'd147d2faa23d24c2', '150': '8fad6e344de723f3',
  '160': '573f9a7a2a30a795', '162': '623a3eb06e327c5c', '181': '8376b721d8c50c0a', '190': 'a0a835a08b9ccbf2',
  '201': '9432fb2eaf1e1419', '221': 'f74e01960af60a27', '223': 'bb271f5079db9c5e', '235': 'e1a2f2ddb3d73323',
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
  if (!row) throw new Error(`[b36 lane1] ${WS} ledger has no row ${id}`);
  return row;
}

/**
 * (a) of every row: the ledger row's textSha equals sha256(master sentence) first 16 hex.
 * Also cross-checks the pool-plan sha so a drift on either side fails loudly, and asserts the
 * it() title carries the id prefix + the exact master sentence (b of every row).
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
  return row;
}

// it() title for one row: `[V5-19:<id>] <exact master sentence> — <drive description>`.
export const title = (id, drive) => `[${WS}:${id}] ${SENTENCES[id]} — ${drive}`;

// ---------------------------------------------------------------- temp roots / homes

const tracked = [];
export function trackDir(d) { tracked.push(d); return d; }
export function mkTmp(tag) { return trackDir(fs.mkdtempSync(path.join(os.tmpdir(), tag))); }
export function mkHome() {
  const home = mkTmp('b36home-');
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

export function readMissionEvents(root, missionId = MID) {
  const f = eventsFileOf(root, missionId);
  return fs.existsSync(f)
    ? fs.readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : [];
}

export function parseJsonl(file) {
  return fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : [];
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

// ---------------------------------------------------------------- child-process drives

// Real CLI drive: `node bin/ukit telemetry <args>` in an isolated HOME (child os.homedir()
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

// Generic node child run (e.g. the hook-telemetry `--finish` CLI, startup-cost samples).
export function runNode(args, { cwd, env = {}, timeout = 60000 } = {}) {
  const r = spawnSync('node', args, {
    cwd, env: { ...process.env, ...env }, encoding: 'utf8', timeout,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}
