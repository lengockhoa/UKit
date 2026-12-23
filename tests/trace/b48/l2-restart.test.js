// Verification after its processes were killed and after the machine restarted, measured in a virtual machine by a hosted job.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const doc = JSON.parse(read('docs/release/evidence/v5-b48-l2-restart.json'));
const [prepare, killed, orderly, leave, reset] = doc.phases;
const run = (phase, name) => phase.runs.find((r) => r.name === name);
const files = (r) => [r.files.executed, r.files.cached + r.files.unaffected];
const total = (r) => r.index.wallMs + r.run.wallMs;

describe('UVE:679 recovery after killed processes and after a system restart', () => {
  it('UVE:679 the processes of a working run were killed in the same boot; the machine then restarted twice, once in order and once without warning', () => {
    expect(doc.phases.map((p) => p.phase)).toEqual(['prepare', 'killed', 'restarted', 'leave', 'restarted']);
    expect(killed.bootId).toBe(prepare.bootId); expect(killed.interrupted.vitestProcesses).toBeGreaterThan(1);
    expect(leave.bootId).toBe(orderly.bootId); expect(leave.interrupted.vitestProcesses).toBeGreaterThan(1);
    expect(new Set([prepare.bootId, orderly.bootId, reset.bootId]).size).toBe(3); for (const p of [orderly, reset]) expect(p.uptimeS).toBeLessThan(60);
  });
  it('UVE:679 every step has its time, processor time, memory and disk traffic, passed, and could reuse results', () => {
    const runs = doc.phases.flatMap((p) => p.runs); expect(runs).toHaveLength(11);
    for (const r of runs) {
      expect([r.verdict, r.gateOpen, r.forcedAll, r.error]).toEqual(['PASS', true, null, null]); expect(r.files.executed + r.files.cached + r.files.unaffected).toBe(100);
      for (const part of [r.index, r.run]) { for (const k of ['wallMs', 'cpuS', 'treeRssPeakMB']) expect(part[k]).toBeGreaterThan(0); for (const k of ['diskReadMB', 'diskWrittenMB']) expect(part[k]).toBeGreaterThanOrEqual(0); }
    }
  });
  it('UVE:679 a killed run costs that run once more and nothing else; its unfinished results are never taken as passes', () => {
    const cold = run(prepare, 'cold').run; const again = run(killed, 'after-kill');
    expect(files(again)).toEqual([96, 4]); expect(again.casesRun).toBe(1920); expect(again.run.wallMs).toBeLessThan(cold.wallMs * 1.1); expect(again.run.treeRssPeakMB).toBeLessThan(cold.treeRssPeakMB * 1.1);
    expect(files(run(killed, 'unchanged'))).toEqual([0, 100]);
  });
  it('UVE:679 stored results survive a restart; a power cut in the middle of a run costs that run once more', () => {
    const first = run(orderly, 'first-after-restart'); expect(files(first)).toEqual([0, 100]); expect(total(first)).toBeLessThan(2000); expect(first.run.diskReadMB).toBeGreaterThan(1); // the file cache really was empty
    expect(files(run(orderly, 'shared-core-change'))).toEqual([96, 4]);
    expect(files(run(reset, 'first-after-restart'))).toEqual([96, 4]); expect(files(run(reset, 'unchanged'))).toEqual([0, 100]);
  });
  it('the table in uve-scale.md shows the recorded numbers', () => {
    const rows = read('docs/release/uve-scale.md').split('## After killed processes and after a restart of the machine')[1].split('\n').filter((l) => /^\| .* s \|/.test(l)).map((l) => l.split('|').slice(2, 7).map((c) => Number.parseFloat(c)));
    const want = [[prepare, 'cold'], [prepare, 'unchanged'], [killed, 'after-kill'], [killed, 'unchanged'], [orderly, 'first-after-restart'], [orderly, 'shared-core-change'], [reset, 'first-after-restart'], [reset, 'unchanged']].map(([p, n]) => run(p, n));
    expect(rows).toHaveLength(want.length);
    want.forEach((r, i) => { const cpu = r.index.cpuS + r.run.cpuS; expect(rows[i]).toEqual([r.files.executed, Number((total(r) / 1000).toFixed(1)), Number(cpu.toFixed(cpu < 10 ? 1 : 0)), r.run.treeRssPeakMB, Math.round(r.run.diskReadMB)]); });
  });
});
