// @test-size large
// b48 lane 5: a chosen change is reassessed when it grows (V5-11, V5-13, V5-15, V5-16); the drive is l5-reassess.js.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkBase, packPrefix, project, write } from './l5-installed.js';
import { areasOf, expectReassessed, growAreas, decide, mission, plan, stale } from './l5-reassess.js';

const AREAS = areasOf([
  ['V5-13:051', 'caller and ownership inventory', 'template_project/.claude/ukit/index/lib/index-core.mjs'],
  ['V5-13:112', 'managed retirement and migration', 'src/core/retireLegacyStopHooks.js'],
  ['V5-15:051', 'project and master binding', 'src/core/memory/projectIdentity.js'],
  ['V5-16:112', 'end-to-end hotspot profiling', 'scripts/bench/native-trace-decision.mjs'],
  ['V5-11:173', 'actual owner publication authority', 'template_project/.claude/ukit/runtime/mission/plan.mjs'],
]);
let base; let prefix; let seen;
beforeAll(() => { base = mkBase('reassess'); prefix = packPrefix(base); seen = growAreas(base, prefix, AREAS); }, 900_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

describe('b48 l5: the chosen change is reassessed when it grows', () => {
  it('V5-13:051 the change chosen for caller and ownership inventory is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[0]));
  it('V5-13:112 the change chosen for managed retirement and migration is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[1]));
  it('V5-15:051 the change chosen for project and master binding is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[2]));
  it('V5-16:112 the change chosen for end-to-end hotspot profiling is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[3]));
  it('V5-11:173 the change chosen for actual owner publication authority is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[4]));

  it('a lifted exclusion, a dropped gate and an added effect widen authority; narrowing it, losing a caller and a rejected option do not', () => {
    const root = project(base, 'small', { 'package.json': '{"name":"x","type":"module"}', 'a.js': 'export const a = 1;\n', 'b.js': "import { a } from './a.js';\nexport const b = a;\n" }, prefix);
    mission(prefix, root, 'capture', 'Change a.js.');
    plan(prefix, root, { effects: ['commit'], exclusions: ['docs/private', 'secrets'], releaseGates: ['release-verify', 'review'] });
    decide(prefix, root, 'D1', 'change a', '--files', 'a.js'); decide(prefix, root, 'D2', 'rewrite a', '--files', 'a.js', '--rejected'); decide(prefix, root, 'D3', 'no files named');
    fs.unlinkSync(path.join(root, 'b.js')); plan(prefix, root, { effects: [], exclusions: ['docs/private', 'secrets', 'more'], releaseGates: ['release-verify', 'review', 'tests'] });
    expect(stale(prefix, root)).toEqual({});
    plan(prefix, root, { effects: ['commit', 'push'], exclusions: ['secrets'], releaseGates: ['review'] });
    expect(stale(prefix, root)).toEqual({ D1: ['authority-widened: gate release-verify dropped, effect push, exclusion docs/private lifted'] });
  }, 120_000);

  it('V5-16:173 a new prebuilt target or a lifted platform limit names the decision for reassessment; a dropped target or a new limit does not', () => {
    const root = project(base, 'matrix', { 'package.json': '{"name":"x","type":"module","os":["darwin","linux"]}', 'a.js': 'export const a = 1;\n', 'prebuilds/darwin-arm64/x': '1', 'prebuilds/linux-x64-gnu/x': '1' }, prefix);
    mission(prefix, root, 'capture', 'Ship the prebuilt matrix.'); plan(prefix, root); decide(prefix, root, 'D1', 'ship two targets', '--files', 'a.js');
    fs.rmSync(path.join(root, 'prebuilds/linux-x64-gnu'), { recursive: true }); write(root, 'package.json', '{"name":"x","type":"module","os":["darwin"],"cpu":["arm64"]}');
    expect(stale(prefix, root)).toEqual({}); // fewer targets, one more limit
    write(root, 'prebuilds/win32-arm64/x', '1'); expect(stale(prefix, root)).toEqual({ D1: ['support-added: the project now also supports prebuilt win32-arm64'] });
    write(root, 'package.json', '{"name":"x","type":"module"}'); expect(stale(prefix, root)).toEqual({ D1: ['support-added: the project now also supports os any, prebuilt win32-arm64'] });
    decide(prefix, root, 'D2', 'ship the wider matrix', '--files', 'a.js'); expect(Object.keys(stale(prefix, root))).toEqual(['D1']); // decided on the wider list
  }, 120_000);

  it('a file outside the project is refused, and callers that could not be read are never reported as new', () => {
    const root = project(base, 'blind', { 'package.json': '{"name":"x","type":"module"}', 'a.js': 'export const a = 1;\n' }, prefix);
    mission(prefix, root, 'capture', 'Change a.js.'); plan(prefix, root);
    const out = mission(prefix, root, 'plan', 'decision', 'D1', 'x', '--files', '../a.js');
    expect([out.code, out.out.includes('file-outside-project')]).toEqual([1, true]);
    fs.rmSync(path.join(root, '.cache'), { recursive: true, force: true }); fs.writeFileSync(path.join(root, '.cache'), 'not a folder'); // no index can be built
    decide(prefix, root, 'D1', 'change a', '--files', 'a.js');
    fs.unlinkSync(path.join(root, '.cache')); write(root, 'b.js', "import { a } from './a.js';\nexport const b = a;\n");
    expect(stale(prefix, root)).toEqual({});
  }, 120_000);
});
