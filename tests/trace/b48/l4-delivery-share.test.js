// @test-size light
// V5-02: whose time is the extra delivery time of the recorded live runs, what did the hook change save, and how many
// rounds does a capture need that can decide? Everything is recomputed from docs/release/evidence/v5-b48-l4-delivery-share.json.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { STEPS } from './l4-delivery-local.mjs';

const EV = path.resolve(import.meta.dirname, '../../../docs/release/evidence');
const json = (f) => JSON.parse(fs.readFileSync(path.join(EV, f), 'utf8'));
const E = json('v5-b48-l4-delivery-share.json');
const LIVE = json('v5-b48-l3-delivery.json');
const mean = (a) => a.reduce((n, x) => n + x, 0) / a.length;
const median = (a) => { const s = [...a].sort((x, y) => x - y); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const of = (arm, key) => E.recorded.runs.filter((r) => r.arm === arm).map((r) => r[key]);
const gmRatio = (a, b) => Math.exp(mean(b.map(Math.log)) - mean(a.map(Math.log)));
const corr = (a, b) => { const [x, y] = [mean(a), mean(b)]; const s = (f) => a.reduce((n, _, i) => n + f(i), 0); return s((i) => (a[i] - x) * (b[i] - y)) / Math.sqrt(s((i) => (a[i] - x) ** 2) * s((i) => (b[i] - y) ** 2)); };
// Share of all ways to deal the ten runs into two arms that give at least the recorded difference (one-sided, exact).
function chance(a, b) {
  const all = [...a, ...b]; const seen = mean(b) - mean(a); let hit = 0; let n = 0;
  for (let mask = 0; mask < 1 << all.length; mask += 1) {
    const second = all.filter((_, i) => mask & (1 << i)); if (second.length !== b.length) continue;
    n += 1; if (mean(second) - mean(all.filter((_, i) => !(mask & (1 << i)))) >= seen - 1e-9) hit += 1;
  }
  return hit / n;
}
// Seeded, so the plan is the same on every machine.
function passRate(rounds, ratio, sd, limit, tries = 4000) {
  let s = 7; const u = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return (s + 0.5) / 2 ** 32; };
  const draw = (m) => Array.from({ length: rounds }, () => m * Math.exp(sd * Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u())));
  let ok = 0; for (let i = 0; i < tries; i += 1) if (median(draw(ratio)) / median(draw(1)) <= limit) ok += 1;
  return ok / tries;
}

describe('V5-02 the extra delivery time and its cause', () => {
  it('V5-02:421 the recorded 1.276 is within the noise of five runs, and neither the model, the prompt text nor the number of requests explains it', () => {
    for (const r of E.recorded.runs) expect(LIVE.runs.find((l) => l.arm === r.arm && l.round === r.round)).toMatchObject({ waitMs: r.waitMs, load: r.load });
    expect(E.recorded.runs).toHaveLength(10);
    const [a, b] = [of('predecessor', 'waitMs'), of('ordinary', 'waitMs')];
    expect(median(b) / median(a)).toBeCloseTo(LIVE.decision.comparable.ratio, 3);
    expect(gmRatio(a, b)).toBeLessThan(1.1);
    expect(chance(a, b)).toBeGreaterThan(0.1);
    // The predecessor alone spreads wider than the difference between the arms.
    expect(Math.max(...a) / Math.min(...a)).toBeGreaterThan(1.8);
    const near = (key, tolerance) => expect(Math.abs(mean(of('ordinary', key)) / mean(of('predecessor', key)) - 1)).toBeLessThan(tolerance);
    near('modelMs', 0.05); near('firstContextTokens', 0.005); near('promptTextChars', 0.005); near('requests', 0.07); near('outputTokens', 0.06);
    // What moves with the wait in both arms is the time of the processes the hooks start, on a machine at load 44 to 89.
    const all = (key) => E.recorded.runs.map((r) => r[key]);
    expect(corr(all('waitMs'), all('hookMs'))).toBeGreaterThan(0.85);
    expect(corr(all('waitMs'), all('modelMs'))).toBeLessThan(corr(all('waitMs'), all('hookMs')) - 0.2);
  });

  it('V5-02:421 replayed in turn without a model, the candidate takes no more UKit time than the predecessor, and the hook change takes out a quarter of the git processes', () => {
    const S = E.replay.samples; const arm = (a) => S.filter((s) => s.arm === a).sort((x, y) => x.round - y.round);
    expect(E.replay.steps).toEqual(STEPS.map((s) => s.map((c) => c.command ?? `${c.tool} ${c.file}`)));
    for (const a of E.replay.arms) { expect(arm(a)).toHaveLength(E.replay.rounds); expect(arm(a).every((s) => s.closed)).toBe(true); }
    expect(new Set(arm('predecessor').map((s) => s.version))).toEqual(new Set(['ukit 5.2.63']));
    expect(new Set(arm('candidate').map((s) => s.version))).toEqual(new Set(['ukit 5.2.84']));
    const ratio = (x, y) => gmRatio(arm(x).map((s) => s.ukitMs), arm(y).map((s) => s.ukitMs));
    expect(ratio('predecessor', 'candidate')).toBeLessThan(1.1);
    expect(ratio('predecessor', 'after')).toBeLessThan(1);
    // The time gained by the change alone is inside the noise, and the record says so; the processes are counted.
    expect(E.limits.join(' ')).toContain('does not show how much faster the hook change alone is');
    const starts = (a) => Object.values(E.gitStarts[a]).reduce((n, x) => n + x, 0);
    expect(starts('after') / starts('before')).toBeLessThan(0.75);
    for (const [k, n] of Object.entries(E.gitStarts.after)) expect(n, k).toBeLessThanOrEqual(E.gitStarts.before[k]);
    expect(E.gitStarts.after['rev-parse HEAD']).toBe(E.gitStarts.before['rev-parse HEAD']);
    // Same text for the model.
    expect(Math.abs(mean(arm('after').map((s) => s.hookOutputChars)) / mean(arm('predecessor').map((s) => s.hookOutputChars)) - 1)).toBeLessThan(0.01);
  });

  it('V5-02:421 a capture that can decide needs twenty rounds per arm: five let chance decide', () => {
    const { limit, rounds, saferRounds } = E.plan;
    expect(limit).toBe(LIVE.decision.comparable.maxRatio);
    const logs = (a) => { const l = of(a, 'waitMs').map(Math.log); const m = mean(l); return l.reduce((n, x) => n + (x - m) ** 2, 0); };
    const sd = Math.sqrt((logs('predecessor') + logs('ordinary')) / 8);
    expect(sd).toBeGreaterThan(0.2); expect(sd).toBeLessThan(0.3);
    expect(passRate(5, 1.05, sd, limit)).toBeLessThan(0.87);
    expect(passRate(rounds, 1.05, sd, limit)).toBeGreaterThan(0.93);
    expect(passRate(saferRounds, 1.1, sd, limit)).toBeGreaterThan(0.9);
    // More rounds do not wave a slow candidate through.
    expect(passRate(rounds, 1.5, sd, limit)).toBeLessThan(0.06);
  });
});
