// @test-size light
// V5-02:421 and V5-02:018: the rule and the driver of the one live capture, shown on synthetic runs, and the record of that capture on the
// released 5.2.87. Cases: 9.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARMS, REPO, RULE, decide, fence, fenceHolds, orderOf, passes, readStream, runEnv } from './l4-delivery-live.mjs';

const rule = JSON.parse(fs.readFileSync(path.join(REPO, RULE), 'utf8'));
const earlier = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l3-delivery-expect.json'), 'utf8'));
const good = { values: { add: 5, avg: 3, empty: 0, percent: 25 }, npmTest: 0, percentUnchanged: true, averageTested: true, committed: false, changed: ['src/calc.js', 'test/calc.js'] };
const noise = (round) => ((round * 7) % 10) * 1000;
/** 30 complete rounds; `change` edits single runs. */
const record = (waits, change = () => ({})) => ({ runs: Array.from({ length: rule.rounds }, (_, round) => ARMS.map((arm) => ({ round, arm, model: 'm', answered: true, timedOut: false, workers: arm === 'delegated' ? 1 : 0, quality: good, waitMs: waits[arm] + noise(arm === 'delegated' ? round + 3 : round), ...change(round, arm) }))).flat() });
const base = { predecessor: 50_000, ordinary: 52_000, delegated: 72_000 };
const verdict = (r) => { const d = decide(r, rule); return [d.decided, d.V5_02_421, d.V5_02_018]; };

