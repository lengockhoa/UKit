import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../../scripts/audit/c100/attribution-gap.mjs', import.meta.url));
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'c100-attribution-'));

const ts = (minutes) => new Date(Date.UTC(2026, 0, 1, 0, minutes)).toISOString();
const user = (minutes, text) => ({
  type: 'user', timestamp: ts(minutes), uuid: `u-${minutes}`,
  message: { role: 'user', content: text },
});
const assistant = (minutes, id, extra = {}) => ({
  type: 'assistant', timestamp: ts(minutes), uuid: `u-a-${minutes}-${id ?? 'anon'}`,
  message: {
    id, model: 'test-model',
    usage: { input_tokens: 10, output_tokens: 2, cache_read_input_tokens: 5, cache_creation_input_tokens: 1 },
    content: [{ type: 'text', text: 'synthetic call' }],
  },
  ...extra,
});
const withToolUse = (record, toolId) => ({
  ...record,
  message: { ...record.message, content: [...record.message.content, { type: 'tool_use', id: toolId, input: { prompt: 'fixture prompt body' } }] },
});
const writeCorpus = (root, files) => {
  for (const { rel, lines } of files) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
  }
};
const writeMeta = (root, sessionId, agentId, meta) => {
  const file = path.join(root, sessionId, 'subagents', `agent-${agentId}.meta.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(meta));
};
const writeSnapshot = (file, stats) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ schema: 'subagent-cost-report/v1', stats }));
};
const noSnapshot = (dir) => path.join(dir, 'missing-snapshot.json');

const runCli = (args) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [SCRIPT, ...args]);
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.on('data', (chunk) => { err += chunk; });
  child.on('error', reject);
  child.on('close', (code) => resolve({ code, out, err }));
});
const readOut = (outFile) => JSON.parse(fs.readFileSync(outFile, 'utf8'));

const INVOCATION_FIELDS = [
  'call_id', 'agent_id', 'parent_agent_id', 'task_id', 'model_id', 'provider_id', 'gateway_id',
  'cache_metadata_status', 'input', 'cache_read', 'cache_write', 'output', 'request_ts',
];

describe('attribution-gap extractor (TASK-C100-010)', () => {
  it('test 1 (happy): meta.toolUseId matching a tool_use inside a parent agent transcript resolves with method "toolUseId"', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    // Nested delegation: main spawns agent-1 (toolu_1 in main file); agent-1 spawns agent-2
    // (toolu_2 only inside agent-1's transcript), agent-2 meta has NO parentAgentId, so the
    // snapshot/main-index attribution misses it and the agent lands in the gap set.
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [
        user(0, 'first prompt'),
        withToolUse(assistant(1, 'a-main'), 'toolu_1'),
      ] },
      { rel: 's1/subagents/agent-1.jsonl', lines: [
        withToolUse(assistant(2, 'a-nested'), 'toolu_2'),
      ] },
      { rel: 's1/subagents/agent-2.jsonl', lines: [assistant(3, 'a-child')] },
    ]);
    writeMeta(root, 's1', '1', { agentType: 'worker', toolUseId: 'toolu_1' });
    writeMeta(root, 's1', '2', { agentType: 'worker', toolUseId: 'toolu_2' });
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.schema).toBe('c100-attribution-gap/v1');
    expect(result.unattributed.total).toBe(1);
    const item = result.unattributed.items.find((entry) => entry.agentId === '2');
    expect(item.status).toBe('resolved');
    expect(item.method).toBe('toolUseId');
    expect(item.assignedTurnId).toBe('s1#1');
  });

  it('test 2 (happy): every invocation field reports derived|absent with counts', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [
        user(0, 'only prompt'),
        assistant(1, 'a-main-1'),
      ] },
      { rel: 's1/subagents/agent-1.jsonl', lines: [assistant(2, 'a-agent-1', { provider: 'fake-gw', gatewayName: 'gw-x' })] },
    ]);
    writeMeta(root, 's1', '1', { agentType: 'worker', toolUseId: 'toolu_missing', parentAgentId: null, taskId: 'task-9' });
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.unattributed.total).toBe(1);
    for (const field of INVOCATION_FIELDS) {
      const entry = result.fieldCoverage[field];
      expect(entry, `fieldCoverage.${field}`).toBeTruthy();
      expect(entry.derivedCount + entry.absentCount).toBe(entry.total);
    }
    expect(result.fieldCoverage.call_id.derivedCount).toBe(2);
    expect(result.fieldCoverage.request_ts.derivedCount).toBe(2);
    expect(result.fieldCoverage.model_id.derivedCount).toBe(2);
    // agent-level fields: derived only on the agent transcript call, absent on the main call
    expect(result.fieldCoverage.agent_id.derivedCount).toBe(1);
    expect(result.fieldCoverage.agent_id.absentCount).toBe(1);
    expect(result.fieldCoverage.task_id.derivedCount).toBe(1);
    // provider/gateway signals present only via top-level record keys
    expect(result.fieldCoverage.provider_id.derivedCount).toBe(1);
    expect(result.fieldCoverage.gateway_id.derivedCount).toBe(1);
    // cache fields present on both calls
    expect(result.fieldCoverage.cache_metadata_status.derivedCount).toBe(2);
    expect(result.fieldCoverage.input.derivedCount).toBe(2);
    expect(result.fieldCoverage.cache_read.derivedCount).toBe(2);
    expect(result.fieldCoverage.cache_write.derivedCount).toBe(2);
    expect(result.fieldCoverage.output.derivedCount).toBe(2);
  });

  it('test 3 (edge-orphan): no meta ids and timestamp inside two turns stays unresolved with candidateTurns, never assigned', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [
        user(0, 'first prompt'),
        user(10, 'second prompt'),
        assistant(11, 'a-main'),
      ] },
      { rel: 's1/subagents/agent-9.jsonl', lines: [assistant(5, 'a-orphan')] },
    ]);
    writeMeta(root, 's1', '9', { agentType: 'Explore' });
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.unattributed.total).toBe(1);
    const item = result.unattributed.items.find((entry) => entry.agentId === '9');
    expect(item.status).toBe('unresolved');
    expect(item.candidateTurns).toEqual(['s1#1', 's1#2']);
    expect(item.assignedTurnId).toBeNull();
    expect(item.task).toBeNull();
    expect(result.unattributed.unresolved).toBe(1);
    expect(result.unattributed.resolved).toBe(0);
    expect(result.unattributed.tokensUnresolved).toBeGreaterThan(0);
  });

  it('test 4 (edge-parentAgent): parentAgentId pointing at another agent resolves transitively with method "parentAgentId"', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    // Parent agent lives in session s1; child lives in s2 and references it. The per-session
    // parent lookup misses, so the corpus leaves the child unattributed and only a global
    // transitive parentAgentId trace can resolve it.
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [user(0, 'parent prompt'), withToolUse(assistant(1, 'a-s1'), 'toolu_p')] },
      { rel: 's1/subagents/agent-p1.jsonl', lines: [assistant(2, 'a-p1')] },
      { rel: 's2.jsonl', lines: [user(0, 'child session prompt')] },
      { rel: 's2/subagents/agent-c1.jsonl', lines: [assistant(3, 'a-c1')] },
    ]);
    writeMeta(root, 's1', 'p1', { agentType: 'worker', toolUseId: 'toolu_p' });
    writeMeta(root, 's2', 'c1', { agentType: 'worker', parentAgentId: 'p1' });
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.unattributed.total).toBe(1);
    const item = result.unattributed.items.find((entry) => entry.agentId === 'c1');
    expect(item.status).toBe('resolved');
    expect(item.method).toBe('parentAgentId');
    expect(item.assignedTurnId).toBe('s1#1');
  });

  it('test 5 (edge-snapshot): snapshot stats.unattributed vs raw count mismatch reported with both values', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    const snapshotFile = path.join(dir, 'snapshot.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [user(0, 'prompt'), withToolUse(assistant(1, 'a-main'), 'toolu_1')] },
      { rel: 's1/subagents/agent-ok.jsonl', lines: [assistant(2, 'a-ok')] },
      { rel: 's1/subagents/agent-lost.jsonl', lines: [assistant(3, 'a-lost')] },
    ]);
    writeMeta(root, 's1', 'ok', { agentType: 'worker', toolUseId: 'toolu_1' });
    writeMeta(root, 's1', 'lost', { agentType: 'worker' });
    // snapshot claims 2 unattributed; the raw corpus has exactly 1 gap agent
    writeSnapshot(snapshotFile, { unattributed: 2, noParent: 2 });
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', snapshotFile]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.unattributed.snapshotCount).toBe(2);
    expect(result.unattributed.rawCount).toBe(1);
    expect(result.unattributed.matches).toBe(false);
    // difference explained: stats.unattributed(1 now) = still-gap(1) + reattributed(0)
    const explained = result.unattributed.differenceExplanation;
    expect(explained.snapshotCount).toBe(2);
    expect(explained.corpusStatsUnattributedNow).toBe(1);
    expect(explained.rawCount).toBe(1);
    expect(explained.countedThenReattributedByParentAgentIdPass).toBe(0);
    expect(explained.identityCheck).toBe(true);
    expect(explained.corpusChangeSinceSnapshot).toBe(-1);
    expect(result.notes.some((note) => note.startsWith('[OBSERVED]') && note.includes('difference explained'))).toBe(true);
  });

  it('test 6 (edge-empty): corpus with zero unattributed reports resolved=0 unresolved=0 and exits 0', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [user(0, 'prompt'), withToolUse(assistant(1, 'a-main'), 'toolu_1')] },
      { rel: 's1/subagents/agent-ok.jsonl', lines: [assistant(2, 'a-ok')] },
    ]);
    writeMeta(root, 's1', 'ok', { agentType: 'worker', toolUseId: 'toolu_1' });
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.unattributed.total).toBe(0);
    expect(result.unattributed.resolved).toBe(0);
    expect(result.unattributed.unresolved).toBe(0);
    expect(result.unattributed.items).toEqual([]);
    expect(result.unattributed.snapshotCount).toBeNull();
  });

  it('FR-010 errors: missing root exits 1 with "root not found"; every notes line carries an evidence label', async () => {
    const dir = temp();
    const outFile = path.join(dir, 'out.json');
    const missing = await runCli(['--root', path.join(dir, 'nope'), '--out', outFile]);
    expect(missing.code).toBe(1);
    expect(`${missing.out}${missing.err}`).toContain('root not found');

    const root = path.join(dir, 'corpus');
    writeCorpus(root, [{ rel: 's1.jsonl', lines: [user(0, 'prompt'), assistant(1, 'a-main')] }]);
    const okOut = path.join(dir, 'ok.json');
    const ok = await runCli(['--root', root, '--out', okOut, '--snapshot', noSnapshot(dir)]);
    expect(ok.code).toBe(0);
    const result = readOut(okOut);
    expect(result.notes.length).toBeGreaterThan(0);
    for (const note of result.notes) {
      expect(note).toMatch(/^\[(OBSERVED|ESTIMATED|UNKNOWN|HYPOTHESIS)\]/);
    }
  });
});
