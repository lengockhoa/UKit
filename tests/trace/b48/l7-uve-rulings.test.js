// Conditions whose answer is a measured decision: the record it rests on is read here, next to the shipped setting that follows from it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';
import { coordinatorEnabled } from '../../../template_project/.claude/ukit/index/uve-resources.mjs';
import { DEFAULTS } from '../../../template_project/.claude/ukit/index/test-batches.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const json = (f) => JSON.parse(read(`docs/release/evidence/${f}`));
const middle = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];

describe('scale', () => {
  const run = json('v5-b48-l2-scale.json').current;
  it('UVE:011 UVE:386 the shipped commands verified projects of 1,121 to 110,516 cases, each case collected by the real framework', () => {
    expect(run.sizes.map((s) => s.cases)).toEqual([1121, 5541, 11066, 27641, 55266, 110516]);
    for (const s of run.sizes) {
      expect(s.scenarios.coldRun.verdict).toBe('PASS');
      expect(s.scenarios.isolatedRun.wallMs).toBeLessThan(s.scenarios.coldRun.wallMs / 5); // a small change does not cost a full run at any size
    }
    // the case can be repeated: the size is an argument of a kept script
    expect(run.command).toMatch(/^node scripts\/bench\/uve-scale-shipped\.mjs --sizes [\d,]*100000/); expect(fs.existsSync(path.join(ROOT, 'scripts/bench/uve-scale-shipped.mjs'))).toBe(true);
  });

  it('UVE:010 at one suite size the cost follows what the change reaches, and at one reach it does not follow the suite size', () => {
    for (const s of run.sizes.slice(0, 3)) {
      const { isolatedRun: narrow, moduleRun: broad, sharedRun: all } = s.scenarios;
      expect(narrow.required).toBeLessThan(broad.required); expect(broad.required).toBeLessThan(all.required);
      expect(narrow.wallMs * 2.5, String(s.cases)).toBeLessThan(broad.wallMs); expect(broad.wallMs * 2).toBeLessThan(all.wallMs);
    }
    const narrow = run.sizes.map((s) => s.scenarios.isolatedRun); expect(new Set(narrow.map((n) => n.required))).toEqual(new Set([5]));
    const cost = (s) => s.scenarios.isolatedRun.cpuS; const [small, large] = [run.sizes[0], run.sizes.at(-1)]; // 99 times the cases
    expect(large.cases / small.cases).toBeGreaterThan(90); expect(cost(large) / cost(small)).toBeLessThan(5);
    // where it does not hold today: this repository's own tests start processes and list folders, so a change there still runs nearly all of them
    expect(read('docs/release/uve-scale.md')).toMatch(/UKit repository itself[^\n]*every test file/);
  });

  it('UVE:399 both time targets are met where the measured workloads permit it, and the workload that does not is named', () => {
    for (const s of run.sizes) for (const k of ['isolatedRun', 'localizedRun']) if (s.scenarios[k]) expect(s.scenarios[k].wallMs + s.scenarios[k].indexUpdate.wallMs, `${k} ${s.cases}`).toBeLessThan(60_000);
    const at = run.sizes.find((s) => s.cases === 11066); expect(at.scenarios.coldRun.wallMs).toBeLessThan(600_000); expect(at.scenarios.sharedRun.wallMs).toBeLessThan(600_000);
    expect(read('docs/release/uve-scale.md')).toMatch(/UKit repository itself[^\n]*12\.8 to 14\.3 minutes/);
  });

  it('UVE:559 after a first analysis, a small change is analysed for a fraction of the cost', () => {
    const big = run.sizes.at(-1).scenarios; const first = run.sizes.at(-1).indexFull.wallMs + big.coldPlan.wallMs;
    const later = big.localizedPlan.wallMs + big.localizedPlan.indexUpdate.wallMs;
    expect(later).toBeLessThan(first / 10);
    const own = json('uve-analysis-cost.json'); expect(own.testFiles).toBeGreaterThan(2500); expect(own.changes.length).toBeGreaterThanOrEqual(3); // this repository, 2,825 test files
    for (const c of own.changes) { expect([c.indexExit, c.verdict]).toEqual([0, 'PLANNED']); expect(c.totalMs, c.changed).toBeLessThan(own.first.totalMs * 0.75); }
  });
});

