// @test-size large
// b48 lane 5: a chosen change is reassessed when it grows (V5-01, V5-08); the drive is l5-reassess.js.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { mkBase, packPrefix } from './l5-installed.js';
import { areasOf, expectReassessed, growAreas } from './l5-reassess.js';

const M = 'template_project/.claude/ukit/runtime/mission';
const AREAS = areasOf([
  ['V5-01:051', 'installed admission', 'template_project/.claude/ukit/runtime/sol-review.mjs'],
  ['V5-01:112', 'trust and partial intake', `${M}/journal.mjs`],
  ['V5-01:173', 'owner steering', `${M}/graph.mjs`],
  ['V5-01:234', 'end-to-end closure', `${M}/closure.mjs`],
  ['V5-08:051', 'durable task identity', `${M}/store.mjs`],
  ['V5-08:112', 'foreign and stale receipts', `${M}/plan.mjs`],
  ['V5-08:173', 'STOP across session changes', `${M}/goal.mjs`],
  ['V5-08:234', 'end-to-end recovery and completion', `${M}/restore.mjs`],
]);
let base; let prefix; let seen;
beforeAll(() => { base = mkBase('reassess2'); prefix = packPrefix(base); seen = growAreas(base, prefix, AREAS); }, 900_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

describe('b48 l5: the chosen change is reassessed when it grows', () => {
  it('V5-01:051 the change chosen for installed admission is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[0]));
  it('V5-01:112 the change chosen for trust and partial intake is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[1]));
  it('V5-01:173 the change chosen for owner steering is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[2]));
  it('V5-01:234 the change chosen for end-to-end closure is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[3]));
  it('V5-08:051 the change chosen for durable task identity is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[4]));
  it('V5-08:112 the change chosen for foreign and stale receipts is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[5]));
  it('V5-08:173 the change chosen for STOP across session changes is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[6]));
  it('V5-08:234 the change chosen for end-to-end recovery and completion is named for reassessment once it gains a caller, a public function or owner authority', () => expectReassessed(seen, AREAS[7]));
});
