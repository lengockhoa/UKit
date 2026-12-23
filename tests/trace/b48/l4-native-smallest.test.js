// @test-size light
// b48 lane 4: is comment stripping the smallest native step that meets the written contract (V5-13:174)? Not shown. Three captures: the first missed
// the contract, a JavaScript loop was then corrected for all arms, the second met it narrowly, and the third, announced as the deciding one before
// it ran, missed it narrowly. The contract (equal index, at most 0.75 of the JavaScript time) never changed. One Mac, under other work. Cases: 3.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { decide } from './l4-native-scope.mjs';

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
});
