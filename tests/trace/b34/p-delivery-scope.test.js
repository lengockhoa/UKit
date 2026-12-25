// @test-size medium — one boundary spawn (the generator CLI); everything else in-process over temp dirs.
// b34 lane P, family 461 ("[Applicable npm delivery] Determine whether this verified slice is still
// part of the open v5 integration task or is the final authorized delivery scope.",
// textSha f8605e2fb4f6ed1a) — the delivery-scope determination mechanism.
//
// SPECIAL (plan §Pool): these rows close on a RECORDED delivery-scope determination per slice TIED
// TO THE PUBLISHED CANDIDATE. The mechanism ships now (scripts/release/
// delivery-scope-determination.mjs); the actual publish happens later in the batch's ship chain.
// Every record carries publishGate.required = true — the closure of a 461 row completes ONLY when
// the batch's real publish supplies the real published version + candidate fingerprint (the
// apply/verify order gates this; the record is regenerated against the published candidate at flip
// time). This driving test runs the generator against a fixture version/fingerprint and asserts the
// record schema, the per-slice entries, the tied-to-candidate fields in EVERY entry, the
// carried-forward default + the owner final flag, and the publish gate.
// Cases: 7 (5 per-workstream rows + 2 generator behavior cases).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ROOT, basis461, expectSentenceIdentity, makeTmpTracker,
} from './p-helpers.mjs';
import {
  buildDeliveryScopeDetermination,
  DEFAULT_EVIDENCE,
  DELIVERY_SCOPE_SCHEMA,
  DRIVING_TEST,
  V5_SLICES,
} from '../../../scripts/release/delivery-scope-determination.mjs';

// Fixture identity: a fixture version/fingerprint (the real publish supplies the real ones later —
// publishGate.required === true is what binds the flip to that publish).
const FIXTURE_VERSION = '9.9.9-fixture';
const FIXTURE_CANDIDATE = 'b34feedfaceb34feedfaceb34feedfaceb34feedfaceb34feedfaceb34feedfa';
const FIXTURE_AT = '2026-12-19T00:00:00.000Z';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const fixtureRecord = (finalSlices = []) =>
  buildDeliveryScopeDetermination({ version: FIXTURE_VERSION, candidate: FIXTURE_CANDIDATE, finalSlices, determinedAt: FIXTURE_AT });

// The tied-to-candidate contract, asserted on EVERY entry of a record.
const expectCandidateBinding = (record, label) => {
  expect(record.slices.length, `${label}: one entry per V5 workstream slice`).toBe(V5_SLICES.length);
  for (const entry of record.slices) {
    expect(entry.version, `${label}: ${entry.workstream} entry carries the published version`).toBe(record.version);
    expect(entry.candidate, `${label}: ${entry.workstream} entry carries the candidate fingerprint`).toBe(record.candidate);
    expect(entry.evidence.closure, `${label}: ${entry.workstream} entry carries the evidence pointer`).toBeTruthy();
    expect(entry.evidence.item, `${label}: ${entry.workstream} entry names its 461 item`).toBe(`${entry.workstream}:461`);
    expect(entry.evidence.drivingTest, `${label}: ${entry.workstream} entry cites the driving test`).toBe(DRIVING_TEST);
  }
};

