// @test-size small
// Real slot scheduler (acquireSlot + its on-disk queue/state.json bookkeeping, cap 1, injected clock) under a stream of urgent
// arrivals: the test keeps NO boost counter; fairness comes only from the product's state file. 2 cases.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { acquireSlot } from '../../../template_project/.claude/ukit/index/uve-slots.mjs';

let dir; let env;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b23-slots-')); env = { UKIT_UVE_SLOTS_DIR: dir }; });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
const okMem = () => ({ availableMb: 100000, source: 'test', pressure: 'normal' });

// A holder owns the only slot; a normal "victim" waits; a fresh urgent arrives before EVERY grant. Returns the grant order.
async function runStream({ maxBoosts, maxGrants }) {
  let clock = 1000;
  const now = () => clock;
  const sleep = async () => { clock += 10; await new Promise((r) => setImmediate(r)); };
  const o = (extra) => ({ env, cap: 1, pollMs: 5, installHandlers: false, memory: okMem, now, sleep, maxBoosts, timeoutMs: 1e9, ...extra });
  const order = []; const done = [];
  let launched = 0;
  const launchUrgent = () => {
    const name = `u${launched++}`;
    done.push(acquireSlot(o({ priority: 'urgent' })).then((h) => {
      order.push(name);
      if (launched < maxGrants && !order.includes('victim')) launchUrgent(); // next urgent is queued before this grant is released
      h.release();
    }));
    clock += 1;
  };
  const holder = await acquireSlot(o());
  done.push(acquireSlot(o({ priority: 'normal' })).then((h) => { order.push('victim'); h.release(); }));
  clock += 1;
  launchUrgent();
  holder.release();
  // Wait for the queue to drain (every waiter eventually runs; the question is WHEN the victim runs).
  while (done.length < launched + 1) await new Promise((r) => setImmediate(r));
  await Promise.all(done);
  return order;
}

describe('slot scheduler fairness through the real acquireSlot', () => {
  it('anti-starvation: a normal waiter is admitted within maxBoosts+1 grants using the scheduler own state file', async () => {
    const maxBoosts = 3;
    const order = await runStream({ maxBoosts, maxGrants: 12 });
    const served = order.indexOf('victim') + 1;
    expect(served).toBeGreaterThan(0);
    expect(served).toBeLessThanOrEqual(maxBoosts + 1);
    // the product's own bookkeeping was reset by the non-boosted grant (state.json is written by acquireSlot)
    expect(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'))).toHaveProperty('consecutiveBoosts');
  });

  it('control: with the boost cap raised beyond the stream the same urgent stream keeps the normal waiter waiting', async () => {
    const order = await runStream({ maxBoosts: 1000, maxGrants: 8 });
    expect(order.indexOf('victim')).toBeGreaterThan(7); // served only after all 8 urgent grants
  });
});
