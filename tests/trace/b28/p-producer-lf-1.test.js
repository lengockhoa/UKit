// @test-size medium
// Lane P LF rows 1-5: for each ledger row the real `ukit mission verify ... --run` in a temp git project stamps
// the CANONICAL producer (engine via detectHost semantics, 12-hex session digest, controller generation) on the
// PERSISTED graph evidence record and on the verify.run journal records, and a diagnostic observation (a failed
// run record) is linked to the same producer. Cases: 5 (one per row; each drives its own row sentence as the AC).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, gitRepo, cliAs, withEnv, events, graph, sessionDigest } from './_p-helpers.js';
import { candidateOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const KEY = 'sess-lf';
const DIGEST = sessionDigest(KEY);
const CMD = 'node -e "process.exit(0)"';

// One full producer case per row: capture the row sentence, hold the controller lease, verify --run (pass),
// then a failing run whose journal record is the diagnostic observation.
async function producerCase(sentence) {
  const root = mkRoot();
  const head = gitRepo(root);
  const A = cliAs(root, KEY);
  await A('capture', sentence);
  expect((await A('controller', 'acquire')).code).toBe(0);
  fs.writeFileSync(path.join(root, 'f.js'), 'const marker = "v1";\n');
  await withEnv({ UKIT_HARNESS: 'omp' }, async () => {
    expect((await A('verify', 'AC-1', 'test', CMD, '--run', '--files', 'f.js')).code).toBe(0);
    // the diagnostic: a failing run is recorded (never evidence) and must keep the same producer link
    expect((await A('verify', 'AC-1', 'test', 'node -e "process.exit(2)"', '--run')).code).toBe(1);
  });
  return { root, head };
}

const assertProducerCase = async ({ root, head }) => {
  const ev = (await graph(root)).state.acs['AC-1'].evidence;
  expect(ev).toHaveLength(1);
  const rec = ev[0];
  expect(rec.producer).toMatchObject({ engine: 'omp', session: DIGEST, generation: 1 });
  expect(rec.producer.session).not.toBe(KEY); // the raw session key is never persisted
  expect(rec.evidenceOwner).toBe(DIGEST);
  expect(rec.candidate.head).toBe(head);
  expect(rec.candidate).toEqual(candidateOf(root));
  expect(rec.env.platform).toBe(process.platform);
  expect(rec.runBound).toMatchObject({ exitCode: 0, via: 'run' });
  expect(rec.status).toBe('passed');
  expect(rec.command).toBe(CMD);
  const runs = events(root, 'verify.run');
  expect(runs).toHaveLength(2);
  expect(runs[0].data).toMatchObject({ command: CMD, status: 'passed', evidenceOwner: DIGEST, env: { platform: process.platform }, candidate: { head }, ownerStop: null, producer: { engine: 'omp', session: DIGEST, generation: 1 } });
  // the failed run is the diagnostic observation and it links to the SAME canonical producer
  expect(runs[1].data).toMatchObject({ status: 'failed', observed: { exitCode: 2 }, ownerStop: null, producer: { engine: 'omp', session: DIGEST, generation: 1 } });
};

describe('canonical evidence producer identified, diagnostics linked (persisted graph + journal)', () => {
  it('[V5-17:175] task recovery across compaction: the producer is stamped on the record and the failed-run diagnostic links to it', async () => {
    const c = await producerCase('Identify the canonical evidence producer for task recovery across compaction and keep diagnostic observations linked to that producer.');
    await assertProducerCase(c);
  });
  it('[V5-19:053] authoritative state and telemetry ownership: the producer is stamped on the record and the failed-run diagnostic links to it', async () => {
    const c = await producerCase('Identify the canonical evidence producer for authoritative state and telemetry ownership and keep diagnostic observations linked to that producer.');
    await assertProducerCase(c);
  });
  it('[V5-17:236] integrated validation and report: the producer is stamped on the record and the failed-run diagnostic links to it', async () => {
    const c = await producerCase('Identify the canonical evidence producer for integrated validation and report and keep diagnostic observations linked to that producer.');
    await assertProducerCase(c);
  });
  it('[V5-14:236] complete four-case acceptance: the producer is stamped on the record and the failed-run diagnostic links to it', async () => {
    const c = await producerCase('Identify the canonical evidence producer for complete four-case acceptance and keep diagnostic observations linked to that producer.');
    await assertProducerCase(c);
  });
  it('[V5-15:053] project and master binding: the producer is stamped on the record and the failed-run diagnostic links to it', async () => {
    const c = await producerCase('Identify the canonical evidence producer for project and master binding and keep diagnostic observations linked to that producer.');
    await assertProducerCase(c);
  });
});
