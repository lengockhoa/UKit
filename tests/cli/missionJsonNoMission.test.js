// @test-size small
// `ukit mission <cmd> --json` with no active mission must still print a JSON document a script can parse.
// Cases: 6
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

let root;
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-nomission-'))); process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

const cli = async (...argv) => {
  const lines = [];
  await runMission({ projectRoot: root, argv, sessionKey: 's1', log: (l) => lines.push(String(l)) });
  return lines.join('\n');
};

describe('mission --json without an active mission', () => {
  for (const argv of [['plan', 'json'], ['schedule-report', '--json'], ['schedule-report', '--evidence', '--json'], ['metrics', '--json'], ['results', '--json']]) {
    it(`${argv.join(' ')} prints a no-mission JSON document`, async () => {
      expect(JSON.parse(await cli(...argv))).toEqual({ active: false, status: 'no-mission', missionId: null });
    });
  }
  it('metrics --all --json prints an empty list and the plain forms stay sentences', async () => {
    expect(JSON.parse(await cli('metrics', '--all', '--json'))).toEqual([]);
    expect(await cli('results')).toBe('[UKit] mission: none active (nothing captured yet).');
  });
});