describe('settings that follow a measurement', () => {
  it('UVE:271 grouping by shared fixture was measured, saved nothing, and is therefore an option that is off', () => {
    const { arms, runs } = json('uve-affinity-arms-2026-12-09.json');
    const [apart, grouped] = [arms['file-isolation'], arms['fixture-affinity']];
    for (const a of [apart, grouped]) expect(a.verdicts).toEqual(['PASS', 'PASS', 'PASS']);
    expect(runs.length).toBeGreaterThanOrEqual(9); expect(grouped.medianMs).toBeGreaterThanOrEqual(apart.medianMs);
    expect(DEFAULTS.fixtureAffinity).toBe(false);
    expect(read('template_project/.claude/ukit/index/test-batches.mjs')).toContain('--fixture-affinity'); // a project where it does save time can ask for it
  });

  it('UVE:702 the setting in use is the one with the shortest wall time, not the one that starts the most work or holds the processor down', () => {
    const { schedule } = json('v5-b48-l1-schedule-bench.json');
    const of = (name, key) => middle(schedule.filter((r) => r.arm === name).map((r) => r[key]));
    for (const other of ['sequential', 'scheduler']) expect(of('fixed', 'wallMs'), other).toBeLessThan(of(other, 'wallMs') / 2);
    expect(of('fixed', 'cpuS')).toBeLessThan(of('scheduler', 'cpuS')); // the shorter run did not pay with more processor time
    const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'l7-rulings-')); // a project that asked for nothing
    try { expect(coordinatorEnabled(bare, {})).toBe(false); expect(coordinatorEnabled(bare, { UKIT_UVE_RESOURCE_COORDINATOR: '1' })).toBe(true); } finally { fs.rmdirSync(bare); } // it cost wall time in this record: asked for, not imposed
  });
});

describe('kept small on purpose', () => {
  it('UVE:068 the kernel stays a program: the Node addon was built, gave the same answers, saved a few milliseconds and cost more upkeep', () => {
    const r = json('uve-boundary.json'); expect(r.sameAnswer).toEqual({ program: true, addon: true, handshakes: true }); expect(r.rounds).toBeGreaterThanOrEqual(30);
    const { newNodeProcess: fresh, runningNode: warm, upkeep } = r;
    expect(fresh.program.medianMs - fresh.addon.medianMs).toBeLessThan(5); expect(warm.programHandshake.medianMs - warm.addonHandshake.medianMs).toBeLessThan(5);
    expect(upkeep.crates.addon).toBeGreaterThan(upkeep.crates.program * 1.5);
    const text = read('docs/design/UVE-KERNEL-DECISIONS.md').split('## Program or Node addon')[1].split('\n## ')[0];
    for (const n of [fresh.program.medianMs, fresh.addon.medianMs, warm.programSmall.medianMs, warm.addonSmall.medianMs]) expect(text).toContain(`${n.toFixed(1)} ms`);
    expect(text).toContain(`| ${upkeep.crates.program} | ${upkeep.crates.addon} |`); expect(text).toContain('decision: program');
    for (const c of ['ukit-core', 'ukit-native']) expect(read(`native/crates/${c}/Cargo.toml`)).not.toMatch(/napi|cdylib/);
    expect(JSON.parse(read('package.json')).files.some((f) => f.startsWith('native'))).toBe(false); // the trial is not shipped
  });

  it('UVE:459 the clean-up checks are steps of every release, and publishing only accepts a run that has all of them', () => {
    const labels = releaseSteps.map((s) => s.label);
    for (const re of [/^Test design audit/, /^Dead-code check/, /^Rendered instructions up to date/, /^Live documentation preflight/, /^Skill audit/, /^Core test suite/]) expect(labels.some((l) => re.test(l)), String(re)).toBe(true);
    expect(releaseSteps.some((s) => s.optional || s.skip)).toBe(false);
    expect(JSON.parse(read('package.json')).scripts.prepublishOnly).toMatch(/publish-guard/);
  });

  it('UVE:544 the engine is one file graph with a hash and a serialisation library, not a framework for incremental computation', () => {
    const cargo = ['ukit-core', 'ukit-native'].map((c) => read(`native/crates/${c}/Cargo.toml`));
    expect(fs.readdirSync(path.join(ROOT, 'native/crates')).filter((d) => !d.startsWith('.')).sort()).toEqual(['ukit-codemode', 'ukit-core', 'ukit-native']); // ukit-codemode (Capability 23) is the QuickJS engine of the `codemode` op; it is not part of the file-graph kernel checked below
    const deps = cargo.flatMap((t) => t.split(/^\[dependencies\]$/m)[1].split(/^\[/m)[0].match(/^[\w-]+(?= *=)/gm));
    expect([...new Set(deps)].sort()).toEqual(['serde', 'serde_json', 'sha2', 'ukit-codemode', 'ukit-core']); // the binary crate links the code-mode engine; the kernel crates take no other library
    const src = fs.readdirSync(path.join(ROOT, 'native/crates/ukit-core/src')).map((f) => read(`native/crates/ukit-core/src/${f}`)).join('\n');
    expect(src).not.toMatch(/^\s*(pub )?trait |macro_rules!/m); // no general query layer: plain functions over plain data
    expect(src.split('\n').length).toBeLessThan(8000);
    expect(read('docs/design/UVE-KERNEL-DECISIONS.md')).toContain('no general query framework is built or adopted');
  });
});
