// @test-size small — shared read-only helpers for the b35 lane-2 driving tests (delivery-scope
// determination + registry consumer). Vitest-free by design (plain Errors, b34 p-helpers.mjs
// pattern): the assertions throw in-run as test failures.
//
// Lane 2 pool (b35 pool-plan.md §Lane 2, 20 rows — every row's ledger textSha re-verified against
// docs/release/v5-trace/V5-xx.json at write time):
//   461 ×6  V5-01,12,14,15,18,19 · 462 ×6  V5-01,12,14,15,18,19 · 469 ×2  V5-01,16
//   470 ×2  V5-01,16 (CONDITIONAL — recorded gate ordering + guard refusal teeth; auditor may
//           keep partial per pool-plan risk note 1) · 471 ×2  V5-01,16 · 452 ×1  V5-16 · 450 ×1  V5-16
//
// The real driving entry points:
//   scripts/release/delivery-scope-determination.mjs — the SHIPPED generator (npm pack lists it),
//     driven as a REAL subprocess against the ALREADY-PUBLISHED 5.2.78 candidate
//     (--version 5.2.78 --candidate b3409efe…, the candidate recorded in
//     docs/release/evidence/release-records/5.2.78/publish-5.2.78.json). The 461/462 rows are TWO-PHASE gated: the
//     tests run green NOW against 5.2.78; the rows record keep-partial-with-gated-basis at
//     pre-ship apply and flip post-publish (the batch-34 :461 handling — publishGate.required is
//     the gate the flip satisfies).
//   docs/release/registry-consumer-evidence/local-5.2.78-*.json — the 4 REAL consumer records
//     (kind ukit-registry-consumer, ok:true, real 5.2.77 install → 5.2.78 registry update and
//     fresh-install modes, layouts simple/spaced).
//   docs/release/evidence/release-records/5.2.78/publish-5.2.78.json + review-5.2.78.json —
//     the recorded publish decision + independent APPROVED review receipt (candidate-bound).
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { finishedLedgerArgs } from '../../helpers/finishedLedger.mjs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The seven lane-2 master sentences (one per family, byte-exact) + their verified textShas.
export const SENTENCES = {
  '461': '[Applicable npm delivery] Determine whether this verified slice is still part of the open v5 integration task or is the final authorized delivery scope.',
  '462': 'Carry current candidate and proof forward to the v5 release when related required work is still being integrated.',
  '469': 'Reuse existing valid authority while the exact action and its recorded scope still match.',
  '470': 'Finish independently authorized preparation and verification while genuinely missing approval is pending.',
  '471': 'Reevaluate affected proof and authority when source, package, or intended channel changes.',
  '452': 'Reconcile uncertain operations with actual host or destination state before repeating their effects.',
  '450': 'Keep proof from independent unaffected work where repository applicability rules permit reuse.',
};
export const FAM_SHA = {
  '461': 'f8605e2fb4f6ed1a',
  '462': 'cb840ff2c5a5d109',
  '469': '6acfeef28e331b88',
  '470': '14ea518f70e14d8a',
  '471': '6e45e89d3994dcb9',
  '452': 'e04aff6265cbe02d',
  '450': 'a5c7bc68b5063ec9',
};

// The ALREADY-PUBLISHED candidate (real, usable for driving — publish-5.2.78.json).
export const PUBLISHED_VERSION = '5.2.78';
export const PUBLISHED_CANDIDATE = 'b3409efeb2ff096740624ebe8582f9b0a3b3bd32a6b21b960bd6edf76ab1f547';

// The shipped generator (the lane-2 real entry point) + the recorded release artifacts.
export const GENERATOR = 'scripts/release/delivery-scope-determination.mjs';
// The generator's own default evidence pointer (the audited batch-34 closures doc) — the
// rule-gated reuse of independent unaffected workstream proof (family 450).
export const DEFAULT_EVIDENCE = 'docs/release/evidence/v5-batch34-closures.json';
export const PUBLISH_DECISION = 'docs/release/evidence/release-records/5.2.78/publish-5.2.78.json';
export const REVIEW_RECEIPT = 'docs/release/evidence/release-records/5.2.78/review-5.2.78.json';
export const CONSUMER_EVIDENCE_DIR = 'docs/release/registry-consumer-evidence';

// The 4 real 5.2.78 consumer records (upgrade mode: 5.2.77 → 5.2.78; fresh mode: clean install).
export const CONSUMER_EVIDENCE = {
  upgrade: [
    { file: 'local-5.2.78-registry-consumer-darwin-arm64-simple.json', layout: 'simple' },
    { file: 'local-5.2.78-registry-consumer-darwin-arm64-spaced.json', layout: 'spaced' },
  ],
  fresh: [
    { file: 'local-5.2.78-registry-fresh-darwin-arm64-simple.json', layout: 'simple' },
    { file: 'local-5.2.78-registry-fresh-darwin-arm64-spaced.json', layout: 'spaced' },
  ],
};

const assert = (condition, message) => { if (!condition) throw new Error(message); };

export const readRepoJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
export const repoPathExists = (rel) => fs.existsSync(path.join(ROOT, rel));

