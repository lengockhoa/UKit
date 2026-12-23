// @test-size large
// b48 lane 5: the installed index build with the shipped native binary against the same build in JavaScript.
// Timing claims come only from docs/release/evidence/v5-b48-l5-native-ab.json: raw samples of interleaved runs, judged here against
// expectations that were committed before those runs. This file never asserts a winner on its own live timing; it checks on a small
// installed fixture that both arms do the same work, which backend the installed loader picks, and that a replay is not taken for a live run.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO, readJson, sha256 } from './l5-installed.js';
import { available, base, bin, index, install, key, NAME, NATIVE, plantBroken, prefix, root, setup, status, teardown } from './l5-installed-native.js';
import { summarize, summarizeBeside, tape } from './l5-native-ab.mjs';

const DIR = path.join(REPO, 'docs/release/evidence');
const EXPECTED = readJson(path.join(DIR, 'v5-b48-l5-native-ab-expected.json'));
const E = readJson(path.join(DIR, 'v5-b48-l5-native-ab.json'));
const NOW = readJson(path.join(DIR, 'v5-b48-l5-native-ab-current.json')); // the same comparison with the program that ships now
const verdicts = (runs) => {
  const wins = (s) => s.medians.native.wallMs < s.medians.js.wallMs && s.nativeLessCpuPairs > s.pairs / 2;
  const cold = summarize(runs.cold.samples); const warm = summarize(runs.warm.samples); const near = summarizeBeside(runs.neighbour.samples);
  return { cold: wins(cold), warm: wins(warm), outcome: cold.sameIndex && warm.sameIndex && near.sameIndex, neighbour: near.sameJobResult && near.jobMs.native <= near.jobMs.js * 1.1 };
};

