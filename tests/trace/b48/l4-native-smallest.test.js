// @test-size light
// b48 lane 4: which is the smallest native step that meets the written contract (V5-13:174: equal index, at most 0.75 of the JavaScript time)?
// Comment stripping alone missed it when it counted (third capture, 0.752) and those records stay as they were. One more operation, counting source
// names in test files, was added under a stricter rule that was committed first. Its first capture was fast enough but the index was not equal: a
// file time was 1 ms off. That was corrected and the capture repeated under the same rule. One Mac. Cases: 8.
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decide } from './l4-native-scope.mjs';
import { decide as decideStep } from './l4-native-step.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const EV = 'docs/release/evidence/v5-b48-l4-native-scope'; const json = (s) => JSON.parse(fs.readFileSync(path.join(REPO, `${EV}${s}.json`), 'utf8'));
const git = (...a) => { const r = spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout; }; const added = (f) => git('log', '--format=%H', '--diff-filter=A', '--', f).trim();
const ADOPTION = 'a6bb69c44'; const D = json('-3');

describe('b48 l4: the size of the native step', () => {
  it('V5-13:174 the deciding capture was announced first and is a miss: comment stripping saves about a quarter of the time, not enough for the contract, and discovery alone saves next to nothing', () => {
    const rule = added(`${EV}-3-expected.json`); expect(git('log', '--format=%H', '--', `${EV}-expected.json`).trim().split('\n')).toHaveLength(1); expect(json('-3-expected').rule).toContain('Whatever it says is the result');
    expect(Date.parse(D.startedAt)).toBeGreaterThan(Number(git('show', '-s', '--format=%ct', rule)) * 1000); for (const arm of ['js', 'discover', 'strip']) expect(D.samples.filter((s) => s.arm === arm)).toHaveLength(15);
    const d = decide(D); expect(d.same).toBe(true); expect(d.ratio).toEqual({ discover: 0.985, strip: 0.752 }); expect(d.smallest).toBe('broader');
  });

  it('V5-13:174 the earlier captures are kept as they were, and the decision follows the samples in every direction', () => {
    expect(decide(json(''))).toMatchObject({ same: true, smallest: 'broader' }); expect(decide(json('-2')).smallest).toBe('strip'); expect(json('-3-expected').knownThen).toMatch(/first capture .* missed the contract/);
    const fast = structuredClone(D); for (const s of fast.samples) if (s.arm === 'strip') s.wallMs *= 0.9; expect(decide(fast).smallest).toBe('strip'); const quick = structuredClone(D); for (const s of quick.samples) if (s.arm === 'discover') s.wallMs *= 0.5; expect(decide(quick).smallest).toBe('discover');
    const other = structuredClone(fast); other.samples[0].index = 'x'; expect(decide(other).smallest).toBe('broader');
  });

  it('V5-13:174 the change itself adds one operation with one caller; everything native does not answer stays on the JavaScript path', () => {
    const diff = (f) => git('show', '--format=', '-U0', ADOPTION, '--', f).split('\n').filter((l) => /^[+-](?![+-])/.test(l)); const files = git('show', '--format=', '--name-only', ADOPTION).trim().split('\n');
    expect(files.filter((f) => /^(src|template_project)\//.test(f)).sort()).toEqual(['src/index/buildIndex.js', 'template_project/.claude/ukit/index/lib/native.mjs']);
    expect(diff('native/crates/ukit-core/src/protocol.rs').filter((l) => l.includes('CAPABILITIES'))).toEqual(['-pub const CAPABILITIES: &[&str] = &["discover", "hash", "grep"];', '+pub const CAPABILITIES: &[&str] = &["discover", "hash", "grep", "strip"];']);
    const native = diff('template_project/.claude/ukit/index/lib/native.mjs'); expect(native.filter((l) => l.startsWith('-'))).toEqual([]); expect(native.filter((l) => /^\+export /.test(l))).toHaveLength(1); expect(diff('src/index/buildIndex.js').join('\n')).toContain('preStripped ?? stripCommentsStringAware(content)');
    const now = fs.readFileSync(path.join(REPO, 'template_project/.claude/ukit/index/lib/index-core.mjs'), 'utf8'); expect(now).toMatch(/\?\? stripCommentsStringAware\(/); expect(now.match(/await nativeStripFiles\(/g)).toHaveLength(1);
  });

  it('V5-13:174 with the names counted natively as well the contract is met with room, under a rule written first, and no smaller step meets it', () => {
    const rule = json('-4-expected'); const R = json('-5'); const { startedAt } = R; const written = (f) => { const log = git('log', '--format=%H', '--', f).trim().split('\n'); expect(log, f).toHaveLength(1); return Number(git('show', '-s', '--format=%ct', log[0])) * 1000; };
    for (const f of ['-4-expected', '-5-expected']) expect(written(`${EV}${f}.json`)).toBeLessThan(Date.parse(startedAt)); expect(rule).toMatchObject({ rounds: 15, contract: 0.75, margin: 0.7, sharedRounds: 13, quiet: { maxLoad: 15 } });
    for (const arm of Object.keys(rule.arms)) expect(R.samples.filter((s) => s.arm === arm).map((s) => s.round)).toEqual([...Array(15).keys()]); expect(R.unquiet).toBe(null); expect(R.changed).toEqual([]); expect(R.program.sourceHash).toMatch(/^[0-9a-f]{64}$/);
    for (let i = 0; i < 15; i += 1) expect(R.samples.find((s) => s.round === i).load).toBeLessThanOrEqual(rule.quiet.maxLoad); // the first of each round
    const d = decideStep(R, rule); expect(d).toEqual(R.decision); expect(d.same).toBe(true); expect(d.ratio.mentions).toBeLessThanOrEqual(0.7); expect(d.within.mentions).toBeGreaterThanOrEqual(13); expect(d.smallest).toBe('mentions');
    const slow = structuredClone(R); for (const s of slow.samples) if (s.arm === 'mentions') s.wallMs *= 1.2; expect(decideStep(slow, rule).smallest).toBe(null); const other = structuredClone(R); other.samples[7].index = 'x'; expect(decideStep(other, rule).smallest).toBe(null);
    const early = structuredClone(R); for (const s of early.samples) if (s.arm === 'strip') s.wallMs *= 0.8; expect(decideStep(early, rule).smallest).toBe('strip'); expect(decideStep({ ...R, unquiet: 'round 3' }, rule).smallest).toBe(null);
  });

  it('V5-13:174 the capture before it is kept: fast enough, but the native index was another one, so it did not count', () => {
    const F = json('-4'); const d = decideStep(F, json('-4-expected')); expect(d).toEqual(F.decision); expect(d).toMatchObject({ ratio: { mentions: 0.661 }, within: { mentions: 13 }, same: false, smallest: null });
    const seen = (native) => new Set(F.samples.filter((s) => (s.arm !== 'js') === native).map((s) => s.index)); expect(seen(true).size).toBe(1); expect(seen(false).size).toBe(1); expect([...seen(true)]).not.toEqual([...seen(false)]);
    expect(json('-5').program.sourceHash).not.toBe(F.program.sourceHash); expect(json('-5-expected').whyAgain).toContain('1 ms lower');
  });

  it('V5-13:174 the repeat on 5.2.85 is kept as a miss of the margin: under the contract, above 0.70, so it did not count and the margin stayed', () => {
    const S = json('-7'); const rule = json('-4-expected'); const d = decideStep(S, rule); expect(d).toEqual(S.decision); expect(d).toMatchObject({ same: true, ratio: { mentions: 0.718 }, smallest: null }); expect(rule.margin).toBe(0.7); expect(json('-8-expected').rule).toBe('v5-b48-l4-native-scope-4-expected.json, unchanged: arms, rounds, quiet condition, contract, margin and decision.');
  });

  it('V5-13:174 the capture on the code of 5.2.86 meets the same rule: equal index, at most 0.70 of the JavaScript time in every round, and no smaller step does', () => {
    const N = json('-8'); const rule = json('-4-expected'); const log = git('log', '--format=%H', '--', `${EV}-8-expected.json`).trim().split('\n'); expect(log).toHaveLength(1);
    expect(Number(git('show', '-s', '--format=%ct', log[0])) * 1000).toBeLessThan(Date.parse(N.startedAt)); expect(N.unquiet).toBe(null); expect(N.changed).toEqual([]);
    for (const arm of Object.keys(rule.arms)) expect(N.samples.filter((s) => s.arm === arm).map((s) => s.round)).toEqual([...Array(15).keys()]);
    for (let i = 0; i < 15; i += 1) expect(N.samples.find((s) => s.round === i).load).toBeLessThanOrEqual(rule.quiet.maxLoad);
    const d = decideStep(N, rule); expect(d).toEqual(N.decision); expect(d).toMatchObject({ same: true, complete: true, smallest: 'mentions', ratio: { mentions: 0.667 }, within: { mentions: 15 } });
  });
  it('V5-15:421 the released 5.2.87 carries the very program that was measured, and the code it is compared with differs in one unrelated line', () => {
    const N = json('-8'); const released = '7bc40bf02c5c22369450bb7308f2c93f046af8ab';
    const program = spawnSync('git', ['show', `${released}:prebuilds/darwin-arm64/ukit-native`], { cwd: REPO, maxBuffer: 1 << 26 }).stdout; expect(crypto.createHash('sha256').update(program).digest('hex')).toBe(N.program.sha256);
    const lines = git('diff', '-U0', N.commit, released, '--', 'template_project/.claude/ukit/index', 'native').split('\n').filter((l) => /^[+-](?![+-])/.test(l)); expect(lines.map((l) => l.slice(1).trim())).toEqual(["resolve(error.code === 1 ? [] : null);", "resolve(error.code === 1 ? '' : null);"]);
  });
});
