// V5-20 wave 5: the final Vietnamese owner report is checked against delivery language, ledger, literals and release records.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';
import { checkOwnerReport } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

let root;
let lines;
const run = (...argv) => runMission({ projectRoot: root, argv, log: (l) => lines.push(l) });
const out = () => lines.join('\n');
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w56-report-')); lines = []; process.exitCode = 0; });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

const GOOD = [
  'Đã làm: thêm nút xuất CSV trong `src/reports/export.js`.',
  'Đã kiểm chứng: chạy `yarn test tests/reports` đạt 12/12 ca; 1/1 yêu cầu đã có bằng chứng.',
  'Cần làm thêm: không.',
].join('\n');
const OPEN = { verdict: 'not-closable', status: 'open', requirements: { total: 3, satisfied: 1 }, items: [{ id: 'R-2' }, { id: 'R-3' }] };
const CLOSED = { verdict: 'closable', status: 'closable', requirements: { total: 1, satisfied: 1 }, items: [] };
const codes = (r) => r.findings.map((f) => f.code);
const writeReply = (txt) => { const f = path.join(root, 'reply.md'); fs.writeFileSync(f, txt); return f; };

describe('checkOwnerReport', () => {
  // V5-20 #486 #214
  it('accepts a vietnamese report with the three sections grounded in a closable ledger', () => {
    expect(checkOwnerReport({ reply: GOOD, closure: CLOSED, releases: [] })).toEqual({ ok: true, findings: [] });
  });
  // V5-20 #410
  it('rejects an english plan or log pasted in place of the vietnamese result', () => {
    const log = 'Plan: 1. add the CSV export button 2. run the tests 3. publish. Logs show the build passed and everything should work fine.';
    const r = checkOwnerReport({ reply: log, closure: CLOSED });
    expect(codes(r)).toEqual(expect.arrayContaining(['wrong-language', 'missing-section']));
    expect(r.ok).toBe(false);
  });
  // V5-20 #403
  it('requires verified, remaining and done sections and forbids the label Con do', () => {
    const r = checkOwnerReport({ reply: 'Đã làm: thêm nút xuất báo cáo cho trang báo cáo của khách hàng.\nCòn dở: viết thêm kiểm thử.' });
    expect(r.findings).toEqual(expect.arrayContaining([
      { code: 'missing-section', detail: 'Đã kiểm chứng, Cần làm thêm' },
      { code: 'forbidden-label', detail: 'Còn dở' },
    ]));
  });
  // V5-20 #204 #405
  it('flags any altered exact command, path or package string', () => {
    const lits = ['yarn test tests/reports', 'src/reports/export.js', '@ngockhoale/ukit'];
    expect(checkOwnerReport({ reply: `${GOOD}\nGói @ngockhoale/ukit chưa được phát hành.`, requiredLiterals: lits }).ok).toBe(true);
    const altered = GOOD.replace('yarn test tests/reports', 'yarn test reports').replace('src/reports/export.js', 'src/report/export.js');
    expect(checkOwnerReport({ reply: altered, requiredLiterals: lits }).findings.filter((f) => f.code === 'literal-altered').map((f) => f.detail))
      .toEqual(['yarn test tests/reports', 'src/reports/export.js', '@ngockhoale/ukit']);
  });
  // V5-20 #206
  it('allows an npm release claim only when a post-publish verified release is recorded', () => {
    const claim = `${GOOD}\nĐã publish lên npm @ngockhoale/ukit@5.2.37.`;
    expect(codes(checkOwnerReport({ reply: claim, releases: [{ version: '5.2.37', verifiedRef: '' }] }))).toEqual(['unobserved-release-claim']);
    expect(checkOwnerReport({ reply: claim, releases: [{ version: '5.2.37', verifiedRef: 'npm view 5.2.37' }] }).ok).toBe(true);
    expect(checkOwnerReport({ reply: `${GOOD}\nChưa publish lên npm.`, releases: [] }).ok).toBe(true);
  });
  // V5-20 #404 #207
  it('verifies reported outcome counts against the real ledger', () => {
    const r = checkOwnerReport({ reply: GOOD.replace('1/1 yêu cầu', '3/3 yêu cầu').replace('Cần làm thêm: không.', 'Cần làm thêm: R-2, R-3.'), closure: OPEN });
    expect(r.findings).toEqual([{ code: 'count-mismatch', detail: 'report 3/3, ledger 1/3' }]);
  });
  // V5-20 #406 #426
  it('a partial worker success cannot be reported as a closed task', () => {
    const r = checkOwnerReport({ reply: GOOD.replace('1/1 yêu cầu', '1/3 yêu cầu'), closure: OPEN });
    expect(codes(r)).toEqual(['open-items-hidden']);
    expect(r.findings[0].detail).toContain('2 item(s) must stay under Cần làm thêm');
    const honest = GOOD.replace('1/1 yêu cầu', '1/3 yêu cầu').replace('Cần làm thêm: không.', 'Cần làm thêm: R-2 và R-3 còn chờ bằng chứng kiểm thử.');
    expect(checkOwnerReport({ reply: honest, closure: OPEN }).ok).toBe(true);
  });
});

