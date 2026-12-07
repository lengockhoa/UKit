#!/usr/bin/env node
// Recall of deterministic-only vs deterministic + (fake) semantic oracle over hidden-dependency fixtures (731).
// Live decide runs only when UKIT_DECISION_BASE_URL is configured; otherwise "live eval not run".
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { suggestAdditionalTests, createContractDecide } from '../../template_project/.claude/ukit/index/uve-semantic.mjs';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/fixtures/uve-semantic');
export const cases = JSON.parse(fs.readFileSync(path.join(dir, 'cases.json'), 'utf8'));
export const universe = JSON.parse(fs.readFileSync(path.join(dir, 'universe.json'), 'utf8'));

// Deterministic-only baseline: static imports cannot see any of these couplings -> selects nothing hidden.
const deterministic = () => [];
// Fake oracle: stands in for the model with perfect knowledge. Measures plumbing, not model quality.
const fakeDecide = (c) => async () => ({ status: 'ok', observedModel: 'fake-oracle',
  suggestions: c.hidden.map((testId) => ({ testId, action: 'add', reason: c.why, symbols: [] })) });

export async function evaluate({ decideFor }) {
  let total = 0; let hit = 0; const per = [];
  for (const c of cases) {
    const r = await suggestAdditionalTests({ change: { ...c.change, evidenceComplete: false }, universe, symbols: c.symbols, decide: decideFor(c), force: true });
    const got = r.added.filter((t) => c.hidden.includes(t)).length;
    total += c.hidden.length; hit += got; per.push({ id: c.id, status: r.status, recovered: got, expected: c.hidden.length });
  }
  return { recall: total ? hit / total : 0, per };
}

async function main() {
  const detHit = cases.reduce((n, c) => n + c.hidden.filter((t) => deterministic(c).includes(t)).length, 0);
  const total = cases.reduce((n, c) => n + c.hidden.length, 0);
  const out = { cases: cases.length, hiddenDeps: total, deterministicOnlyRecall: detHit / total,
    fakeOracleRecall: (await evaluate({ decideFor: fakeDecide })).recall,
    note: 'fake-oracle recall measures plumbing only; it is not evidence of model quality (EXPERIMENTAL).' };
  if (process.env.UKIT_DECISION_BASE_URL) {
    const { requestBatch } = await import('../../template_project/.claude/ukit/index/unic-decision.mjs');
    const live = await evaluate({ decideFor: () => createContractDecide(requestBatch) });
    out.live = { recall: live.recall, per: live.per };
  } else out.live = 'live eval not run';
  console.log(JSON.stringify(out, null, 2));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
