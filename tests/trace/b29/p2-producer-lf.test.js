// @test-size medium
// Lane P2 LF rows: for each row the real `ukit mission verify ... --run` in a temp git project — driven with the
// row's OWN sentence as the captured AC — stamps the CANONICAL producer (exactly evidence.mjs producerOf over the
// real session key + held controller generation) on the PERSISTED graph evidence record, and BOTH diagnostic
// observations (the failed run's verify.run journal record and the graph's ac.reject diagnostic for a refused
// record) carry that SAME producer. V5-07:236's pass command also measures the real integrated-review state
// (sol-advisor advisorSummary), V5-18:175's pass + fail commands exercise the real Rust inspector choice
// (native.mjs resolveNativeBackend / runNativeOp with its typed JS-fallback reason). Cases: 2.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, gitRepo, cliAs, withEnv, events, graph, sessionDigest } from '../b28/_p-helpers.js';
import { candidateOf, producerOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const KEY = 'sess-p2lf';
const DIGEST = sessionDigest(KEY);
const ENV = { UKIT_HARNESS: 'omp' };

// Absolute module paths resolved from THIS test file's location (never hardcoded), passed into the verify
// commands as single-quoted shell arguments (the fixture paths contain no single quotes — guarded below).
const NATIVE_MJS = fileURLToPath(new URL('../../../template_project/.claude/ukit/index/lib/native.mjs', import.meta.url));
const ADVISOR_MJS = fileURLToPath(new URL('../../../template_project/.claude/ukit/runtime/sol-advisor.mjs', import.meta.url));
expect(NATIVE_MJS.includes("'")).toBe(false);
expect(ADVISOR_MJS.includes("'")).toBe(false);

// V5-07:236 — the pass command measures the real integrated-review state incl. the elapsed-time surface
// (advisorSummary's calls/lastCall fields) through the real sol-advisor module.
const CMD_REVIEW = `node -e "import('${ADVISOR_MJS}').then(m => { const s = m.advisorSummary({}); if (!Array.isArray(s.openFindings) || !Number.isInteger(s.calls)) process.exit(2); console.log('review-state calls=' + s.calls); })"`;

// V5-18:175 — pass: the real measured Rust inspector choice (native artifact absent -> JS reference with its
// typed reason); fail: a real material failure of the choice (runNativeOp falls back to JS, diagnostic reason,
// exit 2) whose verify.run journal record is the linked diagnostic observation.
const CMD_INSPECTOR = `node -e "import('${NATIVE_MJS}').then(m => { const r = m.resolveNativeBackend({}); if (r.ok) { console.log('inspector-choice native'); } else { console.log('inspector-choice js-fallback reason=' + r.reason); } })"`;
const CMD_INSPECTOR_FAIL = `node -e "import('${NATIVE_MJS}').then(m => m.runNativeOp('discover', {}, { timeoutMs: 5000 })).then(r => { if (r.ok) process.exit(0); console.log('inspector-fallback reason=' + r.reason); process.exit(2); })"`;

async function producerCase(sentence, passCmd, failCmd) {
  const root = mkRoot();
  const head = gitRepo(root);
  const A = cliAs(root, KEY);
  await A('capture', sentence);
  expect((await A('controller', 'acquire')).code).toBe(0);
  fs.writeFileSync(path.join(root, 'f.js'), 'const marker = "p2";\n');
  await withEnv(ENV, async () => {
    expect((await A('verify', 'AC-1', 'test', passCmd, '--run', '--files', 'f.js')).code).toBe(0);
    // diagnostic observation 1: the failed run is recorded in the journal, never as evidence
    expect((await A('verify', 'AC-1', 'test', failCmd, '--run')).code).toBe(1);
    // diagnostic observation 2: a refused evidence record emits the graph's ac.reject diagnostic
    expect((await A('verify', 'AC-1', 'test', 'unknown: not observed in this session', '--run')).code).toBe(1);
  });
  return { root, head, sentence };
}

const assertProducerCase = async ({ root, head, sentence }, domain, passCmd, failCmd) => {
  // the canonical producer the product must identify: producerOf over the real key + held generation
  const canonical = producerOf({ sessionKey: KEY, controllerGeneration: 1, env: ENV });
  expect(canonical).toMatchObject({ engine: 'omp', session: DIGEST, generation: 1 });

  const ev = (await graph(root)).state.acs['AC-1'].evidence;
  expect(ev).toHaveLength(1); // the failed/refused runs never became evidence
  const rec = ev[0];
  expect(rec.producer).toEqual(canonical); // the record names exactly the canonical producer
  expect(rec.producer.session).not.toBe(KEY); // the raw session key is never persisted
  expect(rec.evidenceOwner).toBe(DIGEST);
  expect(rec.candidate).toEqual(candidateOf(root));
  expect(rec.candidate.head).toBe(head);
  expect(rec.runBound).toMatchObject({ exitCode: 0, via: 'run' });
  expect(rec.status).toBe('passed');
  expect(rec.command).toBe(passCmd);
  expect(rec.ref).toBe(passCmd);

  const runs = events(root, 'verify.run');
  expect(runs).toHaveLength(2);
  expect(runs[0].data).toMatchObject({ command: passCmd, status: 'passed', evidenceOwner: DIGEST, producer: canonical });
  // diagnostic observation 1: the failed run keeps the SAME canonical producer
  expect(runs[1].data).toMatchObject({ command: failCmd, status: 'failed', observed: { exitCode: 2 }, producer: canonical, evidenceOwner: DIGEST });
  // the row's own sentence is the AC the runs were driven against
  expect(runs[1].data.expected.map((e) => e.text).join(' ')).toContain(domain);

  // diagnostic observation 2: the graph's ac.reject diagnostic for a refused record links to the same producer
  // (the record the real verify caller builds — kind/ref/producer — aimed at another task, so reject() fires)
  const g = await graph(root);
  const refused = g.recordEvidence('AC-1', { kind: 'test', ref: 'diagnostic ref recorded for another task', taskId: 'T-999', producer: canonical });
  expect(refused).toBe(false);
  const rejEv = g.drainEvents().find((e) => e.kind === 'ac.reject');
  expect(rejEv).toBeTruthy();
  expect(rejEv.data.rejection).toMatchObject({ reason: 'foreign-task', producer: canonical });
};

describe('canonical evidence producer identified, both diagnostic observations linked to it', () => {
  it('[V5-07:236] integrated review and elapsed time: the canonical producer is stamped on the record and the failed-run and rejected-ref diagnostics link to it', async () => {
    const sentence = 'Identify the canonical evidence producer for integrated review and elapsed time and keep diagnostic observations linked to that producer.';
    await assertProducerCase(await producerCase(sentence, CMD_REVIEW, 'node -e "process.exit(2)"'), 'integrated review and elapsed time', CMD_REVIEW, 'node -e "process.exit(2)"');
  });

  it('[V5-18:175] measured Rust inspector choice: the canonical producer is stamped on the record and the failed-run and rejected-ref diagnostics link to it', async () => {
    const sentence = 'Identify the canonical evidence producer for measured Rust inspector choice and keep diagnostic observations linked to that producer.';
    await assertProducerCase(await producerCase(sentence, CMD_INSPECTOR, CMD_INSPECTOR_FAIL), 'measured Rust inspector choice', CMD_INSPECTOR, CMD_INSPECTOR_FAIL);
  });
});
