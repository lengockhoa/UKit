// @test-size large
// b48 lane 5, case A27 on the installed package: the native comment stripper against the JavaScript it replaced. No timing is asserted
// here; the measured effect is judged by summarize() from the samples of the pre-registered A/B record.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO, readJson, sha256 } from './l5-installed.js';
import * as N from './l5-installed-native.js';
import { summarize } from './l5-native-ab.mjs';
import { EDGE, FAULTS, ask, asked, build, costs, fault, handedBack, prepare } from './l5-rust-replacement.mjs';

const E = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-rust-replacement.json'));
const AB = readJson(path.join(REPO, E.effect.record));
let sets; let nat; let js;

describe.skipIf(!N.available || process.platform === 'win32')('b48 l5 A27: the native replacement on the installed package', () => {
  beforeAll(() => { sets = prepare(); nat = build(); js = build({ UKIT_NATIVE: '0' }); }, 300_000);
  afterAll(N.teardown);

  it('V5-13:424 V5-16:423 the installed native stripper gives the JavaScript text on the package sources and on every edge input', () => {
    const real = ask({ compare: sets.real }); expect(sets.real.length).toBeGreaterThan(300); expect([real.answered, real.differ]).toEqual([sets.real.length, []]);
    const edge = ask({ compare: sets.edge }); expect([edge.answered, edge.differ]).toEqual([Object.keys(EDGE).length, []]);
    // the inputs do exercise stripping: only files without a comment, or whose comment is inside a string that never ends, come out unchanged
    const same = sets.edge.filter((f) => edge.out[f][0] === ask.sha(fs.readFileSync(path.join(N.root, f), 'utf8'))); expect(same).toEqual(['edge/empty.js', 'edge/blank.js', 'edge/open-string.js']);
    expect(E.outputs.edge.digests).toEqual(edge.out); // the recorded outputs are these outputs
    // what native cannot answer for is handed back, not guessed: missing, folder, link out of the project, too large, outside path
    const back = handedBack(); expect(back.answered).toBe(1); expect(Object.entries(back.out).filter(([, v]) => v[0] !== null).map(([f]) => f)).toEqual(['edge/crlf.js']);
  }, 120_000);

  it('V5-16:347 the changed caller is the installed index build: native answers its files once, JavaScript only the rest, and the index is the same', () => {
    expect([nat.code, js.code, nat.content]).toEqual([0, 0, js.content]);
    expect([nat.ops, js.ops]).toEqual([['discover', 'handshake', 'strip'], []]); expect(fs.realpathSync(nat.log.find((l) => l.start === 'strip').cmd)).toBe(fs.realpathSync(N.bin));
    expect(asked(nat)).toBeGreaterThan(500); expect(nat.jsCalls).toBe(js.jsCalls - asked(nat)); expect(nat.jsCalls).toBeGreaterThan(0); // the .vue file is one of them
    expect(JSON.parse(nat.content['imports.json']).items.some((i) => i.from === 'edge/part.vue' && i.to === './empty.js')).toBe(true);
    const c = E.caller; expect(c.native.jsStripCalls).toBe(c.javascript.jsStripCalls - c.native.stripRequestFiles); expect([c.sameIndex, c.native.ops, c.javascript.ops]).toEqual([true, nat.ops, []]);
  });

  it('V5-16:423 every way the native answer can go wrong leaves the index of the JavaScript build', () => {
    for (const name of Object.keys(FAULTS).filter((f) => f !== 'hang')) {
      const r = build({ UKIT_NATIVE_BIN: fault(name) }); expect([r.code, r.ops.at(-1), r.jsCalls], name).toEqual([0, 'strip', js.jsCalls]); expect(r.content, name).toEqual(js.content); expect(E.faults[name]).toMatchObject({ exit: 0, sameIndex: true });
    }
    fs.appendFileSync(N.bin, 'x'); try { const r = build(); expect([r.code, r.ops, r.content]).toEqual([0, [], js.content]); } finally { N.install(); } // damaged file: never started
  }, 240_000);

  it('V5-16:347 cleanup: a hanging backend is stopped, no process or temporary file stays, and one route is left', () => {
    const f = fault('hang'); const t0 = Date.now(); const r = ask({ compare: ['edge/crlf.js'], timeoutMs: 900 }, { env: { UKIT_NATIVE_BIN: f } }); expect([r.answered, r.status]).toEqual([null, 'timeout']); expect(Date.now() - t0).toBeLessThan(60_000); // the caller is not held for the 90 s the backend would sleep
    const pid = Number(fs.readFileSync(`${f}.pid`, 'utf8')); expect(pid).toBeGreaterThan(1); expect(() => process.kill(pid, 0)).toThrow(/ESRCH/);
    expect([nat.left, js.left, E.caller.native.tempLeft]).toEqual([[], [], []]);
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
    const shipped = walk(path.join(N.root, '.claude')); expect(shipped.filter((p) => /ukit-native|\.node$/.test(path.basename(p)))).toEqual([N.bin]);
    // the JavaScript function is defined once and has the one caller the record names; it is the fallback, not a second live route
    const code = shipped.filter((p) => /\.(mjs|js|cjs)$/.test(p)).map((p) => [path.relative(N.root, p), fs.readFileSync(p, 'utf8')]);
    expect(code.filter(([, t]) => /function stripCommentsStringAware\(/.test(t)).map(([p]) => p)).toEqual(['.claude/ukit/index/lib/index-core.mjs']); expect(code.filter(([, t]) => /(?<!function )stripCommentsStringAware\(/.test(t)).map(([p, t]) => [p, t.match(/(?<!function )stripCommentsStringAware\(/g).length])).toEqual([['.claude/ukit/index/lib/index-core.mjs', 1], ['.claude/ukit/index/uve-change.mjs', 2]]);
    expect(E.replaced.kept).toMatch(/JavaScript function stays/);
  }, 150_000);
});

describe('b48 l5 A27: the recorded measurement', () => {
  it('V5-13:424 V5-16:347 V5-16:423 the effect is the pre-registered installed A/B, and the cost of the boundary is recorded next to it', () => {
    expect(Date.parse(AB.expectations.committedAt)).toBeLessThan(Date.parse(AB.fresh.cold.startedAt));
    for (const k of ['cold', 'warm']) { const s = summarize(AB.fresh[k].samples); expect([s.pairs, s.nativeLessCpuPairs > s.pairs / 2, s.sameIndex]).toEqual([10, true, true]); expect(s.medians.native.wallMs).toBeLessThan(s.medians.js.wallMs); }
    expect(E.binarySha256).toBe(AB.candidate.native.sha256); // the same binary was measured and compared
    if (N.key === 'darwin-arm64') expect(sha256(path.join(REPO, 'prebuilds', N.key, N.NAME))).toBe(E.binarySha256);
    const c = costs(E.boundary.samples); expect(E.boundary.medians).toEqual(c); expect(c.map((x) => [x.files, x.rounds])).toEqual([[1, 15], [10, 15], [100, 15], [E.outputs.real.files, 15]]); expect(E.boundary.samples.every((x) => x.answered === x.files)).toBe(true);
    expect([c[0].nativeMs > c[0].jsMs, c.at(-1).nativeMs < c.at(-1).jsMs]).toEqual([true, true]); // one empty file: the crossing is pure loss; the whole set: a gain. Recorded numbers
    expect([E.outputs.real.answered, E.outputs.real.differ, E.outputs.edge.differ]).toEqual([E.outputs.real.files, [], []]);
  });
});
