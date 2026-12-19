// @test-size medium — honest resource profile: real subprocess drives of the generator entry point
// (scripts/release/delivery-scope-determination.mjs, including the destination-state repeat
// refusal) + in-process reads of the recorded consumer evidence and the audited batch-34 doc.
//
// b35 lane 2, V5-16 release-state singles (pool-plan §Lane 2):
//   V5-16:452 — "Reconcile uncertain operations with actual host or destination state before
//                repeating their effects." (textSha e04aff6265cbe02d)
//   V5-16:450 — "Keep proof from independent unaffected work where repository applicability rules
//                permit reuse." (textSha a5c7bc68b5063ec9)
// Both re-verified against docs/release/v5-trace/V5-16.json at write time.
//
// 452 clause coverage:
//   actual host or destination state — the recorded consumers consulted the ACTUAL registry state
//                                      before acting ("registry has a published version older than
//                                      latest": 5.2.77 -> 5.2.78) and the repeat update reconciled
//                                      the destination ("second update changes no managed project
//                                      file", "no stale managed file left by update");
//   before repeating their effects   — driven LIVE through the real generator: a repeat run into
//                                      the same --out destination is REFUSED (output file exists —
//                                      the destination state is consulted before repeating), and a
//                                      conscious overwrite (UKIT_DELIVERY_SCOPE_OVERWRITE=1) is the
//                                      only way to repeat.
//
// 450 clause coverage:
//   keep proof                       — the audited batch-34 closures doc (68 accepted items) and the
//                                      prior-version consumer records stay on disk and revalidate;
//   from independent unaffected work — the reused doc is batch 34's own audited evidence (a
//                                      different batch's work, not this lane's);
//   where repository applicability rules permit reuse — the shipped generator's DEFAULT_EVIDENCE
//                                      selects exactly that doc as the evidence pointer in EVERY
//                                      record entry (the rule-gated reuse mechanism), and the
//                                      reused entries' textShas still match the current ledger
//                                      sentences at reuse time.
// Cases: 3 (1 shared recorded-state case + 2 per-row cases).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_EVIDENCE, FAM_SHA, PUBLISHED_CANDIDATE, ROOT, SENTENCES,
  consumerEvidenceDocs, expectSentenceIdentity, generatorRecord, makeTmpTracker, readRepoJson,
  runGenerator,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

const check = (doc, name) => doc.checks.find((c) => c.name === name);
const B34_CLOSURES = 'docs/release/evidence/v5-batch34-closures.json';

