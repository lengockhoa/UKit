// b48 lane 1: the measurements behind four native decisions, recomputed from their raw samples by the drivers that took them, and the shipped
// behaviour they describe run again here. No case asserts a time of its own.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installNativePrebuild } from '../../../src/native/prebuilds.js';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { WORKLOADS, WORTH, expected, median, run as hotspots } from './l1-hotspots.mjs';
import { ADOPT, decide, remembering } from './l1-missing-target.mjs';
import { ARMS, CLASSES, OPS, make, sample, summarize } from './l1-napi.mjs';
import { kindOf } from './l1-registry-native.mjs';
import { REPO, readJson, write } from './l5-installed.js';

const evidence = (name) => readJson(path.join(REPO, 'docs/release/evidence', name));
const E = evidence('v5-b48-l1-native-measures.json'); const doc = fs.readFileSync(path.join(REPO, 'docs/release/v5-16-native-boundary.md'), 'utf8');
let work; beforeAll(() => { work = fs.mkdtempSync(path.join(os.tmpdir(), 'l1-measures-')); }); afterAll(() => fs.rmSync(work, { recursive: true, force: true }));

describe('b48 l1: what the native decisions were measured on', () => {
  it('V5-16:322 every input class went through JavaScript, the shipped command and a Node-API addon, and the document shows these numbers', () => {
    const { rows, samples } = E.boundaries; expect(rows).toEqual(summarize(samples)); expect(rows.map((r) => `${r.cls} ${r.op}`)).toEqual(Object.keys(CLASSES).flatMap((c) => OPS.map((o) => `${c} ${o}`)));
    for (const r of rows) { expect(r.same, `${r.cls} ${r.op}`).toBe(true); for (const a of ARMS) expect(r[a].n).toBeGreaterThanOrEqual(9); expect(doc).toContain(`| ${r.cls} | ${r.op} | ${r.js.first} | ${r.cli.first} | ${r.addon.first} |`); }
    const saved = rows.map((r) => r.cli.first - r.addon.first); expect(Math.min(...saved)).toBeGreaterThan(3.9); expect(Math.max(...saved)).toBeLessThan(14); expect(doc).toContain('by about 4 to 14 ms per request');
  });

  it.skipIf(!resolveHostBinary())('V5-16:322 the shipped command and JavaScript still give the recorded answers for text, line ends, binary and oversized files', async () => {
    const dir = path.join(work, 'classes'); make(dir);
    for (const cls of ['short', 'unicode', 'crlf', 'binary', 'oversize']) for (const op of OPS) {
      const recorded = E.boundaries.samples.find((s) => s.cls === cls && s.op === op).digest;
      for (const arm of ['js', 'cli']) expect((await sample(arm, op, path.join(dir, cls))).digest, `${arm} ${cls} ${op}`).toBe(recorded);
    }
    expect((await sample('js', 'strip', path.join(dir, 'short'), null, (x) => `${x} `)).digest).not.toBe(E.boundaries.samples.find((s) => s.cls === 'short' && s.op === 'strip').digest);
  });

  it('V5-16:101 parsing, indexing, discovery, validation and the runner each have a current time, a hottest function and the most a rewrite of it could save', () => {
    const h = E.hotspots; expect(h.worth).toBe(WORTH); expect(Object.keys(h.workloads)).toEqual(Object.keys(WORKLOADS));
    for (const [name, w] of Object.entries(h.workloads)) { expect(w.samples.length, name).toBeGreaterThanOrEqual(9); expect(w.currentMs, name).toBe(median(w.samples.map((s) => s.ms))); expect(w.hot.top.length, name).toBeGreaterThan(0); expect(w.expected, name).toEqual(expected(w.currentMs, w.hot)); expect(w.expected.bestCaseMs).toBeLessThanOrEqual(w.currentMs); }
    // the one function worth a rewrite is the one that has a native batch; the runner and validation have none
    const worth = Object.entries(h.workloads).filter(([, w]) => w.expected.candidate); expect(worth.map(([n]) => n)).toEqual(['parsing']); expect(worth[0][1].hot.top[0].name).toBe('stripCommentsStringAware index-core.mjs');
  });

  it('V5-16:101 the same profile of the shipped scripts can be taken on any project', () => {
    const root = path.join(work, 'code'); fs.cpSync(path.join(REPO, 'template_project/.claude/ukit'), path.join(root, '.claude/ukit'), { recursive: true }); write(root, 'package.json', '{"name":"p","type":"module"}');
    for (let i = 0; i < 30; i += 1) write(root, `src/m${i}.js`, CLASSES.many[1](i).repeat(20));
    const out = hotspots(root, root, 1, path.join(work, 'prof'), ['parsing', 'discovery']); expect(Object.keys(out)).toEqual(['parsing', 'discovery']);
    expect(out.parsing.hot.top.map((t) => t.name).join()).toContain('index-core.mjs'); expect(out.parsing.expected).toEqual(expected(out.parsing.currentMs, out.parsing.hot));
  }, 60_000);

  it('V5-16:193 V5-16:389 naming a missing target was timed against the same install with the target present; remembering the answer saves too little to be added', async () => {
    const m = E.missingTarget; expect(m.adopt).toBe(ADOPT); expect(decide(m.step, m.command)).toEqual({ medians: m.medians, savedShare: m.savedShare, addCache: false });
    for (const arm of ['present', 'missing']) { expect(m.command.filter((s) => s.arm === arm).length).toBeGreaterThanOrEqual(9); expect(m.command.filter((s) => s.arm === arm).every((s) => s.binary === (arm === 'present'))).toBe(true); }
    expect(m.step.filter((s) => s.arm === 'missing').length).toBeGreaterThanOrEqual(60);
    // the rule can answer the other way: a slow diagnosis would have been worth remembering
    expect(decide(m.step.map((s) => (s.arm === 'missing' ? { ...s, ms: 60 } : s)), m.command).addCache).toBe(true);
    // the diagnosis itself, and that the shipped one keeps no memory: the target is installed as soon as the package has it
    const pkg = path.join(work, 'pkg'); const root = path.join(work, 'consumer'); fs.mkdirSync(root); const { targets, ...rest } = readJson(path.join(REPO, 'prebuilds/manifest.json')); const put = (t) => write(pkg, 'prebuilds/manifest.json', JSON.stringify({ ...rest, targets: t })); put({});
    const install = () => installNativePrebuild({ packageRoot: pkg, projectRoot: root, env: {} }); const first = await install(); expect(first).toMatchObject({ status: 'skipped', reason: 'prebuild-missing' }); expect(fs.readdirSync(root)).toEqual([]);
    const cached = remembering(installNativePrebuild, path.join(work, 'answer.json')); expect(await cached({ packageRoot: pkg, projectRoot: root, env: {} })).toEqual(first);
    if (!targets[first.key]) return;
    fs.cpSync(path.join(REPO, 'prebuilds', first.key), path.join(pkg, 'prebuilds', first.key), { recursive: true }); put(targets); expect(await install()).toMatchObject({ status: 'installed', key: first.key });
  });
});

