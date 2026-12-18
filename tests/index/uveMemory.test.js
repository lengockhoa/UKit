import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cgroupAvailableMb, readMemory, memoryAdmits, parseVmStat, parseProcStat, procStartTime, recordRss, predictMemMb, DEFAULT_MEM_ESTIMATE_MB } from '../../template_project/.claude/ukit/index/uve-slots.mjs';

const MB = 1048576;
const files = (m) => (f) => { if (f in m) return m[f]; throw new Error('ENOENT'); };
const V2 = '/sys/fs/cgroup/memory.max'; const V2U = '/sys/fs/cgroup/memory.current';
const V1 = '/sys/fs/cgroup/memory/memory.limit_in_bytes'; const V1U = '/sys/fs/cgroup/memory/memory.usage_in_bytes';

describe('cgroup parsing (fixtures; Linux execution UNVERIFIED)', () => {
  it('v2 limit minus usage', () => {
    expect(cgroupAvailableMb(files({ [V2]: `${1024 * MB}\n`, [V2U]: `${300 * MB}\n` }))).toEqual({ availableMb: 724, version: 'v2' });
  });
  it('v2 "max" falls through to v1', () => {
    expect(cgroupAvailableMb(files({ [V2]: 'max\n', [V2U]: '1\n', [V1]: String(512 * MB), [V1U]: String(12 * MB) }))).toEqual({ availableMb: 500, version: 'v1' });
  });
  it('v1 unlimited sentinel and missing files give null', () => {
    expect(cgroupAvailableMb(files({ [V1]: '9223372036854771712', [V1U]: '5' }))).toBeNull();
    expect(cgroupAvailableMb(files({}))).toBeNull();
  });
  it('usage above limit clamps to 0', () => {
    expect(cgroupAvailableMb(files({ [V2]: String(10 * MB), [V2U]: String(20 * MB) })).availableMb).toBe(0);
  });
  it('linux readMemory prefers the cgroup bound but never exceeds host free', () => {
    const r = readMemory({ platform: 'linux', freemem: () => 400 * MB, readFile: files({ [V2]: String(1024 * MB), [V2U]: '0' }) });
    expect(r).toMatchObject({ availableMb: 400, source: 'cgroup-v2' });
  });
});

describe('readers and admission', () => {
  const vm = 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free:   1000.\nPages inactive: 500.\nPages speculative: 100.\nPages purgeable: 0.\n';
  it('parses vm_stat', () => { expect(parseVmStat(vm)).toBe(Math.round((1600 * 16384) / MB)); });
  it('darwin uses vm_stat + kern.memorystatus_level pressure (injected)', () => {
    const exec = (c) => (c === 'vm_stat' ? vm : '8\n');
    expect(readMemory({ platform: 'darwin', exec })).toMatchObject({ source: 'vm_stat', pressure: 'critical' });
  });
  it('windows and failing darwin fall back to os.freemem (Windows UNVERIFIED)', () => {
    expect(readMemory({ platform: 'win32', freemem: () => 900 * MB })).toMatchObject({ availableMb: 900, source: 'os.freemem' });
    expect(readMemory({ platform: 'darwin', freemem: () => 800 * MB, exec: () => { throw new Error('x'); } }).source).toBe('os.freemem');
  });
  it('memoryAdmits refuses on critical pressure or too little memory', () => {
    expect(memoryAdmits({ availableMb: 99999, pressure: 'critical', source: 's' }, 100).ok).toBe(false);
    expect(memoryAdmits({ availableMb: 1000, pressure: 'normal', source: 's' }, 900).ok).toBe(false);
    expect(memoryAdmits({ availableMb: 4000, pressure: 'normal', source: 's' }, 900).ok).toBe(true);
    expect(memoryAdmits({ availableMb: 1500, pressure: 'warn', source: 's' }, 900).ok).toBe(false);
  });
  it('proc start time: linux stat parsing with spaces in comm, darwin via ps', () => {
    const stat = `42 (my (weird) proc) S ${Array.from({ length: 18 }, () => '0').join(' ')} 123456 0 0`;
    expect(parseProcStat(stat)).toBe('123456');
    expect(procStartTime(42, { platform: 'linux', readFile: () => stat })).toBe('123456');
    expect(procStartTime(42, { platform: 'darwin', exec: () => ' Mon Dec 7 12:00:00 2026\n' })).toBe('Mon Dec 7 12:00:00 2026');
    expect(procStartTime(42, { platform: 'win32' })).toBeNull();
  });
});

describe('RSS telemetry', () => {
  let dir; let env;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-rss-')); env = { UKIT_UVE_SLOTS_DIR: dir }; });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });
  it('unknown key gets the conservative default', () => { expect(predictMemMb('nope', { env })).toBe(DEFAULT_MEM_ESTIMATE_MB); });
  it('predicts max high-water +20% and keeps a bounded window', () => {
    recordRss('k', 500, { env }); recordRss('k', 1000, { env });
    expect(predictMemMb('k', { env })).toBe(1200);
    for (let i = 0; i < 12; i += 1) recordRss('k', 100, { env, keep: 10 });
    expect(predictMemMb('k', { env })).toBe(120);
  });
  it('ignores invalid samples', () => { expect(recordRss('k', NaN, { env })).toBe(false); expect(recordRss('k', 0, { env })).toBe(false); });
});