describe('b35 lane 2, V5-16 release-state singles — reconcile against destination state before repeating, and keep reusable independent proof', () => {
  it('452/450 recorded state: the consumers reconciled actual registry state across repeat updates, and the audited batch-34 proof remains reusable and valid', () => {
    // destination truth the consumers reconciled against: the actual registry had 5.2.77 older
    // than latest 5.2.78, and the REPEATED update changed nothing (effects not repeated blindly)
    for (const { doc, file } of consumerEvidenceDocs().filter((d) => d.mode === 'upgrade')) {
      expect(doc.kind, `452 ${file} kind`).toBe('ukit-registry-consumer');
      expect(doc.ok, `452 ${file} ok`).toBe(true);
      expect(doc.latest, `452 ${file} destination state`).toBe('5.2.78');
      expect(check(doc, 'second ukit update exits 0')?.ok, `452 ${file} the repeat reconciled and succeeded`).toBe(true);
      expect(check(doc, 'second update changes no managed project file')?.ok, `452 ${file} the repeat repeated no effects`).toBe(true);
      expect(check(doc, 'no stale managed file left by update')?.ok, `452 ${file} no stale state left`).toBe(true);
    }
    // kept proof: the audited batch-34 closures doc (independent, unaffected workstream evidence)
    const b34 = readRepoJson(B34_CLOSURES);
    expect(b34.kind, '450 the reused doc is a batch-closures record').toBe('ukit-v5-batch-closures');
    expect(b34.batch, '450 the reused proof is from independent unaffected work (batch 34)').toBe('34');
    expect(b34.stats.accepted, '450 the reused doc carries accepted audited items').toBeGreaterThan(0);
    expect(b34.rule, '450 the doc states the repository applicability rule for closure/reuse').toContain('real entry point');
    // the reused proof still applies: a reused 461 entry's textSha still matches the current ledger
    const reused = b34.entries.filter((e) => String(e.item).endsWith(':461'));
    expect(reused.length, '450 the doc carries 461-family proof to reuse').toBeGreaterThan(0);
    for (const e of reused) expect(e.textSha, `450 reused ${e.item} textSha still applies`).toBe(FAM_SHA['461']);
    // prior-version consumer records also stay kept on disk as reusable proof
    const prior = readRepoJson('docs/release/registry-consumer-evidence/local-5.2.77-registry-consumer-darwin-arm64-simple.json');
    expect(prior.kind, '450 the prior-version consumer proof is kept').toBe('ukit-registry-consumer');
    expect(prior.ok, '450 the kept prior proof is still a passing record').toBe(true);
  });

  it('[V5-16:452] "Reconcile uncertain operations with actual host or destination state before repeating their effects." — the real generator refuses a blind repeat into the same destination', () => {
    expectSentenceIdentity('V5-16', '452');
    expect(expect.getState().currentTestName, 'V5-16:452 the it() title carries the exact master sentence').toContain(SENTENCES['452']);
    // (a) actual destination state consulted before acting: the recorded consumers checked the
    //     registry's actual version state before installing ("5.2.77 -> 5.2.78").
    for (const { doc, file } of consumerEvidenceDocs().filter((d) => d.mode === 'upgrade')) {
      expect(check(doc, 'registry has a published version older than latest')?.detail, `V5-16:452 ${file} consulted the actual registry state`).toContain('5.2.77 -> 5.2.78');
    }
    // (b) before repeating their effects — LIVE: the real generator writes its record, then a
    //     blind repeat into the SAME destination is REFUSED (the destination state is read first).
    const out = path.join(tmp('ukit-b35-l2-452-'), 'determination.json');
    const first = runGenerator(['--version', '5.2.78', '--candidate', PUBLISHED_CANDIDATE, '--out', out]);
    expect(first.status, 'the first run writes the destination').toBe(0);
    expect(fs.existsSync(out), 'the destination now holds the first record').toBe(true);
    const blind = runGenerator(['--version', '5.2.78', '--candidate', PUBLISHED_CANDIDATE, '--out', out]);
    expect(blind.status, 'a blind repeat refuses (exit 2)').toBe(2);
    expect(blind.stderr, 'the refusal names the actual destination state').toContain('output file exists');
    // (c) a CONSCIOUS repeat (state acknowledged) is the only repeat that succeeds.
    const aware = runGenerator(['--version', '5.2.78', '--candidate', PUBLISHED_CANDIDATE, '--out', out], { env: { ...process.env, UKIT_DELIVERY_SCOPE_OVERWRITE: '1' } });
    expect(aware.status, 'a state-aware repeat succeeds').toBe(0);
    // (d) the per-slice artifact binds the destination truth: the V5-16 entry carries the recorded
    //     published candidate the consumers actually installed.
    const record = generatorRecord(tmp);
    const entry = record.slices.find((e) => e.workstream === 'V5-16');
    expect(entry, 'V5-16:452 the record carries the V5-16 slice entry').toBeTruthy();
    expect(entry.candidate, 'V5-16:452 the slice entry binds the destination candidate').toBe(PUBLISHED_CANDIDATE);
    expect(record.publishGate.required, 'V5-16:452 the publish gate stays required').toBe(true);
  }, 60_000);

  it('[V5-16:450] "Keep proof from independent unaffected work where repository applicability rules permit reuse." — the shipped generator reuses the audited batch-34 proof by default', () => {
    expectSentenceIdentity('V5-16', '450');
    expect(expect.getState().currentTestName, 'V5-16:450 the it() title carries the exact master sentence').toContain(SENTENCES['450']);
    // (a) where applicability rules permit reuse: the shipped generator's own default selects the
    //     audited batch-34 closures doc as the evidence pointer — the reuse rule is in the product.
    expect(DEFAULT_EVIDENCE, '450 the generator default reuses the audited batch-34 doc').toBe(B34_CLOSURES);
    // (b) keep proof from independent unaffected work: a REAL generator subprocess record reuses
    //     that pointer in EVERY entry, including the V5-16 slice entry.
    const record = generatorRecord(tmp);
    for (const e of record.slices) {
      expect(e.evidence.closure, '450 every record entry keeps the reused independent proof pointer').toBe(B34_CLOSURES);
    }
    const entry = record.slices.find((e) => e.workstream === 'V5-16');
    expect(entry, 'V5-16:450 the record carries the V5-16 slice entry').toBeTruthy();
    expect(entry.evidence.closure, 'V5-16:450 the slice entry keeps the reused proof pointer').toBe(B34_CLOSURES);
    expect(entry.evidence.batch, 'V5-16:450 the reused pointer names its source batch').toBe('b34');
    // (c) the reuse is revalidated at reuse time: the kept doc still exists and its reused 461
    //     proof still matches the current ledger sentences (applicability holds NOW).
    const b34 = readRepoJson(B34_CLOSURES);
    expect(b34.stats.accepted).toBeGreaterThan(0);
    for (const e of b34.entries.filter((x) => String(x.item).endsWith(':461'))) {
      expect(e.textSha, `450 reused ${e.item} still applies`).toBe(FAM_SHA['461']);
    }
    expect(fs.existsSync(path.join(ROOT, B34_CLOSURES)), '450 the kept proof exists in the repo').toBe(true);
    expect(record.publishGate.required, '450 the publish gate stays required on the record').toBe(true);
  }, 60_000);
});
