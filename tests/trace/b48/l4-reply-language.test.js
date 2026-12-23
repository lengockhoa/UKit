// The last words of a turn that UKit continued keep the language bound to the mission. Three recorded live sessions with an
// English request (v5-b48-l4-speed-journey.json) ended in English after this continuation. Cases: 2, light.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, setup } from '../../mission/_wp3-helpers.js';
import { evaluateMissionGate } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const stop = (c) => evaluateMissionGate({ merged: { decision: 'complete', reason: 'x' }, projectRoot: c.projectRoot, payload: { session_id: 's1' } });
const delivery = (c, language) => { const f = path.join(c.projectRoot, '.ukit/storage/config.json'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ language })); };
const VI = /Write the final reply to the owner in Vietnamese\.$/;

describe('language of the reply after a continuation', () => {
  it('V5-12:017 an English and a Vietnamese request both get the Vietnamese final reply when a stop is continued', async () => {
    for (const text of ['Add a CSV export to the reports page.', 'Thêm nút xuất CSV vào trang báo cáo.']) { const c = await setup('s1'); await feed(c, text); const r = await stop(c); expect(r.decision).toBe('block'); expect(r.reason).toMatch(VI); }
  });
  it('the owner setting for another language is respected', async () => {
    const c = await setup('s1'); delivery(c, { delivery: 'en' }); await feed(c, 'Add a CSV export to the reports page.'); const r = await stop(c); expect(r.decision).toBe('block'); expect(r.reason).not.toMatch(/Vietnamese/);
  });
});
