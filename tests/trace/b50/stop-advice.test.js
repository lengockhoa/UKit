// What the check at the end of a turn asks for: the exact failing command, no needless edit, and a last message that stands alone.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLOSING_MESSAGE, evaluateCompletion } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { install } from './_stop-drive.mjs';

const state = (playbookId) => ({ taskInstanceId: 't', requestKey: 'r', routingContext: { lastExplicitUserPromptText: 'Add a JSON result to bin/total.js.' }, routeSummary: { executionMode: 'local-build', playbookId, executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } } });
const run = (ts, success, command) => ({ ts, kind: 'verification', command, success, taskInstanceId: 't' });
const ask = (playbookId, receipts, more = {}) => evaluateCompletion({ state: state(playbookId), ledger: { taskInstanceId: 't', requestKey: 'r', playbookId, receipts, ...more } });
const fix = (receipts) => ask('bug-fix', receipts, { writeSucceeded: true, writeAttempted: true });

describe('the advice names what is missing', () => {
  it('the re-run names the failing command itself', () => {
    const r = fix([run(1, false, 'node bin/a.js data/bad.json')]);
    expect(r.missingEvidence).toContain('repro-after'); expect(r.reason).toContain('It was: node bin/a.js data/bad.json');
  });
  it('the newest failing run is the one that is named; a very long or multi-line one is not quoted', () => {
    expect(fix([run(1, false, 'node old.js'), run(2, false, 'node new.js')]).reason).toContain('It was: node new.js');
    for (const c of [`node ${'x'.repeat(400)}`, 'node a.js\nnode b.js']) expect(fix([run(1, false, c)]).reason).not.toContain('It was:');
  });
  it('a question to the owner has to carry the finding and the proposal', () => {
    expect(CLOSING_MESSAGE).toContain('repeat in it the finding and the exact proposal');
  });
});

describe('behaviour that is already there', () => {
  const block = { task: 't', fp: 'other' };
  it('the first request for an edit says that no edit is needed when the behaviour exists', () => {
    const r = ask(null, []); expect(r.continue).toBe(true); expect(r.reason).toContain('already there, change nothing');
  });
  it('a passing check after that request ends the turn, reported as not changed and not as complete', () => {
    const r = ask(null, [run(1, true, 'npx vitest run a.test.js')], { lastBlockState: block, verificationSucceeded: true, verificationAttempted: true });
    expect(r).toMatchObject({ continue: false, complete: false, gateRelease: 'already-there' }); expect(r.missingEvidence).toEqual(['write-evidence']);
  });
  it.each([
    ['no request before', [run(1, true, 'npx vitest run a.test.js')], {}],
    ['the check failed', [run(1, false, 'npx vitest run a.test.js')], { lastBlockState: block }],
    ['an edit was attempted', [run(1, true, 'npx vitest run a.test.js')], { lastBlockState: block, writeAttempted: true }],
    ['the request belongs to another task', [run(1, true, 'npx vitest run a.test.js')], { lastBlockState: { task: 'x', fp: 'other' } }],
  ])('%s: not released that way', (_, receipts, more) => { const r = ask(null, receipts, more); expect(r.gateRelease).not.toBe('already-there'); expect(r.continue).toBe(true); });
});

describe('on an installed copy', () => {
  let h; beforeAll(() => { h = install({ 'src/price.js': 'export const a = 1;\n', 'test/a.test.js': "import { test } from 'node:test'; test('a', () => {});\n" }); }, 300_000); afterAll(() => h?.remove());
  it('the mission check asks for a last message that stands alone too', () => {
    const s = h.session('m1'); s.say('Two things please. 1) bin/top.js prints 2. 2) out/summary.csv with one line per number. 3) a in src/price.js becomes 2.');
    s.sh("mkdir -p bin && echo 'console.log(2)' > bin/top.js"); s.sh('node --test');
    const said = s.end('All done.').filter((b) => b.includes('UKit mission continuity')); expect(said.length).toBeGreaterThan(0); for (const b of said) expect(b).toContain(CLOSING_MESSAGE);
  }, 120_000);
});
