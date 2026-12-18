// @test-size medium
// b24 F2: the evaluator's valid prior state (recorded AC evidence + run records + closure verdict) survives a REPEAT real install
// and is still honoured by the installed verify / close-check runtime (444, V5-10). 1 case, real install pipeline + real CLI.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installConsumer } from '../../mission/w163InstalledHarness.js';
import { runMission } from '../../../src/cli/commands/mission.js';

let c;
beforeAll(async () => {
  c = await installConsumer();
  const git = (...a) => execFileSync('git', a, { cwd: c.tmp, encoding: 'utf8' });
  git('init', '-q'); git('config', 'user.email', 'b24@example.invalid'); git('config', 'user.name', 'b24');
  fs.writeFileSync(path.join(c.tmp, 'a.js'), 'x\n');
  git('add', '.'); git('commit', '-qm', 'init');
}, 60000);
afterAll(async () => { await c.rm(); });
const cli = async (...argv) => { const lines = []; await runMission({ projectRoot: c.tmp, argv, log: (l) => lines.push(l), sessionKey: 's1' }); return lines.join('\n'); };
const missionDir = () => { const base = path.join(c.tmp, '.ukit/storage/mission'); return path.join(base, fs.readdirSync(base).find((n) => n.startsWith('M-'))); };
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

describe('evaluator prior state across a repeat install', () => {
  it('[b24-444-prior] recorded evidence, run record and closure verdict survive a repeat install and the installed verify/close-check still honour them', async () => {
    await cli('capture', 'Add pagination to the audit table.');
    const ac = 'AC-1';
    const cmd = 'node -e "console.log(\'pagination passed\')"';
    expect(await cli('verify', ac, 'test', cmd, '--run')).toContain(`verified ${ac} by test ${cmd}`);
    const before = JSON.parse(await cli('close-check', '--json'));
    expect(before.verdict).toBe('closable');
    const events = path.join(missionDir(), 'events.jsonl');
    const graphFiles = fs.readdirSync(missionDir());
    const digest = Object.fromEntries(graphFiles.filter((f) => fs.statSync(path.join(missionDir(), f)).isFile()).map((f) => [f, sha(path.join(missionDir(), f))]));
    expect(fs.readFileSync(events, 'utf8')).toContain('verify.run');

    await c.install(); // repeat install over the existing prior state

    for (const [f, d] of Object.entries(digest)) expect(sha(path.join(missionDir(), f)), f).toBe(d); // prior state untouched
    const after = JSON.parse(await cli('close-check', '--json')); // installed runtime reads it and keeps the verdict
    expect(after.verdict).toBe('closable');
    expect(after.audit).toEqual(before.audit);
    // installed verify still refuses a failing run and does not disturb the verified AC
    expect(await cli('verify', ac, 'test', 'node -e "process.exit(3)"', '--run')).toContain('refused');
    expect(JSON.parse(await cli('close-check', '--json')).verdict).toBe('closable');
    const runs = fs.readFileSync(events, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.kind === 'verify.run');
    expect(runs.map((r) => r.data.status)).toEqual(['passed', 'failed']);
    expect(runs[0].data.invocation).toBe(cmd);
  }, 60000);
});
