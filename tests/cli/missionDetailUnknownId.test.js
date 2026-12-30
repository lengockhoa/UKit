// @test-size small
// `ukit mission detail <id>`: an unknown id is an error (not a printed "null"), and `--json` is a switch, not part of the id.
// Cases: 3
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';
import { ensureMission } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';

let root;
beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-detail-')));
  process.exitCode = 0;
  ensureMission({ projectRoot: root, sessionKey: 's1' });
  await runHook({ projectRoot: root, deadlineMs: 3000, env: {}, payload: { hook_event_name: 'UserPromptSubmit', prompt: 'Add a CSV export to the reports page.', session_id: 's1' } });
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

const cli = async (...argv) => {
  const lines = [];
  await runMission({ projectRoot: root, argv, sessionKey: 's1', log: (l) => lines.push(String(l)) });
  const code = process.exitCode ?? 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), code };
};

describe('mission detail / recall arguments', () => {
  it('an unknown id fails with a message and exit 1', async () => {
    const r = await cli('detail', 'R-99');
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/nothing is recorded under R-99/);
  });
  it('detail R-1 --json finds the requirement', async () => {
    const r = await cli('detail', 'R-1', '--json');
    expect(r.code).toBe(0);
    expect(JSON.parse(r.out).id).toBe('R-1');
  });
  it('recall does not search for the --json switch', async () => {
    const r = await cli('recall', 'csv', '--json');
    expect(JSON.parse(r.out).some((h) => h.id === 'R-1')).toBe(true);
  });
});
