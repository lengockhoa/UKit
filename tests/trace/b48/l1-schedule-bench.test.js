// What scripts/bench/uve-schedule-bench.mjs measured: three projects one after the other, with fixed workers and under the
// shared worker budget, and one project in small and large batches. Favourable or not, the figures stand as recorded.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { CASES, FILES, WORKERS, project } from '../../../scripts/bench/uve-schedule-bench.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l1-schedule-bench.json'), 'utf8'));
const temps = [];
afterAll(() => temps.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const middle = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const arm = (name) => doc.schedule.filter((r) => r.arm === name);
const batches = (size, scene) => doc.batches.filter((r) => r.batchFiles === size && r.scene === scene);
/** Every run of an arm passed all cases, so the arms did the same work. */
const sound = (rows, projects) => { expect(rows.map((r) => r.rep)).toEqual([1, 2, 3]); for (const r of rows) { expect(r.status).toBe(0); expect(r.runs.map((x) => [x.verdict, x.passed])).toEqual(Array(projects).fill(['PASS', FILES * CASES])); } };

describe('three projects at the same time', () => {
  it('UVE:280 the shared worker budget was measured against one-after-the-other and fixed workers in the same session', () => {
    for (const n of ['sequential', 'fixed', 'scheduler']) sound(arm(n), 3);
    const workers = (n) => new Set(arm(n).flatMap((r) => r.runs.map((x) => x.workers))); const wall = (n) => middle(arm(n).map((r) => r.wallMs));
    expect([...workers('sequential')]).toEqual([1]); expect([...workers('fixed')]).toEqual([WORKERS]);
    for (const x of arm('scheduler').flatMap((r) => r.runs)) { expect(x.lease).toMatch(/^load [\d.]+ > /); expect(x.workers).toBeLessThan(WORKERS); } // the machine was busy: it gave out fewer workers
    for (const n of ['sequential', 'fixed']) expect(arm(n).flatMap((r) => r.runs).every((x) => x.lease === null)).toBe(true);
    // the outcome: faster than one after the other, slower than fixed workers, with less memory than those
    expect(wall('scheduler')).toBeLessThan(wall('sequential')); expect(wall('scheduler')).toBeGreaterThan(wall('fixed'));
    expect(middle(arm('scheduler').map((r) => r.treeRssPeakMB))).toBeLessThan(middle(arm('fixed').map((r) => r.treeRssPeakMB)));
    expect(new Set(doc.schedule.slice(0, 3).map((r) => r.arm)).size).toBe(3); // arms alternate, so other load hits all of them
  });

  it('UVE:340 parallel runs were ready several times earlier, without memory pressure, a failure or extra processor time', () => {
    for (const rep of [1, 2, 3]) {
      const [one, many] = ['sequential', 'fixed'].map((n) => arm(n).find((r) => r.rep === rep)); const last = (r) => Math.max(...r.runs.map((x) => x.readyMs));
      expect(last(one) / last(many)).toBeGreaterThan(4); expect(many.cpuS).toBeLessThan(one.cpuS);
      expect(many.worstPressure).toBe('normal'); expect(many.lowestAvailableMb).toBeGreaterThan(many.treeRssPeakMB);
    }
    sound(arm('sequential'), 3); sound(arm('fixed'), 3);
  });
});

describe('small and large batches', () => {
  it('UVE:648 batches of 2 and of 24 files were measured cold, warm and with a shared fixture', () => {
    const wall = {};
    for (const size of [2, FILES]) for (const scene of ['cold', 'warm', 'shared-fixture']) {
      const rows = batches(size, scene); sound(rows, 1); expect(rows.every((r) => r.runs[0].batches === FILES / size && r.runs[0].workers === 1)).toBe(true);
      wall[`${size} ${scene}`] = middle(rows.map((r) => r.wallMs));
    }
    for (const scene of ['cold', 'warm', 'shared-fixture']) expect(wall[`${FILES} ${scene}`], scene).toBeLessThan(wall[`2 ${scene}`]); // fewer processes to start
    for (const size of [2, FILES]) expect(wall[`${size} shared-fixture`] - wall[`${size} cold`]).toBeGreaterThan(5000); // vitest loads the helper for every file again
  });

  it('UVE:648 the measured projects differ only in the shared helper and the worker budget', () => {
    const make = (o) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uve-sb-'))); temps.push(d); return project(d, o); };
    const [plain, shared, coordinated] = [{}, { shared: true }, { coordinated: true }].map(make); const read = (d, f) => fs.readFileSync(path.join(d, f), 'utf8');
    for (let i = 0; i < FILES; i += 1) {
      const f = `tests/f${i}.test.js`; expect(read(plain, f).match(/\bit\(/g)).toHaveLength(CASES); expect(read(coordinated, f)).toBe(read(plain, f));
      expect(read(shared, f)).toBe(read(plain, f).replace('const db = { rows: 3 };', "import { db } from './helpers/db.js';"));
    }
    const flag = (d) => JSON.parse(read(d, '.ukit/storage/config.json')).uve.resourceCoordinator; expect([plain, shared, coordinated].map(flag)).toEqual([false, false, true]);
    expect([doc.project.files, doc.project.cases, doc.workersAsked]).toEqual([FILES, FILES * CASES, WORKERS]);
  });
});
