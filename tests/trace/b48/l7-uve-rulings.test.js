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
  it('UVE:459 the clean-up checks are steps of every release, and publishing only accepts a run that has all of them', () => {
    const labels = releaseSteps.map((s) => s.label);
    for (const re of [/^Test design audit/, /^Dead-code check/, /^Rendered instructions up to date/, /^Live documentation preflight/, /^Skill audit/, /^Core test suite/]) expect(labels.some((l) => re.test(l)), String(re)).toBe(true);
    expect(releaseSteps.some((s) => s.optional || s.skip)).toBe(false);
    expect(JSON.parse(read('package.json')).scripts.prepublishOnly).toMatch(/publish-guard/);
  });

  it('UVE:544 the engine is one file graph with a hash and a serialisation library, not a framework for incremental computation', () => {
    const cargo = ['ukit-core', 'ukit-native'].map((c) => read(`native/crates/${c}/Cargo.toml`));
    expect(fs.readdirSync(path.join(ROOT, 'native/crates')).filter((d) => !d.startsWith('.')).sort()).toEqual(['ukit-core', 'ukit-native']);
    const deps = cargo.flatMap((t) => t.split(/^\[dependencies\]$/m)[1].split(/^\[/m)[0].match(/^[\w-]+(?= *=)/gm));
    expect([...new Set(deps)].sort()).toEqual(['serde', 'serde_json', 'sha2', 'ukit-core']);
    const src = fs.readdirSync(path.join(ROOT, 'native/crates/ukit-core/src')).map((f) => read(`native/crates/ukit-core/src/${f}`)).join('\n');
    expect(src).not.toMatch(/^\s*(pub )?trait |macro_rules!/m); // no general query layer: plain functions over plain data
    expect(src.split('\n').length).toBeLessThan(8000);
    expect(read('docs/design/UVE-KERNEL-DECISIONS.md')).toContain('no general query framework is built or adopted');
  });
});
