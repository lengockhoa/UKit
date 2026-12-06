import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

let root;
let lines;
const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-mission-cli-')); lines = []; process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

describe('ukit mission', () => {
  it('status with no mission is graceful', async () => {
    await run('status');
    expect(lines.join('\n')).toMatch(/none active/);
  });
  it('capture journals a redacted prompt, then status/recall/detail/restore/checkpoint work', async () => {
    await run('capture', 'Add a CSV export to the reports page. token=abcdef1234567890SECRET');
    expect(lines.join('\n')).toMatch(/captured/);
    const all = () => lines.join('\n');
    lines = []; await run('status');
    expect(all()).toMatch(/requirement\(s\)/);
    expect(all()).not.toContain('SECRET');
    lines = []; await run('recall', 'CSV');
    expect(all().length).toBeGreaterThan(0);
    expect(all()).not.toContain('abcdef1234567890SECRET');
    lines = []; await run('detail', 'R-1');
    expect(all().length).toBeGreaterThan(0);
    lines = []; await run('restore');
    expect(all()).not.toContain('abcdef1234567890SECRET');
    lines = []; await run('checkpoint');
    expect(all()).toMatch(/checkpoint #\d+ saved/);
    expect(process.exitCode).toBe(0);
  });
  it('verify records evidence: task ACs turn verified, bad kind and unknown target fail', async () => {
    await run('capture', 'Add a CSV export to the reports page.');
    const store = await import('../../template_project/.claude/ukit/runtime/mission/store.mjs');
    const graph = await import('../../template_project/.claude/ukit/runtime/mission/graph.mjs');
    const mid = store.readActive(root).activeMissionId;
    const state = async () => (await graph.loadGraph({ projectRoot: root, missionId: mid })).state;
    const first = Object.values((await state()).acs);
    expect(first.length).toBeGreaterThan(0);
    lines = []; await run('verify', first[0].id, 'bogus', 'x');
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    lines = []; await run('verify', 'AC-999', 'test', 'x');
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    lines = []; await run('verify', 'all', 'bogus', 'x');
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    const t = Object.values((await state()).tasks).find((x) => (x.acIds || []).length);
    lines = []; await run('verify', t.id, 'test', 'vitest#task token=abcdef1234567890SECRET', '--files=src/a.js');
    expect(lines.join('\n')).toMatch(/verified AC-/);
    const st = await state();
    expect(t.acIds.every((id) => st.acs[id].status === 'verified')).toBe(true);
    expect(JSON.stringify(st.acs)).not.toContain('abcdef1234567890SECRET');
    lines = []; await run('verify', 'all', 'test', 'vitest#cli', '--session');
    expect(lines.join('\n')).not.toContain('--session');
    expect(process.exitCode).toBe(0);
    expect(Object.values((await state()).acs).every((a) => a.status === 'verified')).toBe(true);
    lines = []; await run('verify', 'all', 'test', 'vitest#cli');
    expect(lines.join('\n')).toMatch(/nothing to verify/);
    fs.rmSync(path.join(root, '.ukit'), { recursive: true, force: true });
    lines = []; await run('verify', 'all', 'test', 'x');
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
  });
  it('capture without a prompt fails with a message; help prints usage', async () => {
    await run('capture');
    expect(process.exitCode).toBe(1);
    lines = []; await run('--help');
    expect(lines[0]).toMatch(/Usage: ukit mission/);
  });
});
