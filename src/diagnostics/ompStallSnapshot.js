// Development-only incident capture: bounded metadata, no session control or payload persistence.
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { spawn } from 'node:child_process';

const ID_PATTERN = /^[\w.:/-]{1,120}$/;
const id = (value) => typeof value === 'string' && ID_PATTERN.test(value) ? value : null;
const time = (value) => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;


export async function runBoundedProcess(command, args = [], { timeoutMs = 650, maxBuffer = 65536 } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let oversized = false;
    let stdoutBytes = 0;
    let stderrBytes = 0;
    const stdout = [];
    const stderr = [];
    let timer;
    const finish = (result) => { if (!settled) { settled = true; clearTimeout(timer); resolve(result); } };
    let child;
    try { child = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true }); }
    catch (error) { resolve({ ok: false, errorCode: error.code || 'UNKNOWN', stdout: '', stderr: '' }); return; }
    timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, Math.max(1, timeoutMs));
    const collect = (chunks, field) => (chunk) => {
      const next = field === 'stdout' ? stdoutBytes + chunk.length : stderrBytes + chunk.length;
      if (next + (field === 'stdout' ? stderrBytes : stdoutBytes) > maxBuffer) { oversized = true; child.kill('SIGKILL'); return; }
      chunks.push(chunk);
      if (field === 'stdout') stdoutBytes = next; else stderrBytes = next;
    };
    child.stdout.on('data', collect(stdout, 'stdout'));
    child.stderr.on('data', collect(stderr, 'stderr'));
    child.on('error', (error) => finish({ ok: false, errorCode: error.code || 'UNKNOWN', stdout: '', stderr: '' }));
    child.on('close', (code) => finish({ ok: !timedOut && !oversized && code === 0,
      errorCode: timedOut ? 'ETIMEDOUT' : oversized ? 'MAXBUFFER' : code === 0 ? null : 'EXIT_NONZERO',
      exitCode: code, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') }));
  });
}

export async function readBoundedTail(file, { maxBytes = 262144 } = {}) {
  const cap = Math.max(1, Math.min(1048576, maxBytes));
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NONBLOCK || 0) | (constants.O_NOFOLLOW || 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error('capture requires a regular file');
    const size = Math.min(cap, stat.size);
    const buffer = Buffer.alloc(size);
    const { bytesRead } = await handle.read(buffer, 0, size, Math.max(0, stat.size - size));
    let text = buffer.subarray(0, bytesRead).toString('utf8');
    const truncated = stat.size > size;
    if (truncated) text = text.includes('\n') ? text.slice(text.indexOf('\n') + 1) : '';
    return { text, bytesRead, truncated, size: stat.size, modifiedAt: stat.mtimeMs };
  } finally { await handle.close(); }
}

const operationKinds = ['model', 'tool', 'hook', 'subagent'];
const activeStates = new Set(['started', 'running', 'pending', 'waiting']);
const terminalStates = new Set(['completed', 'finished', 'failed', 'stopped', 'cancelled']);
export function processInventoryCommand(platform) {
  return platform === 'win32' ? ['tasklist', ['/FO', 'CSV', '/NH']]
    : ['ps', ['-A', '-o', 'pid=,ppid=,stat=,etime=,comm=']];
}

export function parseProcessInventory(platform, text) {
  if (platform === 'win32') return text.split(/\r?\n/).flatMap((line) => {
    const fields = line.match(/"(?:[^"]|"")*"|[^,]+/g) || [];
    const name = fields[0]?.replace(/^"|"$/g, '').replace(/""/g, '"');
    const pid = Number(fields[1]?.replaceAll('"', ''));
    return Number.isSafeInteger(pid) && pid > 0 ? [{ pid, name: (name || '').split(/[\\/]/).at(-1) }] : [];
  });
  return text.split('\n').flatMap((line) => {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+)\s+(.+)$/);
    return match ? [{ pid: Number(match[1]), name: match[5].trim().split(/[\\/]/).at(-1) }] : [];
  });
}

export function parseOwnerPids(command, text) {
  const values = command === 'fuser' ? (text.match(/:\s*([^\r\n]+)/g) || []).flatMap((line) => line.slice(line.indexOf(':') + 1).trim().split(/\s+/).map((token) => token.match(/^(\d+)[A-Za-z]*$/)?.[1]).filter(Boolean))
    : (text.match(/\b\d+\b/g) || []);
  return [...new Set(values.map(Number).filter((pid) => Number.isSafeInteger(pid) && pid > 0))];
}

