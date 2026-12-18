// @test-size medium
// Lane P LF rows 6-10: same persisted producer proof as p-producer-lf-1 (engine + 12-hex session + generation on
// the graph evidence record, verify.run journal records, failed-run diagnostic linked to the same producer).
// Cases: 5 (one per row; each drives its own row sentence as the AC).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, gitRepo, cliAs, withEnv, events, graph, sessionDigest } from './_p-helpers.js';
import { candidateOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const KEY = 'sess-lf2';
const DIGEST = sessionDigest(KEY);
const CMD = 'node -e "process.exit(0)"';

async function producerCase(sentence) {
  const root = mkRoot();
  const head = gitRepo(root);
  const A = cliAs(root, KEY);
  await A('capture', sentence);
  expect((await A('controller', 'acquire')).code).toBe(0);
  fs.writeFileSync(path.join(root, 'f.js'), 'const marker = "v1";\n');
  await withEnv({ UKIT_HARNESS: 'omp' }, async () => {
    expect((await A('verify', 'AC-1', 'test', CMD, '--run', '--files', 'f.js')).code).toBe(0);
    expect((await A('verify', 'AC-1', 'test', 'node -e "process.exit(2)"', '--run')).code).toBe(1);
  });
  return { root, head };
}

const assertProducerCase = async ({ root, head }) => {
  const ev = (await graph(root)).state.acs['AC-1'].evidence;
  expect(ev).toHaveLength(1);
  const rec = ev[0];
  expect(rec.producer).toMatchObject({ engine: 'omp', session: DIGEST, generation: 1 });
  expect(rec.producer.session).not.toBe(KEY);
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
  expect(runs[1].data).toMatchObject({ status: 'failed', observed: { exitCode: 2 }, ownerStop: null, producer: { engine: 'omp', session: DIGEST, generation: 1 } });
};

describe('canonical evidence producer identified, diagnostics linked (persisted graph + journal)', () => {
  it('[V5-15:114] scope expansion handling: the producer is stamped on the record and the failed-run diagnostic links to it', async () => {
    const c = await producerCase('Identify the canonical evidence producer for scope expansion handling and keep diagnostic observations linked to that producer.');
    await assertProducerCase(c);
  });
  it('[V5-15:175] authorized alternatives and waits: the producer is stamped on the record and the failed-run diagnostic links to it', async () => {
    const c = await producerCase('Identify the canonical evidence producer for authorized alternatives and waits and keep diagnostic observations linked to that producer.');
    await assertProducerCase(c);
  });
  it('[V5-17:053] memory ownership and source: the producer is stamped on the record and the failed-run diagnostic links to it', async () => {
    const c = await producerCase('Identify the canonical evidence producer for memory ownership and source and keep diagnostic observations linked to that producer.');
    await assertProducerCase(c);
  });
  it('[V5-03:114] deterministic and inferred routing: the producer is stamped on the record and the failed-run diagnostic links to it', async () => {
    const c = await producerCase('Identify the canonical evidence producer for deterministic and inferred routing and keep diagnostic observations linked to that producer.');
    await assertProducerCase(c);
  });
  it('[V5-06:236] catalog adoption and outcome measurement: the producer is stamped on the record and the failed-run diagnostic links to it', async () => {
    const c = await producerCase('Identify the canonical evidence producer for catalog adoption and outcome measurement and keep diagnostic observations linked to that producer.');
    await assertProducerCase(c);
  });
});
