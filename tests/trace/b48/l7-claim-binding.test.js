// Binds the outcome sentence of a workstream, part by part, to the claims of the V5 final report
// and through them to the tests of the stored run on the integrated result.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkRun, load, RUN } from '../../../scripts/release/final-report.mjs';

const ROOT = process.cwd();
const REV = 'tests/trace/b48/l7-installed-review-journey.test.js';
// [words of the outcome, the claims (by the row they prove) that carry them, further tests]
const OUTCOME = {
  '07': [
    ['connect the existing configured Codex advisor', ['241', '361', '381', '401']],
    ['to the exact master, current candidate,', ['281', '421'], [`${REV}#V5-07:271 the reviewer gets the whole master, the exact diff`]],
    ['actionable findings,', ['421'], [`${REV}#V5-07:301 a finding names the requirement, the observed code, a check and the candidate`]],
    ['and verified primary-agent remediation.', ['241', '421'], [`${REV}#V5-07:327 the follow-up carries the finding, the recorded decision and the new code`]],
  ],
  '09': [
    ['make authentic STOP fence the owned task,', ['241', '401']],
    ['remove false continuation loops,', ['421'], ['tests/trace/b48/l7-installed-stop-journey.test.js#V5-09:147 with no progress the turn is held once, then released']],
    ['and preserve effect-specific permissions through recovery.', ['361', '381']],
  ],
  '10': [
    ['close only when every applicable requirement has authentic current proof', ['361', '401', '421']],
    ['and correctly distinguish implementation, package, registry, and consumer evidence.', ['381']],
  ],
  '11': [
    ['ship an authorized exact UKit v5 package through npm', ['361', '381', '421']],
    ['with a restart-safe predecessor update', ['241', '321'], ['tests/trace/b48/l4-update-journey-c.test.js#V5-11:281 V5-11:294 killed while npm replaces the package']],
    ['and genuine installed-consumer verification.', ['401']],
  ],
  '13': [
    ['consolidate genuinely duplicate managed behavior,', ['301', '381']],
    ['preserve all distinct supported callers and useful coverage,', ['241', '321', '421']],
    ['and reduce verified maintenance or execution cost.', ['341', '361', '401']],
  ],
  '15': [
    ['deliver the authorized UKit outcome through the shortest proven compatible path', ['261', '281', '321', '341', '401', '421']],
    ['and keep unrelated changes, permissions, or workloads outside that scope.', ['241', '361', '381']],
  ],
  '16': [
    ['make real Cargo workflows first-class', ['241', '261']],
    ['and ship verified prebuilt native hot paths', ['341', '361', '381', '421']],
    ['only where end-to-end behavior and performance justify the selected boundary.', ['301', '321', '401']],
  ],
};
const sha16 = (s) => createHash('sha256').update(s.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);
const split = (ref) => { const [file, title] = ref.replace(/^test:/, '').split('#'); return { file, title }; };

/** Everything that keeps the outcome of `ws` from being bound; empty when it is bound. */
function unbound(ws, parts, state, run) {
  const bad = [];
  const sentence = `Your task is to ${parts.map((p) => p[0]).join(' ')}`;
  if (sha16(sentence) !== state.ledger[ws].text) bad.push(`${ws}: not the sentence of the master`);
  const claims = new Map(state.record.claims.filter((c) => c.ws === ws).map((c) => [c.proves, c]));
  const used = new Set(parts.flatMap((p) => p[1]));
  for (const id of claims.keys()) if (!used.has(id)) bad.push(`${ws}:${id}: claim bound to no part of the outcome`);
  const ran = new Map(run.files.map((f) => [f.file, f]));
  for (const [words, ids, more = []] of parts) {
    const refs = [...more];
    for (const id of ids) {
      if (claims.has(id)) refs.push(...claims.get(id).refs); else bad.push(`${ws}:${id}: no such claim`);
    }
    const tests = refs.filter((r) => !r.startsWith('doc:')).map(split);
    if (!tests.length) bad.push(`${ws}: "${words}" has no evidence`);
    for (const { file, title } of tests) {
      const r = ran.get(file);
      if (!r?.passed || r.failed) bad.push(`${ws}: ${file} did not pass on the integrated result`);
      if (!title || !readFileSync(`${ROOT}/${file}`, 'utf8').includes(title)) bad.push(`${ws}: ${file} has no "${title}"`);
    }
  }
  return bad;
}

const state = load(ROOT);
for (const ws of Object.keys(OUTCOME)) {
  const doc = JSON.parse(readFileSync(`${ROOT}/docs/release/v5-trace/V5-${ws}.json`, 'utf8'));
  state.ledger[ws] = { ...state.ledger[ws], text: doc.requirements.find((r) => r.id === '002').textSha };
}
const run = () => JSON.parse(readFileSync(`${ROOT}/${RUN}`, 'utf8'));

describe('the outcome of a workstream is bound to its evidence', () => {
  it('V5-07:442 V5-09:442 V5-10:442 V5-11:442 V5-13:442 V5-15:442 V5-16:442 every part of the outcome and every claim lead to a test that passed on the integrated result', () => {
    expect(checkRun(ROOT, state)).toEqual([]);
    for (const [ws, parts] of Object.entries(OUTCOME)) expect(unbound(ws, parts, state, run()), ws).toEqual([]);
  });

  it('names a changed sentence, a claim without a part, a part without evidence and a test that failed', () => {
    const parts = OUTCOME['10'];
    const r = run();
    const file = split(state.record.claims.find((c) => c.ws === '10' && c.proves === '381').refs[0]).file;
    expect(unbound('10', [['close when most requirements have proof', parts[0][1]], parts[1]], state, r)).toContain('10: not the sentence of the master');
    expect(unbound('10', [parts[0], [parts[1][0], []]], state, r)).toEqual(['10:381: claim bound to no part of the outcome', `10: "${parts[1][0]}" has no evidence`]);
    const failed = { ...r, files: r.files.map((f) => (f.file === file ? { ...f, failed: 1 } : f)) };
    expect(unbound('10', parts, state, failed)).toEqual([`10: ${file} did not pass on the integrated result`]);
  });
});
