// Round 21: with no captured mission, `ukit mission plan authority <v>` (exit 0 = a recorded grant covers it) and
// every plan write printed "none active" and exited 0 although nothing was recorded. Reads still exit 0. 3 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5321-nomission-'));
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

describe('mission plan without an active mission', () => {
  it('plan authority is NOT COVERED with exit 1', async () => {
    const r = await run('plan', 'authority', '1.2.3');
    expect(r.code).toBe(1);
    expect(r.out).toContain('NOT COVERED');
  });

  it('plan writes exit 1 and say nothing was recorded', async () => {
    fs.writeFileSync(path.join(root, 'plan.json'), JSON.stringify({ objective: 'o', milestones: [{ id: 'M1', title: 't' }] }));
    for (const argv of [['set', 'plan.json'], ['milestone', 'M1', 'done'], ['intent', 'I1', 'git push', 'origin'], ['grant', '1.2.3']]) {
      const r = await run('plan', ...argv);
      expect([argv[0], r.code, r.out.includes('nothing was recorded')]).toEqual([argv[0], 1, true]);
    }
  });

  it('plan reads still report none active with exit 0', async () => {
    for (const argv of [[], ['show'], ['json'], ['reconcile']]) {
      const r = await run('plan', ...argv);
      expect([argv.join(' '), r.code]).toEqual([argv.join(' '), 0]);
    }
  });
});
