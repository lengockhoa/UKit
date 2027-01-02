// @test-size medium
// Cap23 benchmark workloads (requirements 201, 203, 205-210, 220, 639, 745, 747, 750-752, 754): repository inventory, structured-data
// filtering, log and test-output aggregation (UVE-style), Sol Review evidence, interrupted-run recovery and a read-only run over the
// real UKit tree. Both arms come from one source, so the answers are compared; the Code Mode arm needs the native engine.
// Cases: 10
import './_env.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { precheckProgram } from '../../template_project/.claude/ukit/codemode/run.mjs';
import { DEFAULT_BUDGETS } from '../../template_project/.claude/ukit/codemode/contracts.mjs';
import { createBroker } from '../../template_project/.claude/ukit/codemode/broker.mjs';
import { WORKLOADS, buildFixture, runTraditional } from '../../scripts/codemode/baseline.mjs';
import { runBench } from '../../scripts/codemode/bench.mjs';
import { runRealTree } from '../../scripts/codemode/bench-real.mjs';
import { EXTRA_WORKLOADS, REAL_WORKLOADS } from '../../scripts/codemode/workloads-extra.mjs';

const ROOT = path.resolve('.');
let root; const answers = {};

beforeAll(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cm-wl-')));
  buildFixture(root, 20);
  for (const w of EXTRA_WORKLOADS) {
    const b = createBroker({ projectRoot: root, session: { sessionId: 'wl' }, config: { enabled: true, writes: false }, budgets: { ...DEFAULT_BUDGETS, maxToolCalls: 500 } });
    try { answers[w.id] = (await runTraditional(b, w)).answer; } finally { b.close(); }
  }
}, 60_000);
afterAll(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); });

describe('extra bench workloads', () => {
  it('cover repository inventory, config, structured data, logs, test output, comparison, metadata, Sol evidence and recovery', () => {
    expect(EXTRA_WORKLOADS.map((w) => w.id)).toEqual(['repo-inventory', 'config-inspection', 'structured-filter', 'log-aggregation', 'test-output-aggregation', 'deterministic-compare', 'metadata-extraction', 'sol-evidence', 'interrupted-recovery']);
    expect(WORKLOADS.slice(-EXTRA_WORKLOADS.length).map((w) => w.id)).toEqual(EXTRA_WORKLOADS.map((w) => w.id));
  });

  it('every Code Mode program (fixture and real tree) passes the static pre-check', () => {
    for (const w of [...EXTRA_WORKLOADS, ...REAL_WORKLOADS]) expect(precheckProgram(w.program, DEFAULT_BUDGETS), w.id).toBeNull();
  });

  it('repository inventory counts every src file by extension and directory', () => {
    const a = answers['repo-inventory'];
    expect(a.files).toBe(a.dirs.reduce((n, d) => n + d[1], 0));
    expect(Object.keys(a.ext).sort()).toEqual(['js', 'txt']);
    expect(a.ext.js.esm).toBe(a.ext.js.files); // every src/mod module starts with an import
  });

  it('structured-data, config and log workloads reduce to small deterministic answers', () => {
    expect(answers['config-inspection']).toEqual({ enabled: [['svc0', 8000], ['svc2', 8002], ['svc4', 8004]], memTotal: 128 * 21, featureB: ['svc0', 'svc3'] });
    expect(answers['structured-filter'].total).toBe(8 * 60);
    expect(answers['structured-filter'].owners.length).toBeGreaterThan(0);
    const lv = Object.fromEntries(answers['log-aggregation'].levels);
    expect(lv.INFO + lv.WARN + lv.ERROR).toBe(6 * 80);
    expect(answers['log-aggregation'].firstError[1]).toMatch(/^logs\/app-\d\.log:\d+$/);
  });

  it('test-output aggregation keeps every failure with its detail and a pointer that resolves to the raw line (634, 750, 752)', () => {
    const a = answers['test-output-aggregation'];
    expect(a.pass + a.fail).toBe(8 * 30);
    expect(a.failures.length).toBe(a.fail);
    expect(a.fail).toBeGreaterThan(0);
    for (const f of a.failures) {
      const [file, line] = [f.evidence.slice(0, f.evidence.lastIndexOf(':')), Number(f.evidence.slice(f.evidence.lastIndexOf(':') + 1))];
      const raw = fs.readFileSync(path.join(root, file), 'utf8').split('\n');
      expect(raw[line - 1]).toMatch(new RegExp(`^FAIL ${f.test.replace(/\./g, '\\.')} `));
      expect(f.detail.length).toBe(2);
      expect(f.detail[0]).toMatch(/^AssertionError: expected/);
    }
  });

  it('comparison, metadata, Sol evidence and recovery workloads give the expected reconciliation', () => {
    expect(answers['deterministic-compare']).toMatchObject({ compared: 10, differing: 3 });
    expect(answers['metadata-extraction'].docs).toBe(12);
    expect(answers['sol-evidence'].length).toBe(6);
    expect(answers['sol-evidence'][0].matches[0]).toMatch(/^src\/mod\/m00\.js:\d+$/);
    expect(answers['interrupted-recovery']).toEqual({ done: ['step-0', 'step-1', 'step-4', 'step-7'], resume: ['step-3', 'step-5', 'step-6'], repair: ['step-2'] });
  });

  it('the Code Mode arm equals the traditional arm for every extra workload (native engine present)', async () => {
    const report = await runBench({ files: 20, runs: 1, warmups: 0, workloads: EXTRA_WORKLOADS });
    expect(report.workloads.map((w) => w.id)).toEqual(EXTRA_WORKLOADS.map((w) => w.id));
    for (const w of report.workloads) {
      expect(w.correct.auto, w.id).toBe(true);
      if (report.engine.available) { expect(w.correct.codeMode, w.id).toBe(true); expect(w.codeMode.roundTrips).toBe(1); expect(w.traditional.roundTrips).toBeGreaterThan(2); }
    }
  }, 120_000);
});