describe('b34 process-step lane, family 461 — the recorded delivery-scope determination tied to the published candidate', () => {
  it('461 generator: the record schema, the carried-forward default and the publish gate hold for the fixture candidate', () => {
    const record = fixtureRecord();
    expect(record.schema, 'the record declares the delivery-scope schema').toBe(DELIVERY_SCOPE_SCHEMA);
    expect(record.version, 'the record is tied to the (fixture) published version').toBe(FIXTURE_VERSION);
    expect(record.candidate, 'the record is tied to the (fixture) candidate fingerprint').toBe(FIXTURE_CANDIDATE);
    expect(record.integrationTask, 'the determination names the open v5 integration task').toContain('open v5 integration');
    expect(record.publishGate, 'the publish gate is present').toBeTruthy();
    expect(record.publishGate.required, 'publishGate.required is true — a 461 closure completes only on the real publish').toBe(true);
    expect(record.publishGate.note, 'the gate note names the apply/verify order').toContain('apply/verify order');
    expectCandidateBinding(record, 'default record');
    for (const entry of record.slices) {
      expect(entry.determination, `${entry.workstream}: the DEFAULT determination is carried forward into the open v5 integration`).toBe('carried-forward');
      expect(entry.reason, `${entry.workstream}: the carried-forward reason names the open v5 integration task`).toContain('carried forward into the open v5 integration');
    }
    expect(record.counts, 'the counts reflect the default').toEqual({ total: 20, carriedForward: 20, finalDelivery: 0 });
    // the evidence pointer defaults to the batch-34 closures doc
    expect(record.slices[0].evidence.closure, 'the evidence pointer defaults to the batch-34 closures doc').toBe(DEFAULT_EVIDENCE);
  });

  it('461 generator: the owner final flag names the final authorized delivery scope, and invalid input refuses', () => {
    // A ledger copy with one row open again: a final flag is refused (deliveryScope.test.js drives the finished + owner-authorized
    // state). On the real ledger, finished or not, the flag alone is refused too.
    const ledgerDir = path.join(tmp('ukit-b34-p461-ledger-'), 'ledger'); fs.cpSync(path.join(ROOT, 'docs/release/v5-trace'), ledgerDir, { recursive: true });
    const own = path.join(ledgerDir, 'V5-02.json'); const doc = JSON.parse(fs.readFileSync(own, 'utf8')); for (const r of doc.requirements) r.status = r.id === '001' ? 'partial' : r.status === 'na' ? 'na' : 'done'; fs.writeFileSync(own, JSON.stringify(doc));
    expect(() => buildDeliveryScopeDetermination({ version: FIXTURE_VERSION, candidate: FIXTURE_CANDIDATE, finalSlices: ['V5-02'], ledgerDir }), 'a slice with open rows cannot be flagged final').toThrow('V5-02 cannot be final: 1 open row(s), first V5-02:001');
    expect(() => fixtureRecord(['V5-02', 'V5-20']), 'the flag alone is never enough').toThrow(/V5-02 cannot be final: (?:\d+ open row|no recorded owner authorization)/);
    // invalid input refuses — never a silently wrong record
    expect(() => fixtureRecord(['V5-99']), 'unknown slice refuses').toThrow(/unknown workstream slice 'V5-99'/);
    expect(() => buildDeliveryScopeDetermination({ version: 'not-semver', candidate: FIXTURE_CANDIDATE }), 'bad version refuses').toThrow(/--version must be a published semver version/);
    expect(() => buildDeliveryScopeDetermination({ version: FIXTURE_VERSION, candidate: 'nothex' }), 'bad candidate refuses').toThrow(/--candidate must be the candidate fingerprint/);
    // the real CLI entry point drives the same generator (real invocation, fixture out path)
    const out = path.join(tmp('ukit-b34-p461-cli-'), 'determination.json');
    execFileSync('node', [path.join(ROOT, 'scripts/release/delivery-scope-determination.mjs'), '--version', FIXTURE_VERSION, '--candidate', FIXTURE_CANDIDATE, '--out', out], { cwd: ROOT, timeout: 30_000 });
    const cliRecord = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(cliRecord.schema).toBe(DELIVERY_SCOPE_SCHEMA);
    expect(cliRecord.slices.find((e) => e.workstream === 'V5-17').determination, 'the CLI carries an open slice forward').toBe('carried-forward');
    expectCandidateBinding(cliRecord, 'CLI record');
    const refuse = (() => {
      try {
        execFileSync('node', [path.join(ROOT, 'scripts/release/delivery-scope-determination.mjs'), '--version', 'bogus', '--candidate', FIXTURE_CANDIDATE], { cwd: ROOT, timeout: 30_000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
        return null;
      } catch (error) {
        return error;
      }
    })();
    expect(refuse, 'the CLI refuses a bogus version (exit 2)').toBeTruthy();
    expect(refuse.status).toBe(2);
    expect(String(refuse.stderr)).toContain('REFUSED');
  }, 30_000);

  const drive461 = (ws) => {
      expectSentenceIdentity(ws, '461');
      const record = fixtureRecord();
      const entry = record.slices.find((e) => e.workstream === ws);
      expect(entry, `${ws}:461 the record carries this workstream's slice entry`).toBeTruthy();
      // every clause of the exact master sentence:
      // (a) the determination is RECORDED (a machine-checkable record entry, not a prose claim)
      expect(['carried-forward', 'final-delivery'], `${ws}:461 the recorded determination is one of the two scopes`).toContain(entry.determination);
      // (b) the default scope for this batch is carried-forward into the OPEN V5 INTEGRATION TASK
      expect(entry.determination, `${ws}:461 the verified slice is recorded as still part of the open v5 integration task (default, no owner final flag for ${ws})`).toBe('carried-forward');
      expect(entry.reason, `${ws}:461 the recorded reason names the open v5 integration task`).toContain('open v5 integration task');
      // (c) tied to the published candidate: version + fingerprint present IN THIS ENTRY
      expect(entry.version, `${ws}:461 the entry carries the published version`).toBe(FIXTURE_VERSION);
      expect(entry.candidate, `${ws}:461 the entry carries the candidate fingerprint`).toBe(FIXTURE_CANDIDATE);
      // (d) the evidence pointer resolves the record to the audited closure chain
      expect(entry.evidence.closure, `${ws}:461 the entry carries the evidence pointer`).toBe(DEFAULT_EVIDENCE);
      expect(entry.evidence.drivingTest, `${ws}:461 the entry cites the driving test`).toBe(DRIVING_TEST);
      // (e) the publish gate: the closure completes only on the batch's real publish
      expect(record.publishGate.required, `${ws}:461 the publish gate is required on the record`).toBe(true);
      // the pinned per-workstream record states the post-publish gate explicitly
      const basis = basis461(ws);
      expect(basis.includes(`${ws}:461 dated record (recorded 2026-12-19)`), `${ws}:461 the record is dated`).toBe(true);
      expect(basis, `${ws}:461 the record states the publish gate`).toContain('completes ONLY when the batch\'s real publish supplies the real published version + candidate fingerprint');
      expect(basis, `${ws}:461 the record states the apply/verify order gate`).toContain('apply/verify order gates this');
      expect(basis, `${ws}:461 the record cites the generator`).toContain('scripts/release/delivery-scope-determination.mjs');
  };
  // literal per-row it() titles — the rows-file refs cite them byte-exact
  it('[V5-02:461] the delivery-scope determination for this verified slice is recorded carried-forward into the open v5 integration and tied to the published candidate', () => drive461('V5-02'));
  it('[V5-05:461] the delivery-scope determination for this verified slice is recorded carried-forward into the open v5 integration and tied to the published candidate', () => drive461('V5-05'));
  it('[V5-06:461] the delivery-scope determination for this verified slice is recorded carried-forward into the open v5 integration and tied to the published candidate', () => drive461('V5-06'));
  it('[V5-17:461] the delivery-scope determination for this verified slice is recorded carried-forward into the open v5 integration and tied to the published candidate', () => drive461('V5-17'));
  it('[V5-20:461] the delivery-scope determination for this verified slice is recorded carried-forward into the open v5 integration and tied to the published candidate', () => drive461('V5-20'));
});