describe('b48 l5: the recorded comparison', () => {
  it('V5-15:414 V5-15:401 the expectations were fixed before the runs, and the fresh installed runs meet every one of them', () => {
    expect(Date.parse(E.expectations.committedAt)).toBeLessThan(Date.parse(E.fresh.cold.startedAt)); // written, committed, then run
    expect(E.expectations.file).toBe('v5-b48-l5-native-ab-expected.json');
    expect(E.fresh.cold.startedAt < E.fresh.warm.startedAt && E.fresh.warm.startedAt < E.fresh.neighbour.startedAt).toBe(true);
    expect(EXPECTED.expectations.map((x) => x.id)).toEqual(['cold', 'warm', 'outcome', 'neighbour']);
    expect(verdicts(E.fresh)).toEqual({ cold: true, warm: true, outcome: true, neighbour: true });
    expect(E.fresh.verdicts).toEqual(verdicts(E.fresh));
    // the judge is not a formality: swapped arms, one different index or a slowed neighbour fail the matching expectation
    const swap = (r) => ({ ...r, samples: r.samples.map((s) => ({ ...s, mode: { js: 'native', native: 'js' }[s.mode] ?? s.mode })) });
    expect(verdicts({ ...E.fresh, cold: swap(E.fresh.cold), warm: swap(E.fresh.warm) })).toMatchObject({ cold: false, warm: false });
    expect(verdicts({ ...E.fresh, cold: { samples: E.fresh.cold.samples.map((s, i) => (i ? s : { ...s, index: 'other' })) } }).outcome).toBe(false);
    expect(verdicts({ ...E.fresh, neighbour: { samples: E.fresh.neighbour.samples.map((s) => (s.mode === 'native' ? { ...s, job: { ...s.job, ms: s.job.ms * 2 } } : s)) } }).neighbour).toBe(false);
  });

  it('V5-16:456 V5-16:457 time, processor time and memory of baseline and candidate on one workload, one command and one acceptance rule', () => {
    for (const [name, pairs] of [['cold', 10], ['warm', 10]]) {
      const run = E.fresh[name]; const s = summarize(run.samples); expect(run.summary).toEqual(s); expect(s.pairs).toBe(pairs);
      expect(run.samples.filter((x) => x.mode === 'native')).toHaveLength(pairs); expect(s.sameIndex).toBe(true);
      for (const k of ['wallMs', 'cpuMs', 'rssMb']) expect(s.medians.native[k], `${name} ${k}`).toBeLessThan(s.medians.js[k]);
      // interleaved: every pair holds one sample of each arm and the order alternates
      const order = run.samples.map((x) => x.mode); for (let i = 0; i < order.length; i += 2) expect(order.slice(i, i + 2)).toEqual(i % 4 ? ['js', 'native'] : ['native', 'js']);
    }
    expect(E.fresh.cold.script).toBe('build-index.mjs'); expect(E.fresh.warm.script).toBe('refresh-index.mjs');
    expect(new Set([...E.fresh.cold.samples, ...E.fresh.warm.samples, ...E.earlier.cold.samples, ...E.earlier.warm.samples].map((s) => s.index)).size).toBe(1); // same project content in all runs
    expect(E.arms.js).toBe('UKIT_NATIVE=0'); expect(E.arms.native).toBe('default'); // the only difference between the arms
  });

  it('V5-15:321 V5-15:331 the gain used this machine only, and a separate job beside it kept its answer and its time', () => {
    const n = E.fresh.neighbour; const s = summarizeBeside(n.samples); expect(n.summary).toEqual(s); expect(s.rounds).toBe(9);
    expect(n.samples.filter((x) => x.mode === 'alone').every((x) => x.index === undefined)).toBe(true); // the job was also timed on its own
    expect(s.sameJobResult).toBe(true); expect(s.sameIndex).toBe(true); expect(s.jobMs.native).toBeLessThanOrEqual(s.jobMs.js * 1.1); expect(s.indexMs.native).toBeLessThan(s.indexMs.js);
    // the operation itself is named: what ran, with which binary, and that binary is the one checked separately on this platform
    expect(E.candidate.native).toMatchObject({ source: 'installed', version: '5.2.84' });
    // the program changed since: the comparison was repeated with the shipped one, under the expectations written before both
    expect(NOW.expectations).toEqual(E.expectations); expect(Date.parse(NOW.expectations.committedAt)).toBeLessThan(Date.parse(NOW.fresh.cold.startedAt));
    expect([summarize(NOW.fresh.cold.samples).pairs, summarize(NOW.fresh.warm.samples).pairs, summarizeBeside(NOW.fresh.neighbour.samples).rounds]).toEqual([10, 10, 45]);
    // two runs without the thread bound missed the neighbour limit; they stay on record
    const missed = readJson(path.join(REPO, NOW.earlierMisses)).runs.map((r) => summarizeBeside(r.record.samples)); expect(missed.map((m) => [m.rounds, m.jobMs.native > m.jobMs.js * 1.1])).toEqual([[9, true], [45, true]]);
    expect(verdicts(NOW.fresh)).toEqual({ cold: true, warm: true, outcome: true, neighbour: true }); expect(NOW.candidate.native.source).toBe('installed');
    expect(NOW.candidate.native.sha256).toBe(sha256(path.join(REPO, 'prebuilds/darwin-arm64/ukit-native')));
    expect(fs.readFileSync(path.join(DIR, 'v5-b48-l5-platform-cells.json'), 'utf8')).toContain(`darwin-arm64 node v22.22.1 package ${NOW.candidate.package.sha256.slice(0, 12)} binary ${NOW.candidate.native.sha256.slice(0, 12)}`);
    expect(E.fresh.commands).toHaveLength(3); for (const c of E.fresh.commands) expect(c).toMatch(/^node l5-native-ab\.mjs <project> \d+/);
  });

  it('V5-15:418 each measured result is linked to the requirement it supports, with what stays open and why', () => {
    const rows = Object.fromEntries(['V5-15', 'V5-16'].map((w) => [w, new Map(readJson(path.join(REPO, `docs/release/v5-trace/${w}.json`)).requirements.map((r) => [r.id, r.status]))]));
    const row = (item) => { const [w, id] = item.split(':'); return rows[w].get(id); };
    expect(E.links.map((l) => l.item)).toEqual(['V5-15:401', 'V5-15:321', 'V5-15:331', 'V5-16:456', 'V5-16:457']);
    expect(E.small[0].summary.medians.native.wallMs).toBeGreaterThan(E.small[0].summary.medians.js.wallMs);
    for (const l of E.links) { expect(row(l.item), l.item).toBeTruthy(); expect(l.by.length).toBeGreaterThan(0); for (const b of l.by) expect(verdicts(E.fresh)[b], `${l.item} ${b}`).toBe(true); }
    // the requirement these numbers do not settle is named, with the measurement that keeps it open
    expect(E.open.map((o) => o.item)).toEqual(['V5-16:002', 'V5-16:321', 'V5-16:018', 'V5-15:018']); for (const o of E.open) { expect(o.needs).toMatch(/small projects/); expect(row(o.item), o.item).toBeTruthy(); }
  });

  it('small projects get no gain, and the decision record says so with the same numbers', () => {
    const doc = fs.readFileSync(path.join(REPO, 'docs/release/v5-16-native-boundary.md'), 'utf8');
    const rows = [['cold', E.fresh.cold], ['warm', E.fresh.warm], ...E.small.map((r) => ['cold', r])]; expect(E.small.map((r) => r.files)).toEqual([26, 81, 321, 1021]);
    for (const [kind, r] of rows) { const s = summarize(r.samples); expect(r.summary).toEqual(s); expect(s.sameIndex).toBe(true); expect(doc).toContain(`| ${r.files} | ${kind} | ${s.medians.js.wallMs} ms | ${s.medians.native.wallMs} ms | ${s.nativeFasterPairs} of ${s.pairs} |`); }
    expect(E.small[0].summary.medians.native.wallMs).toBeGreaterThan(E.small[0].summary.medians.js.wallMs);
  });
});

