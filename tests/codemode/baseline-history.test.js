// Cap23 requirements 032 and 033: retry frequency and tool-failure frequency are measured from the EXISTING history stores
// (execution ledger receipts, hook-latency rows) by scripts/codemode/history-baseline.mjs. Read-only. Cases: 9
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyzeReceipts, measureHistory } from '../../scripts/codemode/history-baseline.mjs';
import { cleanTemp, mkProject } from './_helpers.js';

afterEach(cleanTemp);

const R = (toolName, success, ts, extra = {}) => ({ toolName, success, ts, ...extra });

describe('analyzeReceipts (032, 033)', () => {
  it('counts nothing for a session with no failure', () => {
    expect(analyzeReceipts([R('Bash', true, 1), R('Bash', true, 2)])).toMatchObject({ receipts: 2, failures: 0, retries: 0 });
  });

  it('a repeat of a failed command is a retry; the success that ends the streak is that retry', () => {
    const a = analyzeReceipts([R('Bash', false, 1, { command: 'yarn t' }), R('Bash', false, 2, { command: 'yarn t' }), R('Bash', true, 3, { command: 'yarn t' })]);
    expect(a).toMatchObject({ receipts: 3, failures: 2, retries: 2 });
    expect(a.byTool.Bash).toEqual({ receipts: 3, failures: 2, retries: 2 });
  });

  it('a different command or tool after a failure is not a retry, and a new failure after a success starts over', () => {
    const a = analyzeReceipts([R('Bash', false, 1, { command: 'a' }), R('Bash', true, 2, { command: 'b' }), R('Edit', true, 3), R('Bash', true, 4, { command: 'a' }), R('Bash', false, 5, { command: 'a' })]);
    expect(a).toMatchObject({ failures: 2, retries: 1 });
  });

  it('counts a non-zero exit code as a failure and ignores a null exit code; orders by time', () => {
    const a = analyzeReceipts([R('Bash', undefined, 9, { exitCode: 0 }), R('Bash', undefined, 1, { exitCode: 2, command: 'x' }), R('Bash', undefined, 2, { exitCode: null, command: 'x' })]);
    expect(a).toMatchObject({ receipts: 3, failures: 1, retries: 1 });
  });

  it('skips rows that are not receipts and tolerates a non-array', () => {
    expect(analyzeReceipts([null, 5, { success: false }, R('Bash', false, 1)])).toMatchObject({ receipts: 1, failures: 1 });
    expect(analyzeReceipts(undefined)).toMatchObject({ receipts: 0, failures: 0, retries: 0 });
  });
});

describe('measureHistory (032, 033)', () => {
  it('reports absent stores as not found with zero rates, never an error or an estimate', () => {
    const { root } = mkProject();
    const m = measureHistory(root);
    expect(m.sources.execLedger.found).toBe(false);
    expect(m.sources.hookLatency.found).toBe(false);
    expect(m.toolFailure).toMatchObject({ receipts: 0, failures: 0, retries: 0, failureRate: 0, retryRate: 0 });
    expect(m.label).toMatch(/existing local UKit history stores/);
  });

  it('aggregates ledgers across sessions and hook outcomes, skipping corrupt files and rows', () => {
    const { root } = mkProject({
      '.ukit/storage/cache/exec-ledger/a.json': JSON.stringify({ receipts: [R('Bash', false, 1, { command: 'c' }), R('Bash', true, 2, { command: 'c' })] }),
      '.ukit/storage/cache/exec-ledger/b.json': JSON.stringify({ receipts: [R('Bash', true, 1), R('Edit', true, 2)] }),
      '.ukit/storage/cache/exec-ledger/broken.json': '{not json',
      '.ukit/storage/cache/hook-latency/s.jsonl': '{"outcome":"ok"}\n{"outcome":"timeout"}\nnot json\n{"outcome":"exit-code"}\n{"outcome":"ok"}\n',
    });
    const m = measureHistory(root);
    expect(m.sources.execLedger).toMatchObject({ found: true, sessions: 2 });
    expect(m.toolFailure).toMatchObject({ receipts: 4, failures: 1, retries: 1, failureRate: 0.25, retryRate: 0.25 });
    expect(m.toolFailure.byTool.Edit).toEqual({ receipts: 1, failures: 0, retries: 0 });
    expect(m.hookOutcomes).toMatchObject({ rows: 4, nonOk: 2, nonOkRate: 0.5, outcomes: { ok: 2, timeout: 1, 'exit-code': 1 } });
  });

  it('states its definitions and that the ledger holds receipts, not every tool call', () => {
    const m = measureHistory(mkProject().root);
    expect(m.definitions.retry).toMatch(/earlier failed receipt/);
    expect(m.caveat).toMatch(/not every tool call/);
  });

  it('writes nothing: the project tree is identical afterwards', () => {
    const { root } = mkProject({ '.ukit/storage/cache/exec-ledger/a.json': JSON.stringify({ receipts: [R('Bash', false, 1)] }) });
    const list = () => { const out = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else out.push([f, fs.statSync(f).mtimeMs, fs.statSync(f).size]); } }; walk(root); return out; };
    const before = list();
    measureHistory(root);
    expect(list()).toEqual(before);
  });
});
