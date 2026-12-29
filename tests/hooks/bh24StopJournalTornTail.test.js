import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { withAsyncLock } from '../../template_project/.claude/ukit/runtime/async-lock.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-torn-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const put = (id) => recordExecutionReceipt({
  projectRoot: root, toolName: 'Bash', deadlineMs: 300,
  payload: { session_id: 's1', tool_use_id: id, tool_input: { command: `npm test ${id}` }, tool_response: { stdout: 'ok', exit_code: 0 } },
});

describe('a journal left with half a line by a killed producer', () => {
  it('keeps the next receipt', async () => {
    const routes = path.join(root, '.ukit/storage/cache/route-state');
    fs.mkdirSync(routes, { recursive: true });
    fs.writeFileSync(path.join(routes, 's1.json'), JSON.stringify({ sessionId: 's1', ts: Date.now(), taskInstanceId: 'task-a' }));
    await put('t0');
    const target = path.join(root, '.ukit/storage/cache/exec-ledger/s1.json');
    await withAsyncLock(target, { deadlineMs: 2000 }, async () => {
      await put('t1');
      fs.truncateSync(`${target}.journal`, fs.statSync(`${target}.journal`).size - 20);
      await expect(put('t2')).resolves.toMatchObject({ journaled: true });
    });
    await put('t3');
    const ledger = JSON.parse(fs.readFileSync(target, 'utf8'));
    expect(ledger.receipts.map((r) => r.toolUseId)).toEqual(['t0', 't2', 't3']);
    expect(ledger.journalQuarantined).toBe(1);
  }, 30000);
});
