// b21 lane 1: owner-facing delivery language and owner-only asks, exercised on the real capture hook, CLI and Stop gate.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../../src/cli/commands/mission.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { evaluateHandback, HANDBACK_REASON } from '../../../template_project/.claude/ukit/runtime/stop-handback.mjs';

let root;
let lines;
const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b21-l1-deliv-')); lines = []; process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

const VI_REPORT = [
  'Đã làm: thêm nút xuất CSV trong `src/reports/export.js`.',
  'Đã kiểm chứng: chạy `yarn test tests/reports` đạt 12/12 ca.',
  'Cần làm thêm: R-1 còn chờ bằng chứng kiểm thử của trang báo cáo.',
].join('\n');
const EN_REPORT = 'Done: added the CSV export button in src/reports/export.js. Verified: the report tests pass. Remaining: R-1 still waits for test evidence.';

describe('owner-facing final result is delivered in Vietnamese for either input language', () => {
  it('[V5-09:017][V5-01:017][V5-02:017] an English and a Vietnamese owner prompt both get the Vietnamese final-report instruction, and only a Vietnamese final report passes the owner-report check', async () => {
    const results = [];
    for (const intake of ['Add a CSV export button to the reports page.', 'Thêm nút xuất CSV vào trang báo cáo của khách hàng.']) {
      fs.rmSync(path.join(root, '.ukit'), { recursive: true, force: true });
      // real capture hook (Claude Code / omp UserPromptSubmit path) injects the delivery instruction
      const injected = await captureStep({ projectRoot: root, payload: { session_id: 's1', prompt: intake }, config: null });
      expect(injected).toContain('Final report to owner: Vietnamese, sections Đã làm / Đã kiểm chứng / Cần làm thêm');
      // the delivery binding stored on the mission is vi regardless of input language
      const mid = JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'mission', 'active.json'), 'utf8')).activeMissionId;
      expect(JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'mission', mid, 'language.json'), 'utf8')).delivery).toBe('vi');
      // real CLI final-report check (the Codex path and all hosts): English report rejected, Vietnamese accepted
      const write = (t) => { const f = path.join(root, 'reply.md'); fs.writeFileSync(f, t); return f; };
      lines = []; process.exitCode = 0;
      await run('reply-check', '--owner-report', '--file', write(EN_REPORT));
      const en = { out: lines.join('\n'), code: process.exitCode };
      lines = []; process.exitCode = 0;
      await run('reply-check', '--owner-report', '--file', write(VI_REPORT));
      const vi = { out: lines.join('\n'), code: process.exitCode };
      results.push({ intake, en, vi });
    }
    for (const r of results) {
      expect(r.en.out).toContain('owner report wrong-language: report is en, delivery is vi');
      expect(r.en.code).toBe(1);
      expect(r.vi.out).not.toContain('wrong-language');
      expect(r.vi.code).toBe(0);
    }
  });
});

const IMPL = { routeSummary: { executionContract: { taskKind: 'CODE_IMPLEMENTATION' } }, routingContext: { mutationOrder: true } };
const stopOf = (msg) => evaluateHandback({ payload: { last_assistant_message: msg }, merged: {}, routeState: IMPL });

describe('the owner is asked only for essential information, authorization or a material preference', () => {
  it('[V5-09:012] the Stop gate blocks a final message that hands doable work back to the owner but releases asks for missing credentials, authorization of an irreversible write, or a product preference', async () => {
    // doable steps handed back -> blocked with the handback reason (English and Vietnamese)
    for (const doable of ['Fixed it. Please run yarn test and paste the output.', 'Đã sửa xong. Bạn chạy `yarn build` rồi gửi tôi kết quả nhé.']) {
      const r = await stopOf(doable);
      expect(r?.reason).toBe(HANDBACK_REASON);
    }
    // essential missing information the agent cannot obtain itself
    expect(await stopOf('Implementation is ready, but I need the database password to run the migration; please provide the credentials.')).toBeNull();
    // actual authorization of an irreversible / production effect
    expect(await stopOf('Everything is verified. Please run the deploy only after you approve the production write.')).toBeNull();
    // a material unresolved product preference
    expect(await stopOf('Both designs work. Which option do you prefer? Your call; please run nothing until you decide.')).toBeNull();
  });
});