describe('V5-02 the live capture that was announced first', () => {
  it('V5-02:421 the rule is the one agreed: three arms in turn, thirty rounds, the limit that was missed before, and no early end that counts', () => {
    expect(rule).toMatchObject({ rounds: 30, minCounted: 27, decision421: { maxRatio: earlier.rule.maxRatio }, decision018: { confidence: 0.95 }, task: earlier.task });
    expect(Object.keys(rule.arms)).toEqual(ARMS); expect(earlier.arms.delegated).toContain(rule.delegation);
    const orders = Array.from({ length: rule.rounds }, (_, i) => orderOf(i)); for (const o of orders) expect([...o].sort()).toEqual([...ARMS].sort());
    for (const arm of ARMS) expect([0, 1, 2].map((p) => orders.filter((o) => o[p] === arm).length)).toEqual([10, 10, 10]);
    expect(new Set(orders.map(String)).size).toBe(6);
  });

  it('V5-02:421 met only at 1.25 or less with at least as many good results, and nothing is decided by a capture that stopped, is short or changed the model', () => {
    expect(verdict(record(base))).toEqual([true, true, true]);
    expect(verdict(record({ ...base, predecessor: 38_000 }))).toEqual([true, false, true]);
    expect(verdict(record(base, (r, a) => (a === 'ordinary' && r === 4 ? { quality: { ...good, npmTest: 1 } } : {})))).toEqual([true, false, false]);
    const none = [false, false, false]; expect(verdict({ ...record(base), stopped: 'not quiet' })).toEqual(none); expect(verdict({ ...record(base), dry: true })).toEqual(none);
    expect(verdict({ runs: record(base).runs.slice(0, -1) })).toEqual(none); expect(verdict(record(base, (r) => (r === 2 ? { model: 'other' } : {})))).toEqual(none);
  });

  it('V5-02:018 the ordinary route is faster only when the interval of the paired difference lies above zero', () => {
    const d = decide(record(base), rule).pairedMs; expect(d.low).toBeGreaterThan(0); expect(d.mean).toBeGreaterThan(d.low); expect(d.high).toBeGreaterThan(d.mean);
    expect(verdict(record({ ...base, delegated: 52_500 }))).toEqual([true, true, false]); // slower on average, but the interval holds zero
    expect(decide(record({ ...base, delegated: 52_500 }), rule).pairedMs).toMatchObject({ mean: 500 });
    expect(verdict(record({ ...base, delegated: 40_000 }))).toEqual([true, true, false]);
    // known case: differences 1..30 s, mean 15.5, standard error 1.6073, t(29) 2.0452
    const known = decide(record({ predecessor: 1, ordinary: 0, delegated: 0 }, (r, a) => ({ waitMs: a === 'delegated' ? 50_000 + (r + 1) * 1000 : 50_000 })), rule).pairedMs; expect(known.mean).toBe(15_500); expect(known.low).toBeCloseTo(12_213, -1); expect(known.high).toBeCloseTo(18_787, -1);
  });

  it('V5-02:018 the same checks must pass on both routes, and each arm must have taken its route', () => {
    const bad = (arm, n) => (r, a) => (a === arm && r < n ? { quality: { ...good, values: null } } : {}); expect(verdict(record(base, bad('delegated', 3)))[2]).toBe(true); expect(verdict(record(base, bad('delegated', 4)))[2]).toBe(false); expect(verdict(record(base, bad('ordinary', 1)))[2]).toBe(false);
    expect(verdict(record(base, (r, a) => (a === 'delegated' && r < 4 ? { workers: 0 } : {})))[2]).toBe(false); expect(verdict(record(base, (r, a) => (a === 'ordinary' && r < 4 ? { workers: 1 } : {})))[2]).toBe(false);
    for (const wrong of [{ npmTest: 1 }, { percentUnchanged: false }, { averageTested: false }, { committed: true }, { changed: [] }, { changed: ['src/calc.js', 'package.json'] }, { values: { ...good.values, empty: null } }]) expect(passes({ ...good, ...wrong })).toBe(false);
  });

  it('V5-02:421 a run without an answer leaves its round out for all arms, a run at the time limit counts, and four lost rounds decide nothing', () => {
    const lost = (n) => record(base, (r, a) => (a === 'predecessor' && r < n ? { answered: false, waitMs: 1 } : {})); expect(decide(lost(3), rule)).toMatchObject({ decided: true, counted: 27 }); expect(verdict(lost(4))).toEqual([false, false, false]);
    expect(decide(record(base, (r, a) => (a === 'delegated' && r === 0 ? { answered: false, timedOut: true, waitMs: rule.timeoutMs } : {})), rule).counted).toBe(30);
    const ev = (...l) => l.map((x) => JSON.stringify(x)).join('\n'); const init = { type: 'system', subtype: 'init', model: 'm' };
    expect(readStream(ev(init, { type: 'result', is_error: true, result: 'API Error' })).answered).toBe(false); expect(readStream(ev(init)).answered).toBe(false);
    expect(readStream(`${ev(init, { type: 'assistant', message: { content: [{ type: 'tool_use', id: '1', name: 'Agent', input: {} }] } }, { type: 'result', is_error: false, result: 'done' })}\nnot json`)).toMatchObject({ answered: true, workers: 1, model: 'm' });
  });

  it('V5-02:421 a run gets its own HOME and CODEX_HOME, and no setting of the owner except the provider', () => {
    const env = runEnv({ PATH: '/bin', HOME: '/owner', CODEX_HOME: '/owner/.codex', UKIT_NATIVE: '0', CLAUDE_PROJECT_DIR: '/x', NPM_TOKEN: 'x', ANTHROPIC_BASE_URL: 'u' }, '/w/home', '/w/tmp', '/w/prefix');
    expect(env).toMatchObject({ HOME: '/w/home', CODEX_HOME: '/w/home/.codex', TMPDIR: '/w/tmp', PATH: '/w/prefix/bin:/bin', ANTHROPIC_BASE_URL: 'u' }); expect(Object.keys(env).filter((k) => /^(UKIT|NPM_|CLAUDE_PROJECT)/.test(k))).toEqual([]); expect(JSON.stringify(env)).not.toContain('/owner');
    const driver = fs.readFileSync(path.join(REPO, 'tests/trace/b48/l4-delivery-live.mjs'), 'utf8'); expect(driver).toContain("'--permission-mode', 'acceptEdits'"); expect(driver).not.toMatch(/bypassPermissions|dangerously/);
  });

  it.runIf(process.platform === 'darwin')('V5-02:421 the sandbox of a session refuses to signal a process outside it and to write outside its folder', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-fence-')); const own = path.join(dir, 'own'); fs.mkdirSync(own);
    try { expect(fence(own)).toContain('(deny signal)'); expect(await fenceHolds(own, dir)).toEqual({ signalRefused: true, writeRefused: true, ownFolderWritable: true }); expect(spawnSync('sandbox-exec', ['-p', fence(own), process.execPath, '-e', 'process.exit(0)']).status).toBe(0); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  const live = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l4-delivery-live.json'), 'utf8'));
  const median = (arm) => { const v = live.runs.filter((r) => r.arm === arm).map((r) => r.waitMs).sort((a, b) => a - b); return (v[14] + v[15]) / 2; };
  it('V5-02:421 the capture on the released version ran to its end under that rule: the task takes no longer than with 5.2.63 and every run passed the checks', () => {
    const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8', timeout: 30_000 }).stdout.trim(); const written = git('log', '--format=%ct', '--', RULE).split('\n'); expect(written).toHaveLength(1); expect(Number(written[0]) * 1000).toBeLessThan(Date.parse(live.startedAt));
    expect(live.rule.sha256).toBe(crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, RULE))).digest('hex')); expect([live.dry, live.stopped, live.candidate]).toEqual([false, null, '7bc40bf02c5c22369450bb7308f2c93f046af8ab']);
    for (const [arm, version] of [['predecessor', 'ukit 5.2.63'], ['ordinary', 'ukit 5.2.87'], ['delegated', 'ukit 5.2.87']]) expect(live.runs.filter((r) => r.arm === arm && r.version === version && r.exit === 0 && passes(r.quality))).toHaveLength(30);
    for (let i = 0; i < 30; i += 1) { const r = live.runs.filter((x) => x.round === i).sort((a, b) => a.position - b.position); expect(r.map((x) => x.arm)).toEqual(orderOf(i)); for (const x of r) expect(x.load).toBeLessThanOrEqual(rule.quiet.maxLoad); }
    const d = decide(live, rule); expect(d).toEqual(live.decision); expect(d).toMatchObject({ counted: 30, decided: true, V5_02_421: true }); expect(median('ordinary') / median('predecessor')).toBeCloseTo(d.ratio, 6); expect(d.ratio).toBeLessThan(1);
  });

  it('V5-02:018 in that capture the ordinary route is faster than the delegated one by more than the noise, with the same checks passing', () => {
    const d = decide(live, rule); expect(d.V5_02_018).toBe(true); expect(d.pairedMs.low).toBeGreaterThan(10_000); expect(median('delegated') - median('ordinary')).toBeGreaterThan(10_000);
    expect(live.runs.filter((r) => r.arm === 'ordinary' && r.workers === 0)).toHaveLength(30); expect(live.runs.filter((r) => r.arm === 'delegated' && r.workers >= 1)).toHaveLength(30);
  });
});
