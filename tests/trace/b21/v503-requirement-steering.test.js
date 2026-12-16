// b21 lane 4 — the exact original requirement and the latest valid owner steering stay reachable
// together in current evidence. Real capture hook (hooks.mjs captureStep), real restore block
// (sessionRestoreStep → renderRestore) and the real `ukit mission raw` CLI on a disposable mission.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { captureStep, sessionRestoreStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const ORIGINAL = 'Add a CSV export button to the reports page and keep the existing column names.';
const STEER_1 = 'Change of plan: export as XLSX instead of CSV, and also add a date-range filter.';
const STEER_2 = 'One more change: the date-range filter must default to the last 30 days.';
const cap = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey } });
const restore = (c) => sessionRestoreStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'SessionStart', source: 'compact', session_id: c.sessionKey } });
const raw = async (c, id) => {
  const lines = [];
  await runMission({ projectRoot: c.projectRoot, argv: ['raw', id], log: (l) => lines.push(l), sessionKey: c.sessionKey });
  return lines.join('\n');
};

describe('V5-03 original requirement and latest steering stay reachable', () => {
  it('[V5-03:443] after owner steering the restored evidence still carries the exact original requirement (objective + raw prompt) and the latest steering, and a newer steering becomes reachable in turn', async () => {
    const c = await setup();
    await cap(c, ORIGINAL);
    // before any steering only the original is present
    const before = await restore(c);
    expect(before).toContain(`objective P-1: ${ORIGINAL}`);
    expect(before).not.toContain('XLSX');

    await cap(c, STEER_1);
    const mid = await restore(c);
    // the exact original requirement stays the objective and is recoverable byte-for-byte
    expect(mid).toContain(`objective P-1: ${ORIGINAL}`);
    expect(mid).toContain('(earliest prompt P-1 stays recoverable)');
    expect(await raw(c, 'P-1')).toContain(ORIGINAL);
    // the latest valid steering is in the same current evidence as a live requirement
    expect(mid).toMatch(/- R-\d+ \(P-2\) \[[a-z-]+\] Change of plan: export as XLSX instead of CSV, and also add a date-range filter/);

    // counterfactual: a further steering is not lost behind the earlier one — the newest is reachable too, original still the objective
    await cap(c, STEER_2);
    const late = await restore(c);
    expect(late).toContain(`objective P-1: ${ORIGINAL}`);
    expect(late).toMatch(/- R-\d+ \(P-3\) \[[a-z-]+\] One more change: the date-range filter must default to the last 30 days/);
    expect(await raw(c, 'P-3')).toContain(STEER_2);
  });
});