export function classifySessionActivity({ association = 'NOT_OBSERVABLE', summary = null, now = Date.now(), idleMs = 120000 } = {}) {
  if (summary?.operatorBlock === 'OBSERVED_BLOCK') return 'OPERATOR_BLOCK';
  if (summary?.sessionState === 'STOPPED') return 'STOPPED';
  if (association !== 'ACTIVE_OWNER' || !summary) return 'NOT_OBSERVABLE';
  const progressAge = Number.isFinite(summary.lastProgressAt) ? Math.max(0, now - summary.lastProgressAt) : null;
  const outputAge = Number.isFinite(summary.lastOutputAt) ? Math.max(0, now - summary.lastOutputAt) : null;
  const pending = summary.pendingOperations || {};
  if (progressAge === null) return 'NOT_OBSERVABLE';
  if (progressAge >= idleMs) return 'SUSPECTED_STALL';
  if (Object.values(pending).some((items) => Array.isArray(items) && items.length > 0)
    && Object.entries(pending).some(([kind, items]) => items.length > 0 && summary.operationObservability?.[kind] === 'OBSERVED')) return 'WAITING';
  if (outputAge !== null && outputAge >= idleMs) return 'NO_OUTPUT';
  return 'ACTIVE_PROGRESS';
}


export function summarizeSessionTail(text) {
  const result = { sessionId: null, modelAlias: 'NOT_OBSERVABLE', resolvedRoute: 'NOT_OBSERVABLE', currentTurn: 'NOT_OBSERVABLE', lastCompletedTurn: 'NOT_OBSERVABLE',
    pendingModelRequest: 'NOT_OBSERVABLE', lastChunk: 'NOT_OBSERVABLE', terminalEvent: 'NOT_OBSERVABLE', pendingTools: [], unmatchedToolCallCandidates: [], pendingSubagent: 'NOT_OBSERVABLE',
    pendingOperations: { model: [], tool: [], hook: [], subagent: [] }, operationObservability: { model: 'NOT_OBSERVABLE', tool: 'NOT_OBSERVABLE', hook: 'NOT_OBSERVABLE', subagent: 'NOT_OBSERVABLE' },
    operatorBlock: 'NOT_OBSERVABLE', turnState: 'NOT_OBSERVABLE', sessionState: 'NOT_OBSERVABLE', compaction: 'NOT_OBSERVABLE', stopContinuation: 'NOT_OBSERVABLE',
    lastProgressAt: 'NOT_OBSERVABLE', lastOutputAt: 'NOT_OBSERVABLE', outputState: 'NOT_OBSERVABLE' };
  const operations = Object.fromEntries(operationKinds.map((kind) => [kind, new Map()]));
  const tools = new Map();
  const observedOperations = new Set();
  const operatorBlocks = new Map();
  for (const line of text.split('\n')) {
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (row === null || typeof row !== 'object') continue;
    const ts = time(row.timestamp);
    if (ts) result.lastProgressAt = Date.parse(ts);
    if (row.type === 'session' && id(row.id)) { result.sessionId = id(row.id); result.sessionIdentityObserved = true; }
    if (row.type === 'compaction') result.compaction = { timestamp: ts, id: id(row.id), tokensBefore: Number.isFinite(row.tokensBefore) ? row.tokensBefore : null };
    if (row.type === 'session_end' || row.type === 'session_stopped') result.sessionState = 'STOPPED';

    if (row.type === 'operation' && operationKinds.includes(row.operation) && id(row.id)) {
      observedOperations.add(row.operation);
      const state = typeof row.state === 'string' ? row.state.toLowerCase() : '';
      if (activeStates.has(state)) operations[row.operation].set(row.id, { id: row.id, ...(id(row.name) ? { name: id(row.name) } : {}) });
      if (terminalStates.has(state)) operations[row.operation].delete(row.id);
    }
    const eventState = String(row.state || '').toLowerCase();
    if (row.type === 'operator_block' || row.operation === 'operator') {
      const key = id(row.id) || `block-${operatorBlocks.size}`;
      if (['pending', 'blocked', 'waiting'].includes(eventState)) operatorBlocks.set(key, { id: id(row.id), state: 'BLOCKED' });
      if (terminalStates.has(eventState) || ['unblocked', 'cleared'].includes(eventState)) operatorBlocks.delete(key);
    }

    const message = row.message;
    if (!message) continue;
    if (message.role === 'toolResult' && id(message.toolCallId)) tools.delete(message.toolCallId);
    if (message.role !== 'assistant') continue;
    result.modelAlias = { provider: id(message.provider), model: id(message.model) };
    if (message.stopReason) {
      const stopReason = ['stop', 'toolUse', 'error', 'aborted', 'length'].includes(message.stopReason) ? message.stopReason : 'other';
      result.lastCompletedTurn = { id: id(row.id), timestamp: ts, stopReason };
      result.terminalEvent = stopReason;
      result.turnState = message.stopReason === 'aborted' ? 'TURN_ABORTED' : message.stopReason === 'error' ? 'TURN_ERROR' : 'TURN_COMPLETED';
    }
    if (Array.isArray(message.content)) {
      for (const part of message.content) {
        if (part === null || typeof part !== 'object') continue;
        if (part.type === 'toolCall' && id(part.id)) tools.set(part.id, { id: id(part.id), name: id(part.name) });
        if (part.type === 'text' && ts) {
          result.lastOutputAt = Date.parse(ts);
          result.outputState = 'OBSERVED_OUTPUT';
        }
      }
    }
  }
  result.unmatchedToolCallCandidates = [...tools.values()].slice(-32);
  result.pendingOperations = Object.fromEntries(operationKinds.map((kind) => [kind, [...operations[kind].values()].slice(-32)]));
  result.pendingTools = result.pendingOperations.tool;
  result.operationObservability = Object.fromEntries(operationKinds.map((kind) => [kind, observedOperations.has(kind) || (kind === 'tool' && tools.size > 0) ? 'OBSERVED' : 'NOT_OBSERVABLE']));
  result.pendingModelRequest = result.operationObservability.model === 'OBSERVED' ? (result.pendingOperations.model.length ? 'OBSERVED_PENDING_EVENT' : 'NO_PENDING_EVENT_OBSERVED') : 'NOT_OBSERVABLE';
  result.pendingSubagent = result.operationObservability.subagent === 'OBSERVED' ? (result.pendingOperations.subagent.length ? 'OBSERVED_PENDING_EVENT' : 'NO_PENDING_EVENT_OBSERVED') : 'NOT_OBSERVABLE';
  result.operatorBlock = operatorBlocks.size ? 'OBSERVED_BLOCK' : 'NOT_OBSERVABLE';
  return result;
}

