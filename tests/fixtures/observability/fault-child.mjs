/**
 * fault-child.mjs (TASK-002) — spawned by tests/core/observability/
 * faults.test.js to put REAL bytes on disk that the parent then faults
 * (SIGKILL, chmod 0, byte-flip). Writes into FAULT_ROOT only; the parent
 * guarantees FAULT_ROOT lives under os.tmpdir().
 *
 * Modes (env FAULT_MODE):
 *   emit-and-torn  — emit+flush N records through the real recorder, then
 *                    write a real partial JSONL row to active.jsonl (the
 *                    torn byte tail a SIGKILL mid-flush leaves behind),
 *                    print TORN-WRITTEN, stay alive for the parent's kill.
 *   seal-then-idle — emit+flush N records, rotateIfNeeded to a real seal,
 *                    print SEALED <name>, stay alive for the parent's kill.
 *   backpressure   — real recorder with a real slow writer; emit faster
 *                    than the drain rate, flush with a deadline, print
 *                    REPORT <json> with counters, exit 0.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import {
  appendRecord,
  rotateIfNeeded,
} from '../../../src/core/observability/segments/retention.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const root = process.env.FAULT_ROOT;
const mode = process.env.FAULT_MODE;
const N = Number.parseInt(process.env.FAULT_RECORDS || '5', 10);
const QUEUE = Number.parseInt(process.env.FAULT_QUEUE || '8', 10);
const WRITER_DELAY = Number.parseInt(process.env.FAULT_WRITER_DELAY_MS || '80', 10);
const DEADLINE = Number.parseInt(process.env.FAULT_DEADLINE_MS || '200', 10);

if (!root || !path.resolve(root).startsWith(os.tmpdir())) {
  console.error('FAULT_ROOT must live under os.tmpdir()');
  process.exit(2);
}
fs.mkdirSync(root, { recursive: true });

const STAGED = { observability: { stage: 'default' } };

function rec(i) {
  return {
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    trace_id: 'trace-fault-child',
    payload: { operation: 'fault-child' },
    sequence: i,
    privacy_class: 'private',
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function emitAndFlush(recorder, n) {
  for (let i = 1; i <= n; i += 1) recorder.emit(rec(i));
  return recorder.flush({ deadlineMs: 10000 });
}

if (mode === 'emit-and-torn') {
  const recorder = createRecorder({ root, config: STAGED });
  const flushed = await emitAndFlush(recorder, N);
  if (flushed.status !== 'ok') {
    console.error(`flush failed: ${JSON.stringify(flushed)}`);
    process.exit(3);
  }
  // Real torn tail: a partial JSONL row with no trailing newline — exactly
  // what a SIGKILL between write chunks leaves in active.jsonl.
  const partial = JSON.stringify(rec(N + 1)).slice(0, 40);
  fs.appendFileSync(path.join(root, 'active.jsonl'), partial);
  console.log('TORN-WRITTEN');
  await sleep(60000); // parent SIGKILLs
} else if (mode === 'seal-then-idle') {
  const recorder = createRecorder({ root, config: STAGED });
  const flushed = await emitAndFlush(recorder, N);
  if (flushed.status !== 'ok') {
    console.error(`flush failed: ${JSON.stringify(flushed)}`);
    process.exit(3);
  }
  const rotated = await rotateIfNeeded(root, { maxSegmentAgeMs: 0 });
  if (!rotated.ok || !rotated.rotated) {
    console.error(`rotate failed: ${JSON.stringify(rotated)}`);
    process.exit(3);
  }
  console.log(`SEALED ${rotated.name}`);
  await sleep(60000);
} else if (mode === 'backpressure') {
  // Real slow writer: still goes through appendRecord→disk, just delayed,
  // so the emit rate genuinely outruns the drain rate.
  const slowWriter = async (record) => {
    await sleep(WRITER_DELAY);
    return appendRecord(root, record);
  };
  const recorder = createRecorder({ root, config: STAGED, queueSize: QUEUE, writer: slowWriter });
  let queueFull = 0;
  for (let i = 1; i <= N; i += 1) {
    const r = recorder.emit(rec(i));
    if (r.status === 'dropped' && r.reason === 'queue-full') queueFull += 1;
  }
  const flush = await recorder.flush({ deadlineMs: DEADLINE });
  console.log('CHILD-READY');
  console.log(`REPORT ${JSON.stringify({ queue_full: queueFull, health: recorder.health(), flush })}`);
  process.exit(0);
} else {
  console.error(`unknown FAULT_MODE ${mode}`);
  process.exit(2);
}
