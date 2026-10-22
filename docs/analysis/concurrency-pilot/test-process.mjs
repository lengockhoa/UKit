// Local process controls, not provider/concurrency benchmark evidence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createPilotSupervisor } from './pilot-process.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const job = (id, script, role = 'implementation', extra = {}) => ({ id, role, command: process.execPath, args: ['-e', script], ...extra });
const stream = (input = 10) => [
  { type: 'system', subtype: 'init', model: 'unic-sonnet', tools: ['Read'], mcp_servers: [] },
  { type: 'assistant', message: { model: 'opaque', usage: { input_tokens: 9999999 } } },
  { type: 'result', is_error: false, subagent_stats: { spawned: 0 }, usage: { input_tokens: input, output_tokens: 2, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } },
];
const output = (events) => `console.log(${JSON.stringify(events.map(JSON.stringify).join('\n'))})`;
for (const cap of [2, 4]) test(`shared child cap ${cap}, main supervised outside cap`, async () => {
  const s = createPilotSupervisor({ cap, deadlineMs: 5000, termGraceMs: 40 });
  try {
    const jobs = Array.from({ length: cap + 2 }, (_, i) => s.submit(job(`c${i}`, 'setTimeout(()=>{},120)', i % 2 ? 'review' : 'implementation')));
    const m = s.submit(job('main', 'setTimeout(()=>{},120)', 'main'));
    assert.equal(s.state.active, cap);
    assert.equal(s.state.mainActive, 1);
    assert.ok((await Promise.all([...jobs, m])).every((r) => r.code === 0));
    assert.equal(s.state.peak, cap);
    assert.equal(s.state.active, 0);
    assert.equal(s.state.mainActive, 0);
    assert.equal(s.events.filter((e) => e.event === 'close').length, cap + 3);
  } finally { await s.stop(); }
});
test('deadline kills owned main and children, rejects queue, foreign process survives', async () => {
  const foreign = spawn(process.execPath, ['-e', 'setInterval(()=>{},100)'], { detached: true, stdio: 'ignore' });
  const s = createPilotSupervisor({ cap: 2, deadlineMs: 350, termGraceMs: 40 });
  try {
    const script = "process.on('SIGTERM',()=>{});setInterval(()=>{},100)";
    const results = await Promise.all([s.submit(job('a', script)), s.submit(job('b', script)), s.submit(job('queued', script)), s.submit(job('m', script, 'main'))]);
    assert.equal(results[2].dispatched, false);
    assert.ok(results.filter((r) => r.dispatched).every((r) => r.signal === 'SIGKILL'));
    assert.ok(s.events.some((e) => e.event === 'signal' && e.signal === 'SIGKILL'));
    assert.equal(s.state.active, 0);
    process.kill(foreign.pid, 0);
    assert.ok(s.events.filter((e) => e.event === 'signal').every((e) => e.pgid !== foreign.pid));
  } finally { await s.stop(); process.kill(-foreign.pid, 'SIGKILL'); }
});
test('exit with inherited stdio kills owned descendants before slot reuse', async () => {
  const s = createPilotSupervisor({ cap: 2, deadlineMs: 3000, termGraceMs: 40 });
  try {
    const r = await s.submit(job('leak', "require('child_process').spawn(process.execPath,['-e','setInterval(()=>{},100)'],{stdio:['ignore','inherit','inherit']});setTimeout(()=>process.exit(0),50)"));
    assert.equal(r.code, 0);
    assert.ok(s.events.some((e) => e.event === 'signal' && e.id === 'leak'));
    assert.ok(s.events.findIndex((e) => e.event === 'signal') < s.events.findIndex((e) => e.event === 'close'));
    assert.equal(s.state.inflight, 0);
    await sleep(50);
    assert.throws(() => process.kill(-r.pgid, 0), /ESRCH/);
  } finally { await s.stop(); }
});
test('spawn error is recorded then settled on close; IDs attempted once', async () => {
  const s = createPilotSupervisor({ cap: 2, deadlineMs: 3000 });
  try {
    const r = await s.submit({ id: 'bad', command: '/ukit-nonexistent-pilot-binary' });
    assert.match(r.error, /ENOENT/);
    assert.equal(s.state.active, 0);
    assert.ok(s.events.findIndex((e) => e.event === 'spawn_error') < s.events.findIndex((e) => e.event === 'close'));
    await assert.rejects(s.submit(job('bad', '')), /duplicate/);
  } finally { await s.stop(); }
});
test('authoritative final counted once, not message/modelUsage', async () => {
  const s = createPilotSupervisor({ cap: 2, deadlineMs: 3000, requireUsagePerJob: true });
  try {
    await s.submit(job('valid', output(stream()), 'implementation', { allowedTools: ['Read'], expectedModel: 'unic-sonnet' }));
    assert.equal(s.getUsage().input, 10);
    assert.equal(s.getUsage().output, 2);
    assert.equal(s.state.admissionOpen, true);
  } finally { await s.stop(); }
});
test('missing final usage closes admission before queued dispatch; remains UNKNOWN', async () => {
  const s = createPilotSupervisor({ cap: 2, deadlineMs: 3000, requireUsagePerJob: true, termGraceMs: 30 });
  try {
    const a = s.submit(job('missing', output(stream().slice(0, 2))));
    const b = s.submit(job('long', 'setInterval(()=>{},100)'));
    const c = s.submit(job('never', output(stream())));
    const results = await Promise.all([a,b,c]);
    assert.equal(results[2].dispatched, false);
    assert.match(s.state.closeReason, /usage-missing/);
    assert.equal(s.getUsage().input, null);
  } finally { await s.stop(); }
});
test('threshold at final arrival immediately stops other workers and queued dispatch', async () => {
  const s = createPilotSupervisor({ cap: 2, deadlineMs: 3000, requireUsagePerJob: true, termGraceMs: 30 });
  try {
    const results = await Promise.all([s.submit(job('threshold', output(stream(600000)))), s.submit(job('long', 'setInterval(()=>{},100)')), s.submit(job('never', output(stream())))]);
    assert.equal(results[2].dispatched, false);
    assert.equal(s.getUsage().noncache, 600002);
    assert.match(s.state.closeReason, /threshold/);
  } finally { await s.stop(); }
});
test('event sink failure closes admission without breaking process cleanup', async () => {
  const s = createPilotSupervisor({ cap: 2, deadlineMs: 3000, termGraceMs: 30, onEvent: () => { throw Error('controlled sink failure'); } });
  try {
    const r = await s.submit(job('sink', 'setInterval(()=>{},100)'));
    assert.equal(s.state.inflight, 0);
    assert.equal(s.state.admissionOpen, false);
    assert.match(s.state.closeReason, /event-sink-error/);
    assert.ok(r.dispatched);
  } finally { await s.stop(); }
});
test('actual unsafe init immediately stops process without waiting for final', async () => {
  const s = createPilotSupervisor({ cap: 2, deadlineMs: 3000, termGraceMs: 30 });
  try {
    const r = await s.submit(job('unsafe', output([{ type: 'system', subtype: 'init', model: 'unic-sonnet', tools: ['Read','Agent'], mcp_servers: [] }]) + ';setInterval(()=>{},100)', 'review', { allowedTools: ['Read'], expectedModel: 'unic-sonnet' }));
    assert.match(s.state.closeReason, /invalid-init/);
    assert.notEqual(r.signal, null);
    assert.equal(s.state.admissionOpen, false);
  } finally { await s.stop(); }
});
