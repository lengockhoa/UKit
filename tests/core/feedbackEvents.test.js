import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { collectFeedbackEvents } from '../../src/diagnostics/feedbackEvents.js';
import { isLedgerFilename, listLedgerFiles, LEDGER_DIR_REL } from '../../src/diagnostics/ledgerFiles.js';

let tmpDir;
let cacheDir;
let ledgerDir;

async function writeAudit(entries) {
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.writeFile(
    path.join(cacheDir, 'route-audit.json'),
    JSON.stringify({ entries }),
  );
}

async function writeLedger(name, obj) {
  await fs.mkdir(ledgerDir, { recursive: true });
  await fs.writeFile(path.join(ledgerDir, name), JSON.stringify(obj));
}

async function writeManual(lines) {
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.writeFile(path.join(cacheDir, 'feedback-manual.jsonl'), lines.join('\n') + '\n');
}

function auditEntry(overrides = {}) {
  return {
    ts: Date.UTC(2026, 8, 20),
    source: 'route-task',
    requestKey: 'route-v3:aaa',
    taskType: 'bugfix',
    executionMode: 'local-fix',
    repeatCount: 0,
    rescueMode: null,
    ...overrides,
  };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-feedback-events-'));
  cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
  ledgerDir = path.join(cacheDir, 'exec-ledger');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('ledgerFiles shared helper', () => {
  it('exports isLedgerFilename / listLedgerFiles / LEDGER_DIR_REL', async () => {
    expect(typeof isLedgerFilename).toBe('function');
    expect(typeof listLedgerFiles).toBe('function');
    expect(LEDGER_DIR_REL).toBe(path.join('.ukit', 'storage', 'cache', 'exec-ledger'));
    expect(isLedgerFilename('a.json')).toBe(true);
    expect(isLedgerFilename('gate-crash-counter.json')).toBe(false);
    expect(isLedgerFilename('x.journal.json')).toBe(false);
    expect(isLedgerFilename('x.quarantine.json')).toBe(false);
    expect(isLedgerFilename('a.txt')).toBe(false);
    await writeLedger('one.json', {});
    const names = await listLedgerFiles(ledgerDir, 10);
    expect(names).toEqual(['one.json']);
  });
});

describe('collectFeedbackEvents', () => {
  it('derives a rescue event from audit rescueMode', async () => {
    await writeAudit([
      auditEntry({ rescueMode: 'verify-fail', requestKey: 'route-v3:rescue1' }),
    ]);
    const result = await collectFeedbackEvents(tmpDir);
    const rescue = result.events.find((e) => e.kind === 'rescue');
    expect(rescue).toBeTruthy();
    expect(rescue.detail).toBe('verify-fail');
    expect(rescue.source).toBe('derived');
    expect(result.byKind.rescue).toBe(1);
  });

  it('derives a re-route event for consecutive same-routeFingerprint entries with different mode', async () => {
    const fp = 'routefp-1';
    // audit is newest-first: index 0 is the later entry
    await writeAudit([
      auditEntry({
        ts: Date.UTC(2026, 8, 20, 1),
        requestKey: 'route-v3:rr2',
        routeFingerprint: fp,
        promptFingerprint: 'prompt-same',
        executionMode: 'shared-edit',
      }),
      auditEntry({
        ts: Date.UTC(2026, 8, 20, 0),
        requestKey: 'route-v3:rr1',
        routeFingerprint: fp,
        promptFingerprint: 'prompt-same',
        executionMode: 'local-fix',
      }),
    ]);
    const result = await collectFeedbackEvents(tmpDir);
    const reroute = result.events.find((e) => e.kind === 're-route');
    expect(reroute).toBeTruthy();
    expect(reroute.detail).toBe('local-fix→shared-edit');
    expect(reroute.routeFingerprint).toBe(fp);
    expect(result.byKind['re-route']).toBe(1);
  });


  // C85 TASK-C85-018 (BL-018) case 3: the re-route join is routeFingerprint,
  // not promptFingerprint + targetFile — same prompt retargeted onto a
  // different route fingerprint is a DIFFERENT symptom, never a re-route and
  // never counted toward the fix loop.
  it('does not join re-routes across different routeFingerprints — same prompt, different fingerprint is a different symptom', async () => {
    await writeAudit([
      auditEntry({
        ts: Date.UTC(2026, 8, 20, 1),
        requestKey: 'route-v3:rrB',
        routeFingerprint: 'routefp-B',
        promptFingerprint: 'prompt-same',
        targetFile: 'src/a.js',
        executionMode: 'shared-edit',
      }),
      auditEntry({
        ts: Date.UTC(2026, 8, 20, 0),
        requestKey: 'route-v3:rrA',
        routeFingerprint: 'routefp-A',
        promptFingerprint: 'prompt-same',
        targetFile: 'src/a.js',
        executionMode: 'local-fix',
      }),
    ]);
    const result = await collectFeedbackEvents(tmpDir);
    expect(result.events.find((e) => e.kind === 're-route')).toBeUndefined();
    expect(result.byKind['re-route']).toBe(0);
  });

  it('returns zeroed result when telemetry is missing, never throws', async () => {
    const result = await collectFeedbackEvents(tmpDir);
    expect(result.error).toBeUndefined();
    expect(result.auditRowsScanned).toBe(0);
    expect(result.ledgersScanned).toBe(0);
    expect(result.events).toEqual([]);
    expect(result.byKind).toEqual({
      rescue: 0,
      're-route': 0,
      'repeat-stall': 0,
      'user-correction': 0,
    });
  });

  it('skips malformed manual jsonl lines and keeps valid ones', async () => {
    await writeManual([
      '{not json',
      JSON.stringify({ ts: 111, text: 'wrong route', targetFile: 'src/b.js' }),
      'garbage line',
      JSON.stringify({ ts: 222, text: 'second correction' }),
    ]);
    const result = await collectFeedbackEvents(tmpDir);
    const corrections = result.events.filter((e) => e.kind === 'user-correction');
    expect(corrections).toHaveLength(2);
    expect(corrections[0].detail).toBe('second correction'); // ts desc
    expect(corrections[0].source).toBe('manual');
    expect(corrections[1].targetFile).toBe('src/b.js');
    expect(result.byKind['user-correction']).toBe(2);
  });

  it('derives a repeat-stall event when repeatCount >= minRepeat and no writeSucceeded ledger', async () => {
    await writeAudit([
      auditEntry({ requestKey: 'route-v3:stall', repeatCount: 3 }),
    ]);
    const result = await collectFeedbackEvents(tmpDir);
    const stall = result.events.find((e) => e.kind === 'repeat-stall');
    expect(stall).toBeTruthy();
    expect(result.byKind['repeat-stall']).toBe(1);
  });

  it('suppresses repeat-stall when matching ledger has writeSucceeded', async () => {
    await writeAudit([
      auditEntry({ requestKey: 'route-v3:stall2', repeatCount: 5 }),
    ]);
    await writeLedger('led.json', { requestKey: 'route-v3:stall2', writeSucceeded: true });
    const result = await collectFeedbackEvents(tmpDir);
    expect(result.events.find((e) => e.kind === 'repeat-stall')).toBeUndefined();
  });
});
