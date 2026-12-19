// @test-size small
// Shared helpers for the b34 integrated-candidate lane (Lane I: families 031 / 458 / 444).
// Read-only over the committed tree: the ledger rows and the shipped modules. The b34 closure
// bar mirrors tests/trace/b33/i-integrated-helpers.mjs: a row closes ONLY when its cited driving
// test (a) drives a REAL entry point, (b) asserts every clause of the family's exact master
// sentence (identity by ledger textSha), and (c) records a per-row basis (risk, why existing
// checks miss it, file paths, mutation-kill evidence) in the lane rows file. Never loosened to
// hit a count; evidence is never invented.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';

export const sha16 = (s) => createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim(), 'utf8').digest('hex').slice(0, 16);

// The three integrated-candidate family master sentences, sha-verified against the ledger
// textSha of every pooled row (the driving tests assert the equality per row). One sentence per
// family, identical in every workstream master carrying the requirement number.
export const SENTENCES = {
  '031': 'Add focused regression proof where existing checks miss a real risk introduced or repaired by the change.',
  '458': 'Preserve impacted failure, compatibility, platform, migration, and consumer coverage as applicable.',
  '444': 'Test valid prior state and supported installed behavior where the change affects compatibility or startup.',
};

// The batch-34 Lane I pools (machine-verified textSha-exact against the ledger; see
// /Volumes/KHOA_EXTENAL/ukit-release-tmp/b34/b34-pool.json). 23 rows, 3 families.
// 031 = 13 poolable rows (each gets its own focused regression case with mutation-kill proof).
// 458 = 6 poolable + V5-14/V5-15 (unclear-but-pooled; the packaged-entry disjunct is satisfied
//       by a real npm-pack tarball drive, the b33-455 bar).
// 444 = V5-03 (prior audit downgrade: source-level read — cured by a packaged-tarball + fixture
//       drive, not a source read) + V5-15 (unclear-but-pooled, packaged-entry drive).
export const POOLS = {
  '031': ['V5-01', 'V5-03', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-14', 'V5-15', 'V5-17', 'V5-18', 'V5-19'],
  '458': ['V5-03', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-17', 'V5-14', 'V5-15'],
  '444': ['V5-03', 'V5-15'],
};

// The 458 "as applicable" honesty map, asserted per row in the packaged drive: which of the
// sentence's five coverage classes the workstream's change domain actually touches, and which it
// does not (the basis in the lane rows file states the same per row; no row claims all five).
export const COVERAGE_CLASSES_458 = {
  'V5-03': { applies: ['compatibility', 'consumer', 'failure'], notApplicable: ['platform', 'migration'] },
  'V5-07': { applies: ['compatibility', 'consumer', 'failure'], notApplicable: ['platform', 'migration'] },
  'V5-08': { applies: ['compatibility', 'consumer', 'failure'], notApplicable: ['platform', 'migration'] },
  'V5-09': { applies: ['compatibility', 'failure', 'platform'], notApplicable: ['migration', 'consumer'] },
  'V5-10': { applies: ['compatibility', 'consumer', 'failure'], notApplicable: ['platform', 'migration'] },
  'V5-17': { applies: ['consumer', 'failure', 'platform'], notApplicable: ['compatibility', 'migration'] },
  'V5-14': { applies: ['compatibility', 'consumer', 'failure'], notApplicable: ['platform', 'migration'] },
  'V5-15': { applies: ['compatibility', 'failure', 'platform'], notApplicable: ['migration', 'consumer'] },
};

const ledgerCache = new Map();
export const ledgerRow = (ws, id) => {
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = ledgerCache.get(ws).requirements.find((r) => r.id === id);
  expect(req, `ledger row ${ws}:${id} exists in ${TRACE_DIR}/${ws}.json`).toBeTruthy();
  return req;
};

// Sentence identity, asserted per row by every driving test (closure-bar clause: the test asserts
// the family's exact master sentence, identity by the row's ledger textSha).
export const expectSentenceIdentity = (ws, id) => {
  const row = ledgerRow(ws, id);
  expect(sha16(SENTENCES[id]), `${ws}:${id} sha256(master sentence) prefix === ledger textSha`).toBe(row.textSha);
  return row;
};

// Mutation-kill proof (family 031 closure bar): the row's positive asserts are wrapped in a
// body that runs green against the REAL shipped code; kill() then runs the SAME body against an
// in-test broken variant (the pre-repair bug shape named in the basis) and requires the body to
// FAIL there. A case whose negative assert cannot fire proves nothing — this makes the failure
// to fire itself a hard assertion.
export const kill = (what, body) => {
  let fired = false;
  let message = '';
  try {
    body();
  } catch (error) {
    fired = true;
    message = String(error?.message ?? '').split('\n')[0];
  }
  expect(fired, `mutation-kill (${what}): the paired negative assert must fire on the broken variant${message ? ` — it did not (last message: ${message})` : ''}`).toBe(true);
};
