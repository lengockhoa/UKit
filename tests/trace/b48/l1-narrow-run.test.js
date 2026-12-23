// The same narrow change at growing repository sizes, as recorded by scripts/bench/uve-scale-run.mjs --narrow, and the project it runs in.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';
import { measureNarrow, declareInputs, prepare } from '../../../scripts/bench/uve-scale-run.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l1-narrow-run.json'), 'utf8'));
const temp = async (use) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l1-narrow-')); try { return await use(path.join(dir, 'p')); } finally { fs.rmSync(dir, { recursive: true, force: true }); } };

describe('one narrow change in projects of growing size', () => {
  it('UVE:400 ten times the tests: the same four files run and the time stays about the same, while a full run grows with the project', () => {
    const rows = doc.results; expect(rows.map((r) => r.cases)).toEqual([1000, 5000, 10000]);
    for (const r of rows) {
      expect(r.testFiles * doc.casesPerFile).toBe(r.cases); expect(r.declared).toBe(r.testFiles / 10);
      for (const s of Object.values(r.steps)) { expect([s.verdict, s.error, s.run.status, s.index.status, s.gateOpen, s.forcedAll]).toEqual(['PASS', null, 0, 0, true, null]); expect(s.feedbackMs).toBe(s.index.wallMs + s.run.wallMs); }
      expect(r.steps['cold-cache'].files.executed).toBe(r.testFiles); expect(r.steps['warm-unchanged'].files.executed).toBe(0);
      expect(r.steps['narrow-change'].changed).toHaveLength(1);
      expect(r.steps['narrow-change'].files).toEqual({ executed: r.reach, cached: r.testFiles - r.reach, unaffected: 0, required: 0 }); expect(r.steps['narrow-change'].casesRun).toBe(4 * doc.casesPerFile);
    }
    const growth = (name, f) => f(rows.at(-1).steps[name]) / f(rows[0].steps[name]);
    for (const f of [(s) => s.feedbackMs, (s) => s.run.cpuS]) { expect(growth('cold-cache', f)).toBeGreaterThan(5); expect(growth('narrow-change', f)).toBeLessThan(2); }
  });

  it.runIf(process.platform === 'darwin')('UVE:400 the measured project declares the fixture of every file that reads one, and a change that four files import runs those four through the shipped command', async () => {
    await temp(async (root) => {
      const row = await measureNarrow(root, 400, { ...process.env, UKIT_NATIVE_BIN: resolveHostBinary() }); expect([row.testFiles, row.declared, row.reach]).toEqual([20, 2, 4]);
      const { evidenceContracts } = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/test-batches.json'), 'utf8'));
      for (const [file, c] of Object.entries(evidenceContracts)) { const text = fs.readFileSync(path.join(root, file), 'utf8'); expect(text).toContain('readFileSync'); expect(c.inputs).toHaveLength(1); expect(text).toContain(`'../${c.inputs[0]}'`); }
      const { 'cold-cache': cold, 'narrow-change': narrow } = row.steps;
      expect([cold.verdict, cold.files.executed, narrow.verdict]).toEqual(['PASS', 20, 'PASS']);
      const [target] = narrow.changed; const importers = fs.readdirSync(path.join(root, 'tests')).filter((n) => n.endsWith('.test.js') && fs.readFileSync(path.join(root, 'tests', n), 'utf8').includes(`'../${target}'`));
      expect(importers).toHaveLength(4); expect([row.steps['warm-unchanged'].files.executed, narrow.files.executed, narrow.casesRun]).toEqual([0, 4, 80]);
    });
  }, 120_000);

  it('UVE:400 files that read nothing declare nothing', async () => {
    await temp((root) => {
      prepare(root, 400); const plain = path.join(root, 'tests');
      for (const n of fs.readdirSync(plain)) if (fs.readFileSync(path.join(plain, n), 'utf8').includes('readFileSync')) fs.rmSync(path.join(plain, n));
      expect(declareInputs(root)).toBe(0);
    });
  });
});
