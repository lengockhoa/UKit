import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  recordWorkerObservedModel, subagentTranscriptPath, readDispatchRecords, appendDispatchRecord, buildDispatchRecord,
} from '../../template_project/.claude/ukit/runtime/dispatch-record.mjs';

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'wobs-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const route = { tierLane: { instruction: 'x', tier: 'smart', mainTier: 'code' }, historySignals: { observedModel: 'main-model' } };
const line = (o) => `${JSON.stringify(o)}\n`;

function setup(workerLines) {
  const d = tmp();
  const parent = path.join(d, 'sess.jsonl');
  fs.writeFileSync(parent, '');
  if (workerLines) {
    fs.mkdirSync(path.join(d, 'sess', 'subagents'), { recursive: true });
    fs.writeFileSync(path.join(d, 'sess', 'subagents', 'agent-a1.jsonl'), workerLines);
  }
  return { d, parent };
}

describe('worker observed model', () => {
  it('records the worker transcript model, skipping synthetic', async () => {
    const { d, parent } = setup(
      line({ type: 'assistant', message: { model: 'worker-model', content: [] } })
      + line({ type: 'assistant', message: { model: '<synthetic>', content: [] } }));
    await appendDispatchRecord(d, buildDispatchRecord(route, { requestKey: 'rk' }));
    expect(await recordWorkerObservedModel(d, { requestKey: 'rk', parentTranscriptPath: parent, agentId: 'a1' })).toBe(true);
    const [row] = await readDispatchRecords(d);
    expect(row.observedModel).toBe('worker-model');
  });

  it('missing worker transcript records UNKNOWN, never the main model', async () => {
    const { d, parent } = setup(null);
    await appendDispatchRecord(d, buildDispatchRecord(route, { requestKey: 'rk' }));
    await recordWorkerObservedModel(d, { requestKey: 'rk', parentTranscriptPath: parent, agentId: 'a1' });
    const [row] = await readDispatchRecords(d);
    expect(row.observedModel).toBe('UNKNOWN');
    expect(JSON.stringify(row)).not.toContain('main-model');
  });

  it('rejects unsafe agent ids and absent requestKey', async () => {
    expect(subagentTranscriptPath('/a/s.jsonl', '../x')).toBeNull();
    expect(subagentTranscriptPath('/a/s.jsonl', 'a1')).toBe(path.join('/a/s', 'subagents', 'agent-a1.jsonl'));
    expect(await recordWorkerObservedModel(tmp(), { parentTranscriptPath: '/a/s.jsonl', agentId: 'a1' })).toBe(false);
  });
});
