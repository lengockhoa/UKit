// @test-size small
// Owner decision: the mission-continuity gate decides the end of a turn on the CURRENT owner prompt only, refuses at most once per
// owner prompt, and lets a completion gate that already verified the end (strict or light) through. Older prompts' items stay
// recorded (release and close-check still enforce them). Joined orders are not closed by one check.
// Budget: small (14 cases), one temp mission per case, removed in afterEach.
import { afterEach, describe, expect, it } from 'vitest';
import { joinsSeveralOrders } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import { evaluateMissionGate, normalizeEvaluatorStdout } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

afterEach(() => { cleanRoots(); });

const FIX = 'The exported value a in src/a.js is wrong, it must be 2. Fix it and verify.';
const JOINED = 'Two things please. 1) bin/top.js prints 2. 2) out/summary.csv with one line per number. 3) a in src/price.js becomes 2.';
const gate = (c, merged = { decision: null }) => evaluateMissionGate({ merged, projectRoot: c.projectRoot, payload: { session_id: 's1' } });

describe('the end verified by the completion gate is not asked for again', () => {
  it('a strict pass (completeVerified) releases a prompt that splits into several requirements', async () => {
    const c = await setup('s1'); await feed(c, FIX);
    const r = await gate(c, { decision: null, completeVerified: true });
    expect(r.decision).not.toBe('block');
  });
  it('a light check release does the same', async () => {
    const c = await setup('s1'); await feed(c, FIX);
    expect((await gate(c, { decision: null, gateRelease: 'light-verified' })).decision).not.toBe('block');
  });
  it('joined orders in one prompt are not closed by one strict pass', async () => {
    const c = await setup('s1'); await feed(c, JOINED);
    expect((await gate(c, { decision: null, completeVerified: true })).decision).toBe('block');
  });
  it('two single-order requirements in one prompt (a fix and a README update) are joined orders: a strict pass does not close them', async () => {
    const c = await setup('s1'); await feed(c, 'Fix the exported value a in src/a.js so it is 2. Update README.md with the new value.');
    expect((await gate(c, { decision: null, completeVerified: true })).decision).toBe('block');
  });
  it('a Vietnamese check sentence after the order is its check, not a second order', async () => {
    for (const tail of ['Kiểm tra lại.', 'Chạy test.']) {
      const c = await setup('s1'); await feed(c, `Sửa giá trị a trong src/a.js thành 2. ${tail}`);
      expect((await gate(c, { decision: null, completeVerified: true })).decision).not.toBe('block');
    }
  });
  it('a second requirement that starts with a companion word but orders a change is still a second order', async () => {
    for (const second of ['Report the result and update README.md', 'Khi bấm nút xuất, thêm log vào src/b.js']) {
      const c = await setup('s1'); await feed(c, `Fix the exported value a in src/a.js so it is 2. ${second}`);
      expect((await gate(c, { decision: null, completeVerified: true })).decision).toBe('block');
    }
  });
  it('a check sentence naming its own runner or test file is still only a check', async () => {
    for (const tail of ['Run node --test tests/a.test.js.', 'Verify it with node src/a.js.', 'Chạy lại test trong tests/a.test.js.', 'Kiểm tra bằng node src/a.js.']) {
      const c = await setup('s1'); await feed(c, `Fix the exported value a in src/a.js so it is 2. ${tail}`);
      expect((await gate(c, { decision: null, completeVerified: true })).decision).not.toBe('block');
    }
  });
  it('a check naming its runner stops at the clause end: a second clause about another file is still a second order', () => {
    for (const tail of ['Run node src/a.js; src/b.js must export c', 'Kiểm tra bằng node src/a.js, src/b.js phải export c']) {
      expect(joinsSeveralOrders(['Fix a in src/a.js', tail])).toBe(true);
    }
  });
  it('a file-naming "must" clause is a second order; a standing rule like "only touch src/" is not', async () => {
    const c = await setup('s1'); await feed(c, 'Fix src/a.js. src/b.js must export c.');
    expect((await gate(c, { decision: null, completeVerified: true })).decision).toBe('block');
    const d = await setup('s1'); await feed(d, 'Fix src/a.js. Only touch src/.');
    expect((await gate(d, { decision: null, completeVerified: true })).decision).not.toBe('block');
  });
  it('a light-verified release does not close several orders either', async () => {
    const c = await setup('s1'); await feed(c, 'Sửa giá trị a trong src/a.js thành 2 và thêm nút xuất trong src/b.js');
    expect((await gate(c, { decision: null, gateRelease: 'light-verified' })).decision).toBe('block');
  });
  it('an earlier prompt\'s open item keeps its own gate: the release needs every live item to belong to this prompt', async () => {
    const c = await setup('s1'); await feed(c, 'Add a CSV export to the reports page.'); await feed(c, FIX);
    expect((await gate(c, { decision: null, completeVerified: true })).decision).toBe('block');
  });
});

describe('what the gate asks for when nothing verified the end', () => {
  it('only the current prompt\'s requirements are asked for; the earlier one is named as still open, not asked for', async () => {
    const c = await setup('s1'); await feed(c, 'Add a CSV export to the reports page.'); await feed(c, 'Also add pagination to the audit table.');
    const r = await gate(c);
    expect(r.decision).toBe('block'); expect(r.reason).toMatch(/Next: T-2 Also add pagination/); expect(r.reason).toMatch(/Earlier prompts still open and unverified: R-1 Add a CSV export/); expect(r.reason).toMatch(/\(R-2\) lack/);
  });
  it('at most one refusal per owner prompt; a new owner prompt gets its own', async () => {
    const c = await setup('s1'); await feed(c, 'Add a CSV export to the reports page.');
    expect((await gate(c)).decision).toBe('block');
    const second = await gate(c);
    expect(second.decision).not.toBe('block'); expect(second.systemMessage).toContain('already asked once');
    await feed(c, 'Also add pagination to the audit table.');
    expect((await gate(c)).decision).toBe('block');
  });
});

describe('a bare go-on prompt resumes the prompt before it', () => {
  it('the resumed requirements are enforced again and the go-on prompt has its own single refusal', async () => {
    const c = await setup('s1'); await feed(c, 'Sửa giá trị a trong src/a.js thành 2 và thêm nút xuất trong src/b.js');
    expect((await gate(c)).decision).toBe('block');
    expect((await gate(c)).decision).not.toBe('block'); // same prompt: released
    await feed(c, 'tiếp tục');
    const again = await gate(c, { decision: null, completeVerified: true });
    expect(again.decision).toBe('block'); expect(again.reason).toContain('R-');
    expect((await gate(c)).decision).not.toBe('block'); // the go-on prompt's one refusal is spent
  });
});

describe('the evaluator output keeps the strict-pass mark', () => {
  it('completeVerified survives normalisation', () => {
    expect(normalizeEvaluatorStdout('{"completeVerified":true}')).toEqual({ kind: 'complete', completeVerified: true });
  });
});
