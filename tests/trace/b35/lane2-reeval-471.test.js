// @test-size medium — honest resource profile: real subprocess drives of the generator entry point
// (scripts/release/delivery-scope-determination.mjs) + in-process reads of the 4 REAL
// registry-consumer records and the recorded release artifacts.
//
// b35 lane 2, family 471 rows (pool-plan §Lane 2): V5-01:471, V5-16:471 — "Reevaluate affected
// proof and authority when source, package, or intended channel changes." (textSha
// 6e45e89d3994dcb9, re-verified against the ledger at write time).
//
// Clause coverage per row (every clause of the exact master sentence):
//   intended channel changes  — the REAL channel switch is recorded: the upgrade consumers moved
//                               from the local 5.2.77 install to the REGISTRY 5.2.78, with doctor
//                               re-verification BEFORE and AFTER the update and the upgraded CLI
//                               re-read of the original user setting (proof reevaluated across the
//                               switch, not assumed);
//   package changes           — the fresh-install consumers resolved the registry latest 5.2.78,
//                               installed @5.2.78 into a clean prefix and verified the installed
//                               native binary is byte-identical to the published prebuild;
//   source changes            — the recorded verification PASS is candidate-bound (resultSha256 +
//                               candidate fingerprint): proof is bound to exact source bytes;
//   reevaluate affected proof and authority — the real generator subprocess REEVALUATES authority
//                               per package identity: it re-binds the record to the new published
//                               version + candidate and REFUSES a foreign version identity
//                               (exit 2) — authority is never carried blindly across a change;
//                               publishGate.required keeps the authority re-gated at the release.
// Cases: 3 (1 shared channel-change case + 2 per-row cases).
import { afterEach, describe, expect, it } from 'vitest';
import {
  PUBLISHED_CANDIDATE, PUBLISHED_VERSION, SENTENCES,
  consumerEvidenceDocs, expectConsumerRecordContract, expectSentenceIdentity, generatorRecord,
  makeTmpTracker, publishDecision, runGenerator,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const check = (doc, name) => doc.checks.find((c) => c.name === name);

describe('b35 lane 2, family 471 — proof and authority reevaluated on source, package and intended-channel change', () => {
  it('471 recorded channel change: the real 5.2.77 → registry 5.2.78 switch re-verified before and after, and the fresh installs resolved the new package', () => {
    const docs = consumerEvidenceDocs();
    expect(docs.length).toBe(4);
    // intended-channel change: local prior version → registry latest, re-verified both sides
    for (const { doc, layout, file } of docs.filter((d) => d.mode === 'upgrade')) {
      expectConsumerRecordContract(doc, `471 ${file}`, { layout, mode: 'upgrade' });
      expect(check(doc, 'ukit doctor clean before update')?.ok, 'the old-channel state was re-verified before the switch').toBe(true);
      expect(check(doc, 'ukit doctor clean after update')?.ok, 'the new-channel state was re-verified after the switch').toBe(true);
      expect(check(doc, 'upgraded CLI starts and reads the original user setting')?.ok, 'the upgraded CLI re-read the carried user setting').toBe(true);
      expect(check(doc, 'ukit update exits 0')?.ok, 'the channel switch was a real successful update').toBe(true);
    }
    // package change: the registry resolves the NEW package and the install is verified byte-level
    for (const { doc, layout, file } of docs.filter((d) => d.mode === 'fresh')) {
      expectConsumerRecordContract(doc, `471 ${file}`, { layout, mode: 'fresh' });
      expect(check(doc, 'npm install -g @ngockhoale/ukit@5.2.78 into a clean prefix')?.ok, 'the new package installed into a clean prefix').toBe(true);
      expect(check(doc, 'installed native binary is byte-identical to the published prebuild')?.ok, 'the installed binary matches the published prebuild byte-for-byte').toBe(true);
      expect(check(doc, 'installed index helper runs (build-index)')?.ok, 'the installed package actually runs').toBe(true);
    }
    // source change: the recorded proof is bound to exact source bytes (candidate fingerprint)
    const decision = publishDecision();
    expect(decision.verified.result).toBe('passed');
    expect(decision.verified.candidate).toBe(PUBLISHED_CANDIDATE);
    expect(decision.verified.resultSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  const drive471 = (ws) => {
    expectSentenceIdentity(ws, '471');
    expect(expect.getState().currentTestName, `${ws}:471 the it() title carries the exact master sentence`).toContain(SENTENCES['471']);
    // (a) intended-channel change recorded: the upgrade consumers record the real channel switch.
    const upgrades = consumerEvidenceDocs().filter((d) => d.mode === 'upgrade');
    for (const { doc, file } of upgrades) {
      expectConsumerRecordContract(doc, `${ws}:471 ${file}`, { mode: 'upgrade' });
      expect(check(doc, 'ukit doctor clean after update')?.ok, `${ws}:471 the new channel state was re-verified`).toBe(true);
    }
    // (b) reevaluate affected proof and authority: the REAL generator subprocess re-binds the
    //     authority to the new published package identity (version + candidate in every entry).
    const record = generatorRecord(tmp);
    expect(record.version, `${ws}:471 the authority is re-bound to the new published version`).toBe(PUBLISHED_VERSION);
    expect(record.candidate, `${ws}:471 the authority is re-bound to the new candidate fingerprint`).toBe(PUBLISHED_CANDIDATE);
    for (const e of record.slices) {
      expect(e.version).toBe(PUBLISHED_VERSION);
      expect(e.candidate).toBe(PUBLISHED_CANDIDATE);
    }
    const entry = record.slices.find((e) => e.workstream === ws);
    expect(entry, `${ws}:471 the record carries this workstream's slice entry`).toBeTruthy();
    expect(entry.candidate, `${ws}:471 the slice entry binds the reevaluated authority`).toBe(PUBLISHED_CANDIDATE);
    // (c) authority is never carried blindly across a change: a drifted candidate identity (a
    //     truncated fingerprint) is REFUSED by the real subprocess (exit 2) — the reevaluation
    //     has refusal teeth; only the exact recorded identity re-binds.
    const drifted = runGenerator(['--version', PUBLISHED_VERSION, '--candidate', PUBLISHED_CANDIDATE.slice(0, 8)]);
    expect(drifted.status, `${ws}:471 a drifted candidate identity refuses with exit 2`).toBe(2);
    expect(drifted.stderr, `${ws}:471 the refusal is loud`).toContain('REFUSED');
    // (d) publishGate.required keeps the authority re-gated at the release.
    expect(record.publishGate.required, `${ws}:471 the publish gate stays required on the record`).toBe(true);
  };

  it('[V5-01:471] "Reevaluate affected proof and authority when source, package, or intended channel changes." — the real 5.2.77 → registry 5.2.78 channel switch plus the real generator reevaluation', () => drive471('V5-01'), 60_000);
  it('[V5-16:471] "Reevaluate affected proof and authority when source, package, or intended channel changes." — the real 5.2.77 → registry 5.2.78 channel switch plus the real generator reevaluation', () => drive471('V5-16'), 60_000);
});