describe.skipIf(!available)('b48 l5: both arms on an installed project', () => {
  beforeAll(setup, 240_000);
  afterAll(teardown);

  it('V5-15:417 the installed command picks the installed binary of the installed version, and gives the JavaScript answer', () => {
    const s = status(); expect(fs.realpathSync(s.dir)).toBe(fs.realpathSync(path.join(root, NATIVE)));
    expect(s.resolved).toMatchObject({ ok: true, source: 'installed', version: readJson(path.join(prefix.pkg, 'package.json')).version });
    expect(sha256(s.resolved.bin)).toBe(sha256(path.join(REPO, 'prebuilds', key, NAME)));
    const nat = index('build-index.mjs'); const js = index('build-index.mjs', { env: { UKIT_NATIVE: '0' } });
    expect([nat.code, js.code]).toEqual([0, 0]); expect(nat.ops).toEqual(['discover', 'handshake', 'strip']); expect(js.ops).toEqual([]);
    expect(new Set(nat.log.filter((l) => l.start).map((l) => fs.realpathSync(l.cmd)))).toEqual(new Set([fs.realpathSync(bin)]));
    expect(nat.content).toEqual(js.content); expect(JSON.parse(nat.content['files.json']).items.length).toBeGreaterThanOrEqual(60);
  }, 60_000);

  it('V5-15:213 what triggers the choice, what goes in, what comes back and what is left behind, for every way it can go', () => {
    const tree = () => { const out = {}; const walk = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = path.posix.join(d, e.name); if (p === '.git' || p === '.cache') continue; if (e.isDirectory()) walk(p); else if (e.isFile()) out[p] = sha256(path.join(root, p)); } }; walk('.'); return out; };
    const run = (env) => { const before = tree(); const r = index('build-index.mjs', { env }); expect(tree()).toEqual(before); expect(r.code).toBe(0); return r; };
    try {
      const on = run({}); const off = run({ UKIT_NATIVE: '0' }); expect([status().resolved.ok, status({ UKIT_NATIVE: '0' }).resolved]).toEqual([true, { ok: false, reason: 'disabled' }]);
      expect(on.log.find((l) => l.start === 'strip')).toMatchObject({ keys: ['files', 'maxBytes', 'op', 'protocol', 'root', 'threads'] });
      expect(on.log.filter((l) => 'end' in l).map((l) => [l.end, l.code, l.ok])).toEqual([['discover', 0, true], ['handshake', 0, true], ['strip', 0, true]]);
      expect(off.log).toEqual([]);
      plantBroken(); expect(status().resolved).toMatchObject({ ok: false, reason: 'checksum-mismatch' });
      const broken = run({}); expect(broken.log).toEqual([]); // a changed binary is never started
      expect([off.content, broken.content]).toEqual([on.content, on.content]);
    } finally { install(); }
  }, 90_000);

  it.skipIf(process.platform === 'win32')('V5-15:411 V5-16:455 a replay of recorded native answers builds the same index and is reported as an override, never as the installed backend', () => {
    fs.mkdirSync(path.join(base, 'tp')); const { kept, recorder, player } = tape(path.join(base, 'tp'), bin);
    const kind = (env) => { const { resolved } = status(env); return resolved.source === 'installed' ? 'live' : resolved.source === 'override' ? 'replay' : 'none'; };
    const live = index('build-index.mjs'); index('build-index.mjs', { env: { UKIT_NATIVE_BIN: recorder } }); expect(fs.readdirSync(kept).length).toBeGreaterThanOrEqual(3);
    const replay = index('build-index.mjs', { env: { UKIT_NATIVE_BIN: player } });
    expect(replay.ops).toEqual(live.ops); expect(replay.log.filter((l) => 'end' in l).every((l) => l.ok)).toBe(true); expect(replay.content).toEqual(live.content);
    expect([kind({}), kind({ UKIT_NATIVE_BIN: player }), kind({ UKIT_NATIVE: '0' })]).toEqual(['live', 'replay', 'none']);
    // why the label matters: on a changed project the replay still gives the old answer, the live backend does not
    fs.writeFileSync(path.join(root, 'src/extra.js'), 'export const extra = 1;\n');
    try { const now = index('build-index.mjs'); expect(now.content['files.json']).toContain('src/extra.js'); expect(index('build-index.mjs', { env: { UKIT_NATIVE_BIN: player } }).content['files.json']).toBe(live.content['files.json']); } finally { fs.rmSync(path.join(root, 'src/extra.js')); }
    // the evidence uses the same words: the timed samples are live, the replay carries no speed claim, the fixture is named as one
    expect(E.replay).toMatchObject({ kind: 'replay', source: 'override', speedClaim: null }); expect(E.replay.index).toBe(E.fresh.cold.samples[0].index);
    expect([E.fresh.kind, E.earlier.kind]).toEqual(['live', 'live']);
    expect(E.candidate.native.source).toBe('installed');
  }, 90_000);
});