describe('b48 l1: live registry use beside a local replay', () => {
  const R = evidence('v5-b48-l1-registry-native.json');
  it('V5-16:434 the published package was fetched from the registry, installed and used natively, and the local pack is reported as a replay', () => {
    expect(R.runs.map((r) => r.kind)).toEqual(['live-registry', 'local-replay']); for (const r of R.runs) expect(r.kind).toBe(kindOf(r.lock, R.published));
    const [live, replay] = R.runs; expect(live.lock).toEqual({ resolved: R.published.tarball, integrity: R.published.integrity }); expect(replay.packedFrom).toMatch(/^[0-9a-f]{40}$/); expect(live.packedFrom).toBeUndefined();
    for (const r of R.runs) { expect(Object.values(r.exits).every((c) => c === 0)).toBe(true); expect(r.binary.sha256).toBe(r.binary.manifestSha256); expect(r.binary.startedFrom).toHaveLength(1); expect(r.binary.startedFrom[0]).toMatch(/^\.claude\/ukit\/native\//); expect(r.native.length).toBeGreaterThan(1); expect(r.native.every((n) => n.ok && n.code === 0)).toBe(true); expect(r).toMatchObject({ nativeWhenOff: 0, sameIndex: true }); }
  });
  it('V5-16:434 a local file, another registry or a wrong checksum is never called live', () => {
    const { lock } = R.runs[0]; const p = R.published;
    expect([kindOf(lock, p), kindOf({ ...lock, integrity: 'sha512-x' }, p), kindOf({ ...lock, resolved: 'https://registry.example.com/x.tgz' }, p), kindOf({ resolved: lock.resolved }, {}), kindOf({ ...lock, resolved: 'file:../x.tgz' }, p), kindOf(null, p)]).toEqual(['live-registry', 'unverified', 'unverified', 'unverified', 'local-replay', 'unverified']);
  });
});
