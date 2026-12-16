// @test-size small
// Proves one post-integration review in a single temp git project: the landed diff stays inside scope, an unconfirmed operation is
// reconciled before it repeats, a user-owned tracked edit refuses landing intact, and a report count is checked against the ledger. Cases: 1.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { setPlan, intendMutation, confirmMutation, readPlan, nextStep, reconcile } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { feed } from '../../mission/_wp3-helpers.js';

const LAND = path.resolve('template_project/.claude/ukit/index/land-worktree.mjs');
let tmp;
afterEach(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); tmp = null; });
const git = (dir, args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

describe('post-integration review against scope', () => {
  it('[sentence-460] landed diff in scope, operation effect reconciled, user-owned edit refused intact, claimed count checked against the ledger', async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b25e-land-'));
    const common = path.join(tmp, 'common');
    fs.mkdirSync(common, { recursive: true });
    git(common, ['init', '-q', '-b', 'main']);
    git(common, ['config', 'user.email', 't@example.invalid']);
    git(common, ['config', 'user.name', 'T']);
    fs.writeFileSync(path.join(common, 'user.txt'), 'user original\n');
    git(common, ['add', '-A']);
    git(common, ['commit', '-qm', 'seed']);
    const base = git(common, ['rev-parse', 'HEAD']);
    const src = path.join(tmp, 'src'); const dst = path.join(tmp, 'dst');
    git(common, ['worktree', 'add', '-q', '-b', 'src-b', src, base]);
    git(common, ['worktree', 'add', '-q', '-b', 'dst-b', dst, base]);
    fs.mkdirSync(path.join(tmp, 'receipts'));
    const land = (targets, name) => {
      const scope = { schemaVersion: 1, taskId: 'TASK-460', baseCommit: base, sourceRoot: fs.realpathSync(src), destinationRoot: fs.realpathSync(dst),
        sourceHead: git(src, ['rev-parse', 'HEAD']), destinationHead: git(dst, ['rev-parse', 'HEAD']), targetPaths: targets };
      const sf = path.join(tmp, `${name}-scope.json`);
      fs.writeFileSync(sf, JSON.stringify(scope));
      const r = spawnSync(process.execPath, [LAND, '--scope', sf, '--receipt', path.join(tmp, 'receipts', `${name}.json`)], { encoding: 'utf8', timeout: 60000 });
      return { r, json: JSON.parse(r.stdout) };
    };
    // 1. diff against scope: an out-of-scope edit refuses everything; the exact delta lands with a receipt naming only approved paths
    fs.writeFileSync(path.join(src, 'wanted.txt'), 'in scope\n');
    fs.writeFileSync(path.join(src, 'stray.txt'), 'unrelated\n');
    expect(land(['wanted.txt'], 'drift').json.reason).toBe('scope-drift');
    expect(fs.existsSync(path.join(dst, 'wanted.txt'))).toBe(false);
    fs.rmSync(path.join(src, 'stray.txt'));
    const ok = land(['wanted.txt'], 'ok');
    expect(ok.json).toMatchObject({ status: 'landed', changedPaths: ['wanted.txt'] });
    // 2. operation effects: a mission operation with an intent but no receipt is reconciled against the real target before repeating
    const { missionId } = ensureMission({ projectRoot: common, sessionKey: 'codex' });
    const c = { projectRoot: common, missionId, sessionKey: 'codex' };
    expect((await setPlan({ ...c, objective: 'integrate the slice', milestones: [{ id: 'A', title: 'land' }] })).ok).toBe(true);
    expect((await intendMutation({ ...c, id: 'land-1', action: 'land-worktree wanted.txt', target: 'destination worktree' })).ok).toBe(true);
    expect((await intendMutation({ ...c, id: 'land-1', action: 'land-worktree wanted.txt' })).reason).toBe('unreconciled-intent');
    expect(nextStep(readPlan(common, missionId))).toMatchObject({ kind: 'reconcile-mutation' });
    expect(reconcile(readPlan(common, missionId), {}).mismatches.join(' ')).toContain('has an intent but no receipt');
    expect((await confirmMutation({ ...c, id: 'land-1', outcome: 'success', ref: 'git -C dst status: wanted.txt present' })).ok).toBe(true);
    // 3. user-owned state: a tracked user edit in the destination refuses the next landing and stays byte-intact
    fs.rmSync(path.join(src, 'wanted.txt'));
    fs.writeFileSync(path.join(src, 'second.txt'), 'second\n');
    fs.writeFileSync(path.join(dst, 'user.txt'), 'user in-progress edit\n');
    const dirty = land(['second.txt'], 'dirty');
    expect(dirty.json.reason).toBe('destination-dirty');
    expect(dirty.r.stdout + dirty.r.stderr).toContain('user.txt');
    expect(fs.readFileSync(path.join(dst, 'user.txt'), 'utf8')).toBe('user in-progress edit\n');
    expect(fs.existsSync(path.join(dst, 'second.txt'))).toBe(false);
    // 4. claimed acceptance: a report claiming more requirements than the ledger holds is flagged with both numbers
    await feed(c, 'Phải thêm nút xuất CSV vào trang báo cáo.\nPhải thêm trình xem nhật ký vào trang quản trị.');
    const closure = await closureCheck(c);
    const { satisfied, total } = closure.requirements;
    const OK = 'Đã làm: thêm nút xuất CSV. Đã kiểm chứng: kiểm thử đạt. Cần làm thêm: chờ chủ dự án quyết định kênh phát hành.';
    const claimed = checkOwnerReport({ reply: `${OK} Đã đạt ${total + 3}/${total + 3} yêu cầu.`, closure });
    expect(claimed.findings).toContainEqual({ code: 'count-mismatch', detail: `report ${total + 3}/${total + 3}, ledger ${satisfied}/${total}` });
    expect(total).toBeGreaterThan(0);
  });
});
