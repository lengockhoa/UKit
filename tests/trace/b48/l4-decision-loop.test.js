// V5-03: the accepted intent settles which Playbook drives, and a fix that fails again is counted from real receipts.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { applyRouteDecisionAccept } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { withLedgerFixLoop } from '../../../template_project/.claude/ukit/index/route-task.mjs';
import { isFixLoopEscalationDue } from '../../../template_project/.claude/ukit/index/fix-loop-escalation.mjs';
import { declaredFiles } from '../../../template_project/.claude/ukit/runtime/mission/schedule.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-dec-')); afterAll(() => fs.rmSync(root, { recursive: true, force: true }));
fs.mkdirSync(path.join(root, '.ukit/playbooks'), { recursive: true });
for (const id of ['bug-fix', 'release', 'refactor']) fs.writeFileSync(path.join(root, `.ukit/playbooks/${id}.md`), `# ${id}\n`);
const config = { decisionPlane: { stage: 'canary', accept: { enabled: true, confidenceThreshold: 0.8 } } };
const settle = (value, { candidates = ['bug-fix', 'release'], p = 0.9, over = {} } = {}) => {
  const others = ['mutation', 'delivery', 'review'].filter((k) => k !== value); const s = { intent: { kind: 'mutation' }, playbookId: null, playbookReason: 'ambiguous-route', playbookCandidates: candidates, ...over };
  applyRouteDecisionAccept({ rootDir: root, config, routeSummary: s, promptText: 'x', cachedResult: { status: 'accepted', observedModel: 'stub', answers: [{ decisionKey: 'route.intent-kind.v1', value, validationStatus: 'valid', confidence: p, confidenceSource: 'provider-logprobs', probabilities: { [value]: p, [others[0]]: (1 - p) / 2, [others[1]]: (1 - p) / 2 } }] } }); return s;
};
const run = (success, contentFp, x = {}) => ({ kind: 'verification', command: 'npm test', success, taskInstanceId: 't1', verdict: { contentFp }, ...x });
const count = (...receipts) => withLedgerFixLoop({ fixLoopCount: 0 }, { taskInstanceId: 't1', receipts }).fixLoopCount;

describe('an accepted intent settles the Playbook', () => {
  it('takes the one candidate that fits the accepted kind and names its file', () => {
    expect(settle('delivery')).toMatchObject({ playbookId: 'release', playbookReason: 'accepted-intent', playbookFile: path.join(root, '.ukit/playbooks/release.md'), intent: { kind: 'delivery' } });
    expect(settle('mutation')).toMatchObject({ playbookId: 'bug-fix', playbookReason: 'accepted-intent' });
  });
  it('leaves the choice open when the answer is weak, fits two candidates or fits none', () => {
    for (const s of [settle('delivery', { p: 0.6 }), settle('mutation', { candidates: ['bug-fix', 'refactor'] }), settle('review')]) expect(s).toMatchObject({ playbookId: null, playbookReason: 'ambiguous-route' });
  });
  it('never replaces a Playbook that routing already chose, nor names one that is not installed', () => {
    expect(settle('delivery', { over: { playbookId: 'bug-fix', playbookReason: 'route' } }).playbookId).toBe('bug-fix');
    fs.renameSync(path.join(root, '.ukit/playbooks/release.md'), path.join(root, 'kept.md')); const home = process.env.HOME; process.env.HOME = root;
    try { expect(settle('delivery').playbookId).toBeNull(); } finally { process.env.HOME = home; fs.renameSync(path.join(root, 'kept.md'), path.join(root, '.ukit/playbooks/release.md')); }
  });
});

describe('failed fixes are counted from the receipts of the session', () => {
  it('counts the same check failing again on changed content, not the first repro', () => {
    expect(count(run(false, 'a'))).toBe(0); expect(count(run(false, 'a'), run(false, 'b'))).toBe(1); expect(count(run(false, 'a'), run(false, 'b'), run(false, 'c'))).toBe(2);
  });
  it('ignores a rerun without an edit, another task, another check and an unproven exit', () => {
    expect(count(run(false, 'a'), run(false, 'a'), run(false, 'a'))).toBe(0); expect(count(run(false, 'a'), run(false, 'b', { taskInstanceId: 't0' }))).toBe(0);
    expect(count(run(false, 'a'), run(false, 'b', { command: 'npm run lint' }))).toBe(0); expect(count(run(false, 'a'), run(false, 'b', { exitStatusUnproven: true }))).toBe(0);
  });
  it('starts again after a pass and keeps a larger transcript count', () => {
    expect(count(run(false, 'a'), run(false, 'b'), run(true, 'c'), run(false, 'd'))).toBe(0);
    const hist = { fixLoopCount: 5, priorAttemptCount: 6 }; expect(withLedgerFixLoop(hist, { taskInstanceId: 't1', receipts: [run(false, 'a'), run(false, 'b')] })).toBe(hist); expect(withLedgerFixLoop(hist, null)).toBe(hist);
  });
  it('makes the escalation due at the configured number of failed fixes', () => {
    const due = (...r) => isFixLoopEscalationDue({ historySignals: withLedgerFixLoop({ fixLoopCount: 0 }, { taskInstanceId: 't1', receipts: r }), config: {} });
    expect(due(run(false, 'a'), run(false, 'b'))).toBe(false); expect(due(run(false, 'a'), run(false, 'b'), run(false, 'c'))).toBe(true);
  });
});

describe('a brief that forbids writing claims no file', () => {
  const files = (text) => declaredFiles({}, text);
  it('reads the negation in its own clause only', () => {
    for (const t of ['Read src/pay.js and src/cart.js. Do not edit anything.', "Report on src/pay.js; don't modify it", 'Review src/pay.js. You must not change src/pay.js or fix it.']) expect(files(t), t).toEqual([]);
    expect(files('Do not edit src/cart.js. Fix src/pay.js.')).toEqual(['src/pay.js']);
  });
  it('claims a file that ends a sentence', () => { expect(files('Fix src/pay.js. Then update src/cart.js.')).toEqual(['src/pay.js', 'src/cart.js']); });
  it('still claims the file named as the exception, and an explicit field always counts', () => {
    expect(files('Do not edit anything except src/pay.js')).toEqual(['src/pay.js']); expect(files('Never change files outside src/pay.js')).toEqual(['src/pay.js']);
    expect(declaredFiles({ files: ['src/pay.js'] }, 'Do not edit anything.')).toEqual(['src/pay.js']);
  });
});
