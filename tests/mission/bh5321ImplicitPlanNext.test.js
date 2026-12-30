// Round 21: a side-effect intent opens an implicit plan (no milestones). Once its receipt was recorded, nextStep called
// that plan "complete", so `mission plan show` printed an empty milestone line plus "next (complete): complete" and
// `mission restore` dropped the mission's own NEXT line although the task was still open. 3 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5321-implicit-'));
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

describe('implicit plan opened by a side-effect intent', () => {
  it('keeps the mission NEXT line in restore once the side effect is reconciled', async () => {
    await run('capture', 'Add a login page with OTP and tests.');
    await run('plan', 'intent', 'I1', 'git push', 'origin');
    await run('plan', 'receipt', 'I1', 'success', 'abc123');
    const { out } = await run('restore', '--full');
    expect(out).toMatch(/^NEXT: Start T-1/m);
    expect(out).not.toContain('next (complete)');
  });

  it('plan show prints no empty milestone line and no "complete" next step', async () => {
    await run('capture', 'Add a login page with OTP and tests.');
    await run('plan', 'intent', 'I1', 'git push', 'origin');
    await run('plan', 'receipt', 'I1', 'success', 'abc123');
    const { out } = await run('plan', 'show');
    expect(out).toContain('side effects of this task');
    expect(out.split('\n')).not.toContain('- ');
    expect(out).not.toContain('next (complete)');
  });

  it('still leads with reconciling an intent that has no receipt', async () => {
    await run('capture', 'Add a login page with OTP and tests.');
    await run('plan', 'intent', 'I1', 'git push', 'origin');
    const { out } = await run('restore', '--full');
    expect(out).toContain('next (reconcile-mutation)');
    expect(out).not.toMatch(/^NEXT: /m);
  });
});