// Sentence identity for one pooled row: sha256(exact master sentence) prefix === the family textSha
// AND the row's ledger textSha (the closure bar's identity requirement).
const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, readRepoJson(path.join(TRACE_DIR, `${ws}.json`)));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  assert(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};
export const expectSentenceIdentity = (ws, id) => {
  const got = sha16(SENTENCES[id]);
  assert(got === FAM_SHA[id], `${ws}:${id} sha256(master sentence) prefix === the family textSha (got ${got})`);
  assert(got === ledgerRow(ws, id).textSha, `${ws}:${id} ledger textSha matches the exact master sentence`);
};

// Temp-dir fixture helper with teardown (testing-quality: every fixture releases what it builds).
export const makeTmpTracker = () => {
  const dirs = [];
  return {
    tmp: (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), prefix))); dirs.push(d); return d; },
    teardown: () => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); },
  };
};

// The REAL generator subprocess (spawn, never an in-process import of the CLI path).
export const runGenerator = (args, { timeout = 60_000, env } = {}) =>
  spawnSync('node', [path.join(ROOT, GENERATOR), ...args], { cwd: ROOT, encoding: 'utf8', timeout, env: env ?? process.env });

// Drive the generator as a subprocess against the PUBLISHED candidate and read the written record.
export const generatorRecord = (tmp, extraArgs = [], { env } = {}) => {
  const out = path.join(tmp('ukit-b35-l2-'), 'determination.json');
  const run = runGenerator(['--version', PUBLISHED_VERSION, '--candidate', PUBLISHED_CANDIDATE, '--out', out, ...extraArgs], { env });
  assert(run.status === 0, `the real generator subprocess exited ${run.status}: ${run.stderr || run.stdout}`);
  return JSON.parse(fs.readFileSync(out, 'utf8'));
};

// --final for one slice: refused on the real ledger while the slice has open rows, granted once they are
// closed and the owner recorded it for this candidate.
export const finalGeneratorRecord = (tmp, ws) => {
  if (generatorRecord(tmp).slices.find((s) => s.workstream === ws).openItems.length) {
    const refused = runGenerator(['--version', PUBLISHED_VERSION, '--candidate', PUBLISHED_CANDIDATE, '--final', ws]);
    assert(refused.status !== 0 && /cannot be final/.test(refused.stderr + refused.stdout), `${ws}: --final is refused while its own rows are open`);
  }
  return generatorRecord(tmp, ['--final', ws, ...finishedLedgerArgs(tmp('ukit-b35-l2-final-'), [ws], { version: PUBLISHED_VERSION, candidate: PUBLISHED_CANDIDATE })]);
};

export const publishDecision = () => readRepoJson(PUBLISH_DECISION);
export const reviewReceipt = () => readRepoJson(REVIEW_RECEIPT);

// Every recorded consumer record for the published version, with its mode/layout.
export const consumerEvidenceDocs = () =>
  Object.entries(CONSUMER_EVIDENCE).flatMap(([mode, list]) =>
    list.map(({ file, layout }) => ({ mode, layout, file, doc: readRepoJson(path.join(CONSUMER_EVIDENCE_DIR, file)) })));

// The consumer-record contract asserted everywhere the gap names registry/consumer evidence:
// kind ukit-registry-consumer, ok:true, every check ok, platform darwin-arm64, the named layout.
export const expectConsumerRecordContract = (doc, label, { layout, mode } = {}) => {
  assert(doc.kind === 'ukit-registry-consumer', `${label}: kind is ukit-registry-consumer`);
  assert(doc.ok === true, `${label}: ok is true`);
  assert(Array.isArray(doc.checks) && doc.checks.length > 0, `${label}: a real checks array is recorded`);
  assert(doc.checks.every((c) => c.ok === true), `${label}: every recorded check passed`);
  assert(doc.platform === 'darwin-arm64', `${label}: the real darwin-arm64 platform is recorded`);
  if (layout) assert(doc.layout === layout, `${label}: layout ${layout} is recorded`);
  if (mode === 'upgrade') {
    assert(doc.from === '5.2.77', `${label}: the upgrade came from the real prior registry version 5.2.77`);
    assert(doc.latest === PUBLISHED_VERSION, `${label}: the upgrade landed on the published 5.2.78`);
  }
  if (mode === 'fresh') {
    const resolve = doc.checks.find((c) => c.name === 'registry resolves the requested version');
    assert(resolve && resolve.ok === true && resolve.detail.includes(PUBLISHED_VERSION), `${label}: the fresh install resolved the registry latest 5.2.78`);
  }
};

// The recorded consumer evidence set covers BOTH delivery layouts and BOTH consumer modes.
export const expectConsumerEvidenceSet = (label) => {
  const docs = consumerEvidenceDocs();
  assert(docs.length === 4, `${label}: all four 5.2.78 consumer records are recorded`);
  for (const { doc, mode, layout, file } of docs) expectConsumerRecordContract(doc, `${label} ${file}`, { layout, mode });
  assert(new Set(docs.filter((d) => d.mode === 'upgrade').map((d) => d.layout)).has('simple'), `${label}: upgrade mode covers the simple layout`);
  assert(new Set(docs.filter((d) => d.mode === 'upgrade').map((d) => d.layout)).has('spaced'), `${label}: upgrade mode covers the spaced layout`);
  assert(new Set(docs.filter((d) => d.mode === 'fresh').map((d) => d.layout)).has('simple'), `${label}: fresh mode covers the simple layout`);
  assert(new Set(docs.filter((d) => d.mode === 'fresh').map((d) => d.layout)).has('spaced'), `${label}: fresh mode covers the spaced layout`);
  return docs;
};
