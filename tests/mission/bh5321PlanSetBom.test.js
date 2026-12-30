// Round 21: `ukit mission plan set <file>` rejected a plan JSON that starts with a UTF-8 byte order mark (Windows
// editors, PowerShell 5 Set-Content -Encoding UTF8), and `metrics --compare` read such a saved run as unreadable. 2 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5321-bom-'));
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
});
afterEach(() => {
  process.exitCode = 0;
  fs.rmSync(root, { recursive: true, force: true });
});

const run = async (...argv) => {
  const lines = [];
  process.exitCode = 0;
  await runMission({ projectRoot: root, argv, log: (l) => lines.push(String(l)), sessionKey: 'bh5321-thread' });
  const code = process.exitCode || 0;
  process.exitCode = 0;
  return { code, out: lines.join('\n') };
};

describe('JSON files with a byte order mark', () => {
  it('plan set accepts a BOM plan file', async () => {
    await run('capture', 'Add a login page with OTP.');
    fs.writeFileSync(path.join(root, 'plan.json'), `\uFEFF${JSON.stringify({ objective: 'Login OTP', milestones: [{ id: 'M1', title: 'Login page' }] })}`);
    const r = await run('plan', 'set', 'plan.json');
    expect(r.code).toBe(0);
    expect((await run('plan', 'show')).out).toContain('Start M1: Login page');
  });

  it('metrics --compare reads BOM saved runs', async () => {
    await run('capture', 'Add a login page with OTP.');
    const saved = (await run('metrics', '--json')).out;
    fs.writeFileSync(path.join(root, 'a.json'), `\uFEFF${saved}`);
    fs.writeFileSync(path.join(root, 'b.json'), `\uFEFF${saved}`);
    const r = await run('metrics', '--compare', 'a.json', 'b.json');
    expect(r.out).not.toContain('cannot read both runs');
    expect(r.code).toBe(0);
  });
});
