// Non-generation real-host controls. Existing paid probes provide init inventory.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createPilotSupervisor } from './pilot-process.mjs';
const checkpoint = JSON.parse(fs.readFileSync(new URL('./CHECKPOINT.json', import.meta.url)));
const root = checkpoint.preparation.controlRoot;
const evidence = [];
for (const cap of [2, 4]) test(`real CLI --version cap ${cap}, supervised main`, async () => {
  const sup = createPilotSupervisor({ cap, deadlineMs: 10000, termGraceMs: 100 });
  try {
    const results = await Promise.all(Array.from({ length: cap + 2 }, (_, i) => sup.submit({ id: `cli-${i}`, role: i === cap + 1 ? 'main' : 'review', command: '/Users/lenk/.local/bin/claude', args: ['--version'] })));
    assert.ok(results.every((r) => r.code === 0 && /Claude Code/.test(r.stdout)));
    assert.equal(sup.state.peak, cap);
    assert.ok(sup.events.some((e) => e.event === 'spawn' && e.role === 'main'));
    evidence.push({ cap, control: 'version-no-generation', results, events: sup.events });
  } finally { await sup.stop('control-finished'); }
});
test('real CLI startup deadline closes queue and cleans owned process', async () => {
  const sup = createPilotSupervisor({ cap: 2, deadlineMs: 1, termGraceMs: 100 });
  try {
    const r = await Promise.all(Array.from({ length: 4 }, (_, i) => sup.submit({ id: `deadline-${i}`, command: '/Users/lenk/.local/bin/claude', args: ['--version'] })));
    assert.equal(sup.state.admissionOpen, false);
    assert.equal(sup.state.inflight, 0);
    assert.ok(r.some((x) => !x.dispatched));
    evidence.push({ control: 'startup-deadline-no-generation', results: r, events: sup.events });
  } finally { await sup.stop(); }
});
test.after(() => fs.writeFileSync(`${root}/cli-control-evidence.json`, JSON.stringify(evidence, null, 2), { flag: 'wx' }));
