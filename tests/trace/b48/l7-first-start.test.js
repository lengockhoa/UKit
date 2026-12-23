// UVE:773 — how long the native program takes to start on a machine that never ran it, and afterwards on the same machine.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import crypto from 'node:crypto';

const read = (f) => fs.readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8');
const record = JSON.parse(read('docs/release/evidence/v5-b48-l7-first-start.json'));
const KEYS = ['darwin-arm64', 'darwin-x64', 'linux-arm64-gnu', 'linux-x64-gnu', 'win32-arm64', 'win32-x64'];
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe('start of the native program on a fresh and on an initialised machine', () => {
  it('UVE:773 every supported system has a first start on a new machine and fifty later starts', () => {
    expect(record.machines.map((m) => m.target).sort()).toEqual(KEYS);
    for (const m of record.machines) {
      expect(m.machine.hosted, m.target).toBe('github-hosted'); expect(m.machine.uptimeS, m.target).toBeLessThan(900); // a machine made for this run
      expect(m.first.status, m.target).toBe(0); expect(m.first.error).toBeNull(); expect(m.again).toMatchObject({ n: 50, failed: 0 });
      // the first start stays within a few starts of any program of that system: no slow initialisation of its own
      expect(m.first.ms, m.target).toBeLessThan(3 * median(m.systemProgramMs)); expect(m.first.ms, m.target).toBeLessThan(25);
      expect(m.copyMs).toHaveLength(3);
    }
  });

  it('UVE:773 the document states the measured figures of each system', () => {
    const text = read('docs/release/uve-scale.md');
    for (const m of record.machines) expect(text).toContain(`| ${m.target} | ${m.first.ms} | ${m.again.medianMs} | ${m.copyMs[0]} | ${median(m.systemProgramMs)} |`);
  });

  it('UVE:773 the measuring script starts the program before it reads or copies the file', () => {
    const src = read('scripts/bench/uve-first-start.mjs'); const first = src.indexOf("const first = start(bin");
    expect(first).toBeGreaterThan(0); for (const later of ['copyFileSync(bin', 'readFileSync(bin)']) expect(src.indexOf(later)).toBeGreaterThan(first);
    const flow = read('.github/workflows/registry-consumer.yml'); const job = flow.slice(flow.indexOf('first start ${{ matrix.os }}')); const steps = job.slice(0, job.indexOf('uve-first-start.mjs'));
    expect(steps).toContain('actions/checkout'); expect(steps).not.toMatch(/yarn |npm |ukit-native/);
  });
});
