// @test-size small
// V5-02: `ukit mission goal native|condition` — read-only view of the host Goal and the proposed goal condition.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

let root;
let lines;
const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w150-goal-')); lines = []; process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

describe('ukit mission goal', () => {
  // V5-02 #082 #287
  it('native --engine claude reads the transcript goal and lists the host operations', async () => {
    const t = path.join(root, 't.jsonl');
    fs.writeFileSync(t, `${JSON.stringify({ type: 'system', subtype: 'local_command', content: '<local-command-stdout>Goal set: ship it</local-command-stdout>', commandRun: { command: 'goal', args: 'ship it' }, timestamp: 'x', version: '2.1.332', isSidechain: false })}\n`);
    await run('goal', 'native', '--engine', 'claude', '--transcript', t, '--json');
    const out = JSON.parse(lines.join('\n'));
    expect(out).toMatchObject({ host: 'claude', status: 'active', condition: 'ship it', maxCondition: 4000 });
    expect(out.operations).toContain('/goal clear');
    expect(process.exitCode).toBe(0);
  });
  // V5-02 #095
  it('native --engine omp reports the state as unobservable', async () => {
    await run('goal', 'native', '--engine', 'omp');
    expect(lines.join('\n')).toMatch(/omp unobservable/);
  });
  // V5-02 #083
  it('condition proposes a compact English condition for the captured task, never sets it', async () => {
    await run('capture', 'Add a retry flag to the deploy script.');
    lines = [];
    await run('goal', 'condition', '--json');
    const r = JSON.parse(lines.join('\n'));
    expect(r.condition).toMatch(/^UKit mission M-\S+ prompt \S+: Add a retry flag to the deploy script\./);
    expect(r).toMatchObject({ authorized: false, maxLength: 4000 });
  });
  it('rejects an unknown goal operation or engine', async () => {
    await run('goal', 'set', 'x');
    expect(process.exitCode).toBe(1);
    process.exitCode = 0;
    await run('goal', 'native', '--engine', 'vim');
    expect(process.exitCode).toBe(1);
  });
});
