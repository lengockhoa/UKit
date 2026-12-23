// The last words of a turn that UKit continued keep the language bound to the mission. Three recorded live sessions with an
// English request (v5-b48-l4-speed-journey.json) ended in English after this continuation. Cases: 4, light (one starts
// the real Stop command). A turn continued by the completion gate gets the same reminder, added where the block is written.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, setup } from '../../mission/_wp3-helpers.js';
import { evaluateCompletion } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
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
  it('V5-12:017 a stop that the completion gate continues also asks for the bound language, and only for it', async () => {
    const shipped = fileURLToPath(new URL('../../../template_project/.claude/ukit', import.meta.url));
    for (const lang of ['vi', 'en']) {
      const c = await setup('s1'); if (lang === 'en') delivery(c, { delivery: 'en' });
      await feed(c, 'Fix the crash in src/pay.js.');
      const dir = path.join(c.projectRoot, '.claude/ukit'); fs.cpSync(shipped, dir, { recursive: true });
      const cli = path.join(dir, 'runtime/stop-coordinator.mjs');
      fs.writeFileSync(path.join(dir, 'skill-router-state.json'), JSON.stringify({ requestKey: 'r1', sessionId: 's1', routingContext: { lastExplicitUserPromptText: 'Fix the crash in src/pay.js.' },
        routeSummary: { executionMode: 'local-fix', taskType: 'non-trivial', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } } }));
      const run = spawnSync(process.execPath, [cli], { cwd: c.projectRoot, encoding: 'utf8', input: JSON.stringify({ hook_event_name: 'Stop', session_id: 's1', cwd: c.projectRoot }),
        env: { PATH: process.env.PATH, HOME: c.projectRoot, TMPDIR: c.projectRoot, CLAUDE_PROJECT_DIR: c.projectRoot } });
      const out = JSON.parse(run.stdout.trim());
      expect(out).toMatchObject({ decision: 'block', policyOwner: 'completion-gate' });
      expect(out.reason.match(/final reply to the owner in Vietnamese/g)?.length ?? 0).toBe(lang === 'vi' ? 1 : 0);
    }
  });
  it('the repaired check is recognised when the failing run carried quoted environment values', () => {
    const state = { taskInstanceId: 't', requestKey: 'r', routingContext: { lastExplicitUserPromptText: 'Fix the crash.' }, routeSummary: { executionMode: 'find-cause', playbookId: 'bug-fix', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } } };
    const r = (ts, success, command) => ({ ts, kind: 'verification', toolName: 'Bash', success, command });
    const missing = (after) => evaluateCompletion({ state, ledger: { taskInstanceId: 't', requestKey: 'r', playbookId: 'bug-fix', writeSucceeded: true, receipts: [r(1, false, `NOTE='old failure' LABEL="a b" npx vitest run a.test.js`), r(2, true, after)] } }).missingEvidence;
    expect(missing('npx vitest run a.test.js')).not.toContain('repro-after');
    expect(missing('npx vitest run b.test.js')).toContain('repro-after');
  });
});
