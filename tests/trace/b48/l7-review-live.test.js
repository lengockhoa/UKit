// V5-07 the recorded live session: a real `claude -p "/ukit:sol-review …"` with the real configured Codex on a disposable
// project whose first version misses appendix requirement A1 (scripts/e2e/v5-review-journey-installed.mjs --live).
// The record is evidence of one session; these cases read it and re-run the code it left behind. Plan: 4 cases, no fixture.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve('.');
const rec = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l7-review-live.json'), 'utf8'));
const replay = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l7-review-journey-baseline-5.2.83.json'), 'utf8'));
const live = rec.live;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-live-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('live review session', () => {
  it('V5-07:241 the real reviewer was called from the command and stayed an advisor to the primary session', () => {
    expect(rec).toMatchObject({ origin: 'live' });
    expect(replay.origin).toBe('replay');
    expect(live).toMatchObject({ exit: 0, asked: false, tags: '', remote: '', untouched: true, reviewer: { alias: 'unic-sol', cli: expect.stringMatching(/^codex-cli \d/) }, host: expect.stringMatching(/Claude Code/) });
    expect(live.primaryModels.length).toBeGreaterThan(0);
    expect(live.task.bound).toMatch(/^task-/);
    expect(live.task.requirements.some((r) => r.text.includes('EFATAL_Q9'))).toBe(true);
    expect(live.jobs.map((j) => [j.phase, j.status])).toEqual([['plan', 'done'], ['final', 'done']]);
    for (const j of live.jobs) expect(Date.parse(j.endedAt)).toBeGreaterThan(Date.parse(j.startedAt));
  });

  it('V5-07:331 the advice names a check, the primary session applied it, and the source was written only after the review', () => {
    const [f] = live.ledger.plan.findings;
    expect(f).toMatchObject({ blocking: false, raisedOn: 'plan v1', verify: expect.stringContaining('EFATAL_Q9') });
    const step = (re) => live.steps.findIndex((s) => re.test(s.what));
    const plan = step(/sol-review\/plan-/); const test1 = step(/cat > tests\/retry\.test\.mjs/); const fix = step(/src\/retry\.js.*EFATAL_Q9|EFATAL_Q9.*src\/retry\.js/s);
    expect(plan).toBeGreaterThanOrEqual(0); expect(test1).toBeGreaterThan(plan);
    expect(live.steps[step(/"decision":"ACCEPTED"/)].what).toContain(f.id);
    // what the finding asked for: three allowed attempts, and a call count for each of the three cases
    expect(live.tests.match(/retry\(f, 3\)/g)).toHaveLength(3);
    expect([...live.tests.matchAll(/f\.calls, (\d)/g)].map((m) => Number(m[1]))).toEqual([2, 3, 1]);
    expect(fix === -1 || fix > plan).toBe(true);
  });

  it('V5-07:326 the code the session left behind passes its own tests, and those tests fail on the version that misses A1', () => {
    expect(live.before).toEqual({ accept: 1, suite: 0 });
    expect(live.after).toEqual({ accept: 0, suite: 0 });
    fs.mkdirSync(path.join(dir, 'src')); fs.mkdirSync(path.join(dir, 'tests'));
    fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    fs.writeFileSync(path.join(dir, 'tests/retry.test.mjs'), live.tests);
    const { NODE_TEST_CONTEXT: _c, NODE_OPTIONS: _o, ...env } = process.env;
    const run = (src) => { fs.writeFileSync(path.join(dir, 'src/retry.js'), src); try { execFileSync(process.execPath, ['--test', 'tests/retry.test.mjs'], { cwd: dir, stdio: 'pipe', env }); return 0; } catch (e) { return e.status; } };
    expect(run(live.source)).toBe(0);
    const missed = live.source.split('\n').filter((l) => !l.includes('EFATAL_Q9')).join('\n');
    expect(missed).not.toBe(live.source);
    expect(run(missed)).toBe(1);
  });

  it('V5-07:258 the live verdict closed nothing by itself, and the recorded runner is the one the replay used', () => {
    expect(live.final.verdict).toBe('ĐẠT');
    expect(live.close.exit).toBe(1);
    expect(live.close.out).toContain('not-closable (0/7 requirement(s) satisfied)');
    expect(rec.runnerSha256).toBe(replay.runnerSha256);
    expect(rec.runnerSha256).toMatch(/^[0-9a-f]{64}$/);
  });
});
