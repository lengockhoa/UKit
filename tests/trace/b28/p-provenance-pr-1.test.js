// @test-size medium
// Lane P PR rows 1-4: evidence records keep DISTINCT source, host and artifact provenance — two real
// `ukit mission verify --run` records for the same AC, produced under different hosts (UKIT_HARNESS omp vs
// claude-code) with different commands, stay two records each carrying its own producer.engine + command
// (source), producer.engine (host) and candidate bound to the real fixture HEAD (artifact). Cases: 4.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, gitRepo, cliAs, withEnv, graph } from './_p-helpers.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const KEY = 'sess-pr';
const REF_A = 'node -e "process.exit(0)"';
const REF_B = 'node --eval "process.exit(0)"';

async function twoProducers(sentence) {
  const root = mkRoot();
  const head = gitRepo(root);
  const A = cliAs(root, KEY);
  await A('capture', sentence);
  fs.writeFileSync(path.join(root, 'f.js'), 'const marker = "v1";\n');
  await withEnv({ UKIT_HARNESS: 'omp' }, async () => {
    expect((await A('verify', 'AC-1', 'test', REF_A, '--run', '--files', 'f.js')).code).toBe(0);
  });
  await withEnv({ UKIT_HARNESS: 'claude-code' }, async () => {
    expect((await A('verify', 'AC-1', 'test', REF_B, '--run', '--files', 'f.js')).code).toBe(0);
  });
  return { root, head };
}

const assertDistinct = async ({ root, head }) => {
  const ev = (await graph(root)).state.acs['AC-1'].evidence;
  expect(ev).toHaveLength(2); // the two records stay distinct, never merged
  expect([ev[0].ref, ev[1].ref]).toEqual([REF_A, REF_B]); // distinct source provenance
  expect([ev[0].producer.engine, ev[1].producer.engine]).toEqual(['omp', 'claude-code']); // distinct host provenance
  expect(ev.every((r) => r.candidate.head === head)).toBe(true); // each record binds the same real fixture HEAD (artifact)
  expect(ev.every((r) => r.env.platform === process.platform)).toBe(true);
  expect(ev.every((r) => /^[0-9a-f]{12}$/.test(r.producer.session))).toBe(true);
  expect(ev[0].producer.session).toBe(ev[1].producer.session); // same owning session, different hosts
};

describe('evidence keeps distinct source, host and artifact provenance (persisted graph)', () => {
  it('[V5-17:069] project identity and supported relocation evidence keeps distinct provenance per record', async () => {
    await assertDistinct(await twoProducers('Retain distinct source, host, or artifact provenance for evidence produced by project identity and supported relocation.'));
  });
  it('[V5-17:100] supersession, source version and owner direction evidence keeps distinct provenance per record', async () => {
    await assertDistinct(await twoProducers('Retain distinct source, host, or artifact provenance for evidence produced by supersession, source version, and owner direction.'));
  });
  it('[V5-03:130] ordinary task classification and guidance evidence keeps distinct provenance per record', async () => {
    await assertDistinct(await twoProducers('Retain distinct source, host, or artifact provenance for evidence produced by ordinary task classification and applicable guidance.'));
  });
  it('[V5-19:191] authentic owner events and gate observations evidence keeps distinct provenance per record', async () => {
    await assertDistinct(await twoProducers('Retain distinct source, host, or artifact provenance for evidence produced by authentic owner events and gate observations.'));
  });
});