describe('real UKit tree workloads (220)', () => {
  const liveStorage = () => { const dir = path.join(ROOT, '.ukit', 'storage', 'codemode'); const out = []; const walk = (d) => { let es = []; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of es) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else { const st = fs.statSync(f); out.push([f, st.size, st.mtimeMs]); } } }; walk(dir); const cfg = path.join(ROOT, '.ukit', 'storage', 'config.json'); if (fs.existsSync(cfg)) out.push([cfg, fs.statSync(cfg).mtimeMs]); return out; };

  it('target this repository: runtime inventory, test-case count, import graph and a grep aggregate', () => {
    expect(REAL_WORKLOADS.map((w) => w.id)).toEqual(['real-codemode-runtime-inventory', 'real-test-case-count', 'real-import-graph', 'real-export-grep']);
    expect(REAL_WORKLOADS.every((w) => w.real === true)).toBe(true);
  });

  it('runs both arms on the real tree without writing anything under it, and the answers agree', async () => {
    const before = liveStorage();
    const report = await runRealTree({ root: ROOT, runs: 1, warmups: 0 });
    expect(report.workloads.length).toBe(REAL_WORKLOADS.length);
    expect(report.allCorrect).toBe(true);
    expect(report.treeUnchanged === false).toBe(false); // null when git is unavailable
    expect(liveStorage()).toEqual(before);
    for (const w of report.workloads) { expect(w.traditional.bytesToContext).toBeGreaterThan(1000); if (report.engine.available) expect(w.codeMode.status).toBe('ok'); }
  }, 120_000);

  it('the real tree shows the expected reduction of bytes entering the context when the engine is present', async () => {
    const report = await runRealTree({ root: ROOT, runs: 1, warmups: 0, workloads: REAL_WORKLOADS.slice(0, 1) });
    const w = report.workloads[0];
    if (report.engine.available) expect(w.codeMode.bytesToContext * 10).toBeLessThan(w.traditional.bytesToContext);
    else expect(w.codeMode.status).toBe('unavailable');
  }, 60_000);
});
