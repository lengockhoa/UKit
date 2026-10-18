import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readBoundedTail, summarizeSessionTail, buildStallSnapshot, associateSessionEvidence, classifySessionActivity, processInventoryCommand, parseProcessInventory, parseOwnerPids, runBoundedProcess } from '../../src/diagnostics/ompStallSnapshot.js';

describe('bounded OMP stall capture', () => {
  it('one-shot CLI finishes without executing payload and writes private sanitized capture', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-stall-cli-'));
    try {
      const file = path.join(root, 'session.jsonl');
      const logs = path.join(root, 'logs');
      const outputDir = path.join(root, 'private');
      await fs.mkdir(logs);
      await fs.writeFile(file, JSON.stringify({ type: 'session', id: 'fixture-session' }) + '\n' + JSON.stringify({ type: 'message', id: 'a1', timestamp: new Date().toISOString(), message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'SECRET_TOKEN sk-test' }] } }) + '\n');
      const { stdout } = await promisify(execFile)(process.execPath, [path.resolve('scripts/dev/capture-omp-stall.mjs'), '--session', file, '--omp-home', root, '--owners-root', path.join(root, 'owners'), '--logs-root', logs, '--output-dir', outputDir], { timeout: 7000 });
      const saved = stdout.trim().split('snapshot saved: ')[1];
      const bytes = await fs.readFile(saved, 'utf8');
      const report = JSON.parse(bytes);
      expect(stdout).toContain('CAPTURE_PARTIAL');
      expect(report.sessions).toHaveLength(1);
      expect(report.sessions[0]).toMatchObject({ sessionId: 'fixture-session', sessionAssociation: 'NOT_OBSERVABLE', ownerPid: null });
      expect(bytes).not.toContain('SECRET_TOKEN');
      expect(bytes).not.toContain('sk-test');
      expect(report.verdict).toBe('INSUFFICIENT_EVIDENCE');
      if (process.platform !== 'win32') expect((await fs.stat(saved)).mode & 0o777).toBe(0o600);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  it('captures multiple transcript candidates without calling newest session active', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-stall-multi-'));
    try {
      const sessions = path.join(root, 'sessions', 'shard');
      const outputDir = path.join(root, 'private');
      await fs.mkdir(sessions, { recursive: true });
      await fs.writeFile(path.join(sessions, 'older.jsonl'), JSON.stringify({ type: 'session', id: 'older' }) + '\n');
      await fs.writeFile(path.join(sessions, 'newer.jsonl'), JSON.stringify({ type: 'session', id: 'newer' }) + '\n');
      const { stdout } = await promisify(execFile)(process.execPath, [path.resolve('scripts/dev/capture-omp-stall.mjs'), '--omp-home', root, '--sessions-root', path.join(root, 'sessions'), '--owners-root', path.join(root, 'owners'), '--logs-root', path.join(root, 'logs'), '--output-dir', outputDir], { timeout: 7000 });
      const saved = stdout.trim().split('snapshot saved: ')[1];
      const report = JSON.parse(await fs.readFile(saved, 'utf8'));
      expect(report.sessions.map((session) => session.sessionId).sort()).toEqual(['newer', 'older']);
      expect(report.sessions.every((session) => session.sessionAssociation === 'NOT_OBSERVABLE')).toBe(true);
      expect(report.activity).toBe('NOT_OBSERVABLE');
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  it('reads only a capped regular-file tail, discarding partial first records', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-stall-'));
    try {
      const file = path.join(root, 'session.jsonl');
      await fs.writeFile(file, 'x'.repeat(10000) + '\n' + JSON.stringify({ type: 'message', id: 'last', timestamp: '2026-10-18T00:00:00Z', message: { role: 'assistant', stopReason: 'stop', content: 'SECRET PROMPT' } }) + '\n');
      const tail = await readBoundedTail(file, { maxBytes: 512 });
      expect(tail.bytesRead).toBeLessThanOrEqual(512);
      expect(tail.truncated).toBe(true);
      const summary = summarizeSessionTail(tail.text);
      expect(summary.lastCompletedTurn?.id).toBe('last');
      expect(JSON.stringify(summary)).not.toContain('SECRET');
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  it('keeps unmatched calls as candidates rather than proven pending execution', () => {
    const summary = summarizeSessionTail(JSON.stringify({ type: 'message', id: 'a1', timestamp: '2026-10-18T00:00:00Z', message: { role: 'assistant', model: 'bao-sonnet', provider: 'unic', stopReason: 'toolUse', content: [{ type: 'toolCall', id: 't1', name: 'wait', arguments: { secret: 'never persist' } }] } }));
    expect(summary.unmatchedToolCallCandidates).toEqual([{ id: 't1', name: 'wait' }]);
    expect(summary.pendingTools).toEqual([]);
    expect(summary.pendingModelRequest).toBe('NOT_OBSERVABLE');
    expect(summary.resolvedRoute).toBe('NOT_OBSERVABLE');
    expect(JSON.stringify(summary)).not.toContain('never persist');
  });
  it('distinguishes continuing execution from absent output without claiming root cause', () => {
    const snapshot = buildStallSnapshot({ now: 10000, lastProgressAt: 9000, lastOutputAt: 1000, idleMs: 5000, executionState: 'EXECUTING' });
    expect(snapshot.activity).toBe('NO_OUTPUT');
    expect(snapshot.verdict).toBe('INSUFFICIENT_EVIDENCE');
    expect(buildStallSnapshot({ now: 10000, lastProgressAt: 1000, lastOutputAt: 1000, idleMs: 5000, executionState: 'EXECUTING' }).activity).toBe('NO_OBSERVED_PROGRESS');
    expect(buildStallSnapshot({ now: 10000 }).activity).toBe('NOT_OBSERVABLE');
  });
  it('associates transcripts only through a unique owner lock PID, live process, and PID-matched log', () => {
    const linked = associateSessionEvidence({
      sessions: ['s1', 's2', 's3', 's4'].map((sessionId) => ({ sessionId, transcriptPath: `/sessions/${sessionId}.jsonl`, sessionIdentityObserved: true })),
      ownerLocks: { s1: { state: 'OBSERVED', pids: [123] }, s2: { state: 'OBSERVED', pids: [321, 322] }, s3: { state: 'NOT_OBSERVABLE', pids: [] }, s4: { state: 'OBSERVED', pids: [444] } },
      processInventory: { state: 'OBSERVED', processes: [{ pid: 123, name: 'omp' }, { pid: 321, name: 'omp' }, { pid: 322, name: 'omp' }, { pid: 444, name: 'omp' }] },
      logs: [{ pid: 123, rows: [{ status: 200 }] }, { pid: 999, rows: [{ status: 500 }] }],
    });
    expect(linked.filter((session) => session.sessionAssociation === 'ACTIVE_OWNER').map((session) => session.sessionId)).toEqual(['s1']);
    expect(linked[0]).toMatchObject({ ownerPid: 123, processAssociation: 'VERIFIED', logAssociation: 'VERIFIED', ompLog: { pid: 123, rows: [{ status: 200 }] } });
    expect(linked[1]).toMatchObject({ ownerPid: null, sessionAssociation: 'NOT_OBSERVABLE', ompLog: null });
    expect(linked[2]).toMatchObject({ ownerPid: null, sessionAssociation: 'NOT_OBSERVABLE', processAssociation: 'NOT_OBSERVABLE' });
    expect(linked[3]).toMatchObject({ ownerPid: 444, sessionAssociation: 'NOT_OBSERVABLE', processAssociation: 'VERIFIED', logAssociation: 'NOT_OBSERVABLE' });
  });
  it('accepts UUID filename identity only when owner, process, and log also match', () => {
    const [linked] = associateSessionEvidence({
      sessions: [{ sessionId: '123e4567-e89b-42d3-a456-426614174000', sourceCoverage: { sessionIdentityObserved: true } }],
      ownerLocks: { '123e4567-e89b-42d3-a456-426614174000': { state: 'OBSERVED', pids: [123] } },
      processInventory: { state: 'OBSERVED', processes: [{ pid: 123, name: 'omp' }] },
      logs: [{ pid: 123, rows: [] }],
    });
    expect(linked).toMatchObject({ sessionAssociation: 'ACTIVE_OWNER', identityVerified: true, ownerPid: 123, logAssociation: 'VERIFIED' });
  });
  it('keeps simultaneous active sessions distinct by owner PID and matching log', () => {
    const sessions = associateSessionEvidence({
      sessions: [{ sessionId: 'one', transcriptPath: '/sessions/one.jsonl', sessionIdentityObserved: true }, { sessionId: 'two', transcriptPath: '/sessions/two.jsonl', sessionIdentityObserved: true }],
      ownerLocks: { one: { state: 'OBSERVED', pids: [123] }, two: { state: 'OBSERVED', pids: [456] } },
      processInventory: { state: 'OBSERVED', processes: [{ pid: 123, name: 'omp' }, { pid: 456, name: 'omp' }] },
      logs: [{ pid: 123, rows: [{ status: 200 }] }, { pid: 456, rows: [{ status: 503 }] }],
    });
    expect(sessions.filter((session) => session.sessionAssociation === 'ACTIVE_OWNER').map((session) => [session.sessionId, session.ownerPid]))
      .toEqual([['one', 123], ['two', 456]]);
  });

  it('parses bounded process inventories with macOS/Linux and Windows fallbacks', () => {
    expect(processInventoryCommand('darwin')[0]).toBe('ps');
    expect(processInventoryCommand('linux')[0]).toBe('ps');
    expect(processInventoryCommand('win32')).toEqual(['tasklist', ['/FO', 'CSV', '/NH']]);
    expect(parseProcessInventory('darwin', ' 123 1 S 00:01 /usr/local/bin/omp\n')).toEqual([{ pid: 123, name: 'omp' }]);
    expect(parseProcessInventory('win32', '"omp.exe","123","Console","1","1,234 K"\r\n')).toEqual([{ pid: 123, name: 'omp.exe' }]);
    expect(parseOwnerPids('fuser', '/var/run/session.lock: 123e 456m\n')).toEqual([123, 456]);
    expect(parseProcessInventory('win32', '"omp.exe","not-a-pid","Console","1","1,234 K"\r\n')).toEqual([]);
  });
  it('requires observed execution before classifying no output and rejects duplicate transcript IDs', () => {
    expect(buildStallSnapshot({ now: 10000, lastProgressAt: 9000, lastOutputAt: 1000, idleMs: 5000 }).activity).toBe('NOT_OBSERVABLE');
    const duplicated = associateSessionEvidence({
      sessions: [{ sessionId: 'same' }, { sessionId: 'same' }],
      ownerLocks: { same: { state: 'OBSERVED', pids: [123] } },
      processInventory: { state: 'OBSERVED', processes: [{ pid: 123, name: 'omp' }] },
      logs: [{ pid: 123, rows: [] }],
    });
    expect(duplicated.every((session) => session.sessionAssociation === 'NOT_OBSERVABLE' && session.ownerPid === null)).toBe(true);
  });

  it('separates progress, waiting, operator block, stop, suspected stall, and no execution', () => {
    const now = 10000;
    expect(classifySessionActivity({ association: 'ACTIVE_OWNER', summary: { lastProgressAt: 9000, pendingOperations: {}, operationObservability: {} }, now })).toBe('ACTIVE_PROGRESS');
    expect(classifySessionActivity({ association: 'ACTIVE_OWNER', summary: { lastProgressAt: 9000, pendingOperations: { tool: [{ id: 't1' }] }, operationObservability: { tool: 'OBSERVED' } }, now })).toBe('WAITING');
    expect(classifySessionActivity({ association: 'ACTIVE_OWNER', summary: { lastProgressAt: 1000, pendingOperations: { tool: [{ id: 't1' }] }, operationObservability: { tool: 'OBSERVED' } }, now, idleMs: 5000 })).toBe('SUSPECTED_STALL');
    expect(classifySessionActivity({ association: 'ACTIVE_OWNER', summary: { operatorBlock: 'OBSERVED_BLOCK' }, now })).toBe('OPERATOR_BLOCK');
    expect(classifySessionActivity({ association: 'ACTIVE_OWNER', summary: { sessionState: 'STOPPED' }, now })).toBe('STOPPED');
    expect(buildStallSnapshot({ now, lastProgressAt: 9000, lastOutputAt: 1000, idleMs: 5000, executionState: 'EXECUTING' }).activity).toBe('NO_OUTPUT');
    expect(buildStallSnapshot({ now, executionState: 'NO_EXECUTION' }).activity).toBe('NO_EXECUTION');
    expect(buildStallSnapshot({ now }).executionState).toBe('NOT_OBSERVABLE');
  });


  it('does not call a terminal transcript event a live pending operation', () => {
    const summary = summarizeSessionTail(JSON.stringify({ type: 'operation', operation: 'model', state: 'completed', id: 'm1' }));
    expect(summary.pendingOperations).toEqual({ model: [], tool: [], hook: [], subagent: [] });
    expect(summary.pendingModelRequest).toBe('NO_PENDING_EVENT_OBSERVED');
  });

  it('reports hook/subagent/model pending states only from explicit unmatched operation events', () => {
    const rows = [
      { type: 'operation', operation: 'model', state: 'started', id: 'm1' },
      { type: 'operation', operation: 'tool', state: 'started', id: 't1', name: 'shell' },
      { type: 'operation', operation: 'hook', state: 'started', id: 'h1', name: 'beforeTool' },
      { type: 'operation', operation: 'subagent', state: 'started', id: 'a1', name: 'worker' },
      { type: 'operation', operation: 'tool', state: 'completed', id: 't1' },
    ];
    const summary = summarizeSessionTail(rows.map((row) => JSON.stringify(row)).join('\n'));
    expect(summary.pendingOperations).toEqual({ model: [{ id: 'm1' }], tool: [], hook: [{ id: 'h1', name: 'beforeTool' }], subagent: [{ id: 'a1', name: 'worker' }] });
    expect(summary.pendingModelRequest).toBe('OBSERVED_PENDING_EVENT');
    expect(summary.operationObservability).toMatchObject({ model: 'OBSERVED', hook: 'OBSERVED', subagent: 'OBSERVED' });
    expect(summary.operatorBlock).toBe('NOT_OBSERVABLE');
  });
  it('kills a stalled collector probe at its configured deadline', async () => {
    const result = await runBoundedProcess(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)'], { timeoutMs: 50 });
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('ETIMEDOUT');
  });
  it('caps subprocess output before buffering it into a report', async () => {
    const result = await runBoundedProcess(process.execPath, ['-e', 'process.stdout.write("x".repeat(100000))'], { timeoutMs: 1000, maxBuffer: 256 });
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe('MAXBUFFER');
    expect(Buffer.byteLength(result.stdout) + Buffer.byteLength(result.stderr)).toBeLessThanOrEqual(256);
  });
  it('reuses one of eight private snapshot slots instead of growing storage', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-stall-retention-'));
    try {
      const file = path.join(root, 'session.jsonl');
      const outputDir = path.join(root, 'private');
      await fs.mkdir(outputDir);
      await fs.writeFile(file, JSON.stringify({ type: 'session', id: 'retention-fixture' }) + '\n');
      await Promise.all(Array.from({ length: 8 }, (_, index) => fs.writeFile(path.join(outputDir, `snapshot-${index}.json`), '{}')));
      await promisify(execFile)(process.execPath, [path.resolve('scripts/dev/capture-omp-stall.mjs'), '--session', file, '--omp-home', root, '--owners-root', path.join(root, 'owners'), '--logs-root', path.join(root, 'logs'), '--output-dir', outputDir], { timeout: 7000 });
      const snapshots = (await fs.readdir(outputDir)).filter((name) => /^snapshot-\d+(?:-\d+-[a-f0-9]+)?\.json$/.test(name));
      expect(snapshots.length).toBeLessThanOrEqual(8);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });


});
