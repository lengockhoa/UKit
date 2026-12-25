import { expect, it } from 'vitest';
import { tolerateLateReport } from './late-report-answer.mjs';

const rejecting = (message) => async () => { throw new Error(message); };

it('a progress report whose answer was read too late is not an error', async () => {
  const rpc = tolerateLateReport({ onTaskUpdate: rejecting('[vitest-worker]: Timeout calling "onTaskUpdate"') });
  await expect(rpc.onTaskUpdate([])).resolves.toBeUndefined();
});

it('every other failure and every other call is passed on', async () => {
  const fetch = rejecting('[vitest-worker]: Timeout calling "fetch"');
  const rpc = tolerateLateReport({ onTaskUpdate: rejecting('channel closed'), fetch });
  await expect(rpc.onTaskUpdate([])).rejects.toThrow('channel closed');
  expect(rpc.fetch).toBe(fetch);
  await expect(tolerateLateReport({ onTaskUpdate: async (packs) => packs.length }).onTaskUpdate([1, 2])).resolves.toBe(2);
});

it('is in place in the worker that runs this file', () => {
  expect(globalThis.__vitest_worker__.ukitLateReport).toBe(true);
});