export function associateSessionEvidence({ sessions = [], ownerLocks = {}, processInventory = { state: 'NOT_OBSERVABLE', processes: [] }, logs = [] } = {}) {
  const sessionCounts = new Map();
  for (const session of sessions) if (id(session.sessionId)) sessionCounts.set(session.sessionId, (sessionCounts.get(session.sessionId) || 0) + 1);
  return sessions.map((session) => {
    const sessionId = id(session.sessionId);
    const lock = sessionId ? ownerLocks[sessionId] : null;
    const lockState = lock?.state || 'NOT_OBSERVABLE';
    const pids = lockState === 'OBSERVED' && Array.isArray(lock.pids) ? [...new Set(lock.pids.filter((pid) => Number.isSafeInteger(pid) && pid > 0))] : [];
    const uniqueOwnerPid = pids.length === 1 ? pids[0] : null;
    const duplicateSession = sessionId !== null && sessionCounts.get(sessionId) > 1;
    const process = uniqueOwnerPid !== null && processInventory.state === 'OBSERVED'
      ? processInventory.processes.find((entry) => entry.pid === uniqueOwnerPid && /^omp(?:\.exe)?$/i.test(entry.name)) || null : null;
    const processAssociation = duplicateSession ? 'AMBIGUOUS_TRANSCRIPT' : pids.length > 1 ? 'AMBIGUOUS_OWNER_LOCK'
      : uniqueOwnerPid === null ? (lockState === 'NOT_OBSERVABLE' ? 'NOT_OBSERVABLE' : 'UNHELD')
        : processInventory.state !== 'OBSERVED' ? 'NOT_OBSERVABLE' : process ? 'VERIFIED' : 'PID_NOT_FOUND';
    const ownerPid = duplicateSession ? null : uniqueOwnerPid;
    const identityVerified = session?.sessionIdentityObserved === true || session?.sourceCoverage?.sessionIdentityObserved === true;
    const ompLog = ownerPid === null ? null : logs.find((entry) => entry.pid === ownerPid) || null;
    const logAssociation = ownerPid === null ? 'NOT_OBSERVABLE' : ompLog ? 'VERIFIED' : 'NOT_OBSERVABLE';
    return { sessionId, transcript: typeof session.transcriptPath === 'string' ? session.transcriptPath.split(/[\\/]/).at(-1) : null,
      sessionAssociation: identityVerified && processAssociation === 'VERIFIED' && logAssociation === 'VERIFIED' ? 'ACTIVE_OWNER' : 'NOT_OBSERVABLE',
      ownerLockState: duplicateSession ? 'AMBIGUOUS_TRANSCRIPT' : lockState, ownerPid, processAssociation, logAssociation, identityVerified,
      process: process ? { pid: process.pid, name: id(process.name) } : null, ompLog };
  });
}

export function buildStallSnapshot({ now = Date.now(), lastProgressAt = null, lastOutputAt = null, idleMs = 120000, executionState = 'NOT_OBSERVABLE', ...evidence } = {}) {
  const age = (ts) => Number.isFinite(ts) ? Math.max(0, now - ts) : null;
  const progressAgeMs = age(lastProgressAt);
  const outputAgeMs = age(lastOutputAt);
  const activity = evidence.activity || (executionState === 'NO_EXECUTION' ? 'NO_EXECUTION'
    : executionState !== 'EXECUTING' ? 'NOT_OBSERVABLE'
      : progressAgeMs === null ? 'NOT_OBSERVABLE' : progressAgeMs >= idleMs ? 'NO_OBSERVED_PROGRESS'
        : outputAgeMs !== null && outputAgeMs >= idleMs ? 'NO_OUTPUT' : 'RECENT_PROGRESS');
  return { schemaVersion: 1, capturedAt: new Date(now).toISOString(), verdict: 'INSUFFICIENT_EVIDENCE', activity,
    executionState, progressAgeMs, outputAgeMs, ...evidence };
}