describe('ukit mission reply-check --owner-report (all hosts)', () => {
  // V5-20 #402
  it('equivalent english and vietnamese intake yield the same vietnamese report verdict', async () => {
    const verdicts = [];
    for (const intake of ['Add a CSV export button to the reports page.', 'Thêm nút xuất CSV vào trang báo cáo.']) {
      fs.rmSync(path.join(root, '.ukit'), { recursive: true, force: true });
      await run('capture', intake);
      lines = []; process.exitCode = 0;
      await run('reply-check', '--owner-report', '--file', writeReply(GOOD.replace('1/1 yêu cầu', '0/1 yêu cầu').replace('Cần làm thêm: không.', 'Cần làm thêm: R-1 chờ bằng chứng.')));
      verdicts.push([out(), process.exitCode]);
      lines = []; process.exitCode = 0;
      await run('reply-check', '--owner-report', '--file', writeReply('Done: added the CSV export button. Verified: tests pass. Remaining: none.'));
      verdicts.push([/wrong-language/.test(out()), process.exitCode]);
    }
    expect(verdicts[0]).toEqual(['[UKit] mission reply-check: owner report consistent with delivery language, ledger and release records.', 0]);
    expect(verdicts[2]).toEqual(verdicts[0]);
    expect(verdicts[1]).toEqual([true, 1]);
    expect(verdicts[3]).toEqual(verdicts[1]);
  });
  // V5-20 #206 #207
  it('the cli refuses a release claim backed only by an unverified release record', async () => {
    await run('capture', 'Thêm nút xuất CSV vào trang báo cáo.');
    await run('plan', 'release', '5.2.37', 'latest');
    lines = []; process.exitCode = 0;
    await run('reply-check', '--owner-report', '--file', writeReply(`${GOOD.replace('1/1 yêu cầu', '0/1 yêu cầu').replace('Cần làm thêm: không.', 'Cần làm thêm: R-1.')}\nĐã publish lên npm @ngockhoale/ukit@5.2.37.`));
    expect(out()).toContain('owner report unobserved-release-claim');
    expect(process.exitCode).toBe(1);
  });
  // V5-20 #404 #405
  it('the cli checks ledger counts and required literals given with --literals', async () => {
    await run('capture', 'Thêm nút xuất CSV vào trang báo cáo.');
    lines = []; process.exitCode = 0;
    await run('reply-check', '--owner-report', '--literals', 'yarn test tests/reports,npx vitest run', '--file', writeReply(GOOD));
    expect(lines).toEqual(expect.arrayContaining([
      '[UKit] mission reply-check: owner report literal-altered: npx vitest run',
      '[UKit] mission reply-check: owner report count-mismatch: report 1/1, ledger 0/1',
      expect.stringContaining('owner report open-items-hidden'),
    ]));
    expect(out()).not.toContain('literal-altered: yarn test tests/reports');
    expect(process.exitCode).toBe(1);
  });
});
