// Defects found on installed copies: an order that also names a ban must lift a STOP, `run --changed` must show a test that
// passed only on retry, and the owner report check must notice a routine command handed back to the owner.
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';

const RT = path.resolve(process.env.UKIT_DEFECTS_RUNTIME ?? 'template_project/.claude/ukit'); // the old runtime can be put here to see each case fail
const { runHook } = await import('../../../template_project/.claude/hooks/mission-capture.mjs');
const { listPrompts } = await import(path.join(RT, 'runtime/mission/journal.mjs'));
const { confirmMutation, intendMutation, keepsOwnerStop, publishDecision, readPlan, setPlan, standingOwnerStop } = await import(path.join(RT, 'runtime/mission/plan.mjs'));
const { checkOwnerReport: check } = await import(path.join(RT, 'runtime/mission/language.mjs'));
const { checkOwnerReply } = await import('../../../src/core/ownerReply.js');
const checkOwnerReport = (args) => checkOwnerReply(check, args);

const undo = [];
afterAll(async () => { while (undo.length) undo.pop()(); await cleanRoots(); });

describe('owner STOP and a new order that carries a ban', () => {
  const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
  const stands = (c) => Boolean(standingOwnerStop(listPrompts(c.projectRoot, c.missionId)));

  it.each([
    ['Fix the split bug in src/cli.js. Do not publish to npm.', 'Do not publish.'],
    ['Sửa lỗi tách chuỗi trong src/cli.js. Đừng publish lên npm.', 'Đừng sửa gì nữa.'],
  ])('%s lifts the STOP and the publish stays banned', async (order, pureBan) => {
    const c = await setup();
    await say(c, 'implement the export feature in src/export.js');
    await setPlan({ projectRoot: c.projectRoot, missionId: c.missionId, goal: 'g', milestones: [{ id: 'M1', title: 'm' }] });
    await say(c, 'stop');
    await say(c, pureBan);
    expect(stands(c)).toBe(true);
    await say(c, order);
    expect(stands(c)).toBe(false);
    const m = await intendMutation({ projectRoot: c.projectRoot, missionId: c.missionId, id: 'pub', action: 'npm publish', target: 'x@1.0.0' });
    expect(m).toMatchObject({ ok: false, reason: 'owner-prohibited', effect: 'publish' });
  });

  it('an order lifts wherever the ban stands beside it', () => {
    const lifts = ['Do not publish to npm. Fix the split bug in src/cli.js.', 'Đừng publish. Giờ sửa lỗi trong src/cli.js đi.', 'Fix src/a.js but do not push', 'Sửa lỗi ở src/cli.js nhưng đừng publish',
      'Do not publish, but fix src/a.js', 'Đừng publish, chỉ sửa src/a.js', 'Continue. Do not publish.', 'Tiếp tục đi, đừng publish', '1. Fix src/a.js\n2. Do not publish', 'Can you fix src/a.js? Do not publish.'];
    expect(lifts.filter(keepsOwnerStop)).toEqual([]);
  });

  it('a repair behind a ban on shipping is an order, unless the list of bans goes on', () => {
    const lifts = ['Do not publish, fix the split bug', 'Do not push yet, fix src/a.js and test it.', 'Đừng publish, sửa lỗi ở src/a.js', 'Không push nhé, sửa file a.js'];
    expect(lifts.filter(keepsOwnerStop)).toEqual([]);
    const keeps = ['Do not publish, fix or change anything', 'Do not edit, fix the docs', 'Do not publish, fix nothing', 'Đừng publish, sửa hoặc xóa file nào', 'Do not push, publish the package'];
    expect(keeps.filter((t) => !keepsOwnerStop(t))).toEqual([]);
  });

  it('a ban, a wait, a report or a question keeps the STOP even when it names a work verb', () => {
    const keeps = ['Do not publish.', 'Đừng sửa gì nữa.', 'Do not edit src/a.js, b.js and c.js.', 'Do not add, remove or change files', 'Do not commit, push and publish.', 'Đừng thêm, xóa hay sửa file nào.',
      "Don't publish yet, wait for me.", 'Do not continue. I need to think.', 'Never publish without tests and approval', 'Build is broken. Do not publish.', 'Fix can wait. Do not push.', 'Đợi anh. Đừng publish.', 'Đổi ý rồi. Đừng publish.',
      'Fix it later. Do not touch it now.', 'When tests pass, fix the docs. Do not publish.', 'Tiếp tục dừng. Đừng sửa.', 'Làm ơn đừng publish', 'Do not change src/cli.js: fix nothing.', 'Do not publish. I will fix it myself.',
      'Should we fix it? Do not publish.', 'Is it done? Do not publish.', 'What is the status?', 'Xong chưa?', 'ok'];
    expect(keeps.filter((t) => !keepsOwnerStop(t))).toEqual([]);
  });
});

describe('a word that can be a noun lifts no STOP by itself', () => {
  it('keeps it', () => { expect(['Đừng chạy nữa. Test đang hỏng, để anh xem.','Do not continue. Run by me first.','Do not push. Release notes need my review first.','Do not change code. Test results come from me.','Do not push. Fix requests come from me.','Do not push. Update notes are not ready.','Do not publish. Change requests come from Khoa.','Đừng publish. Sửa là việc của anh.','Đừng sửa. Commit để anh làm.','Do not push. Review by the team is pending.','Do not edit. Build logs show the problem.','Do not push. Write access is mine.','Do not push. Move by hand is my job.','Đừng làm gì. Chạy để anh.','Do not commit. Merge conflicts first.'].filter((t) => keepsOwnerStop(t) !== true)).toEqual([]); });
  it('lifts it', () => { expect(['Fix src/a.js. Do not publish.','Do not push. Run the tests.','Do not push. Run tests.','Do not push. Review the diff and tell me.','Update README. Do not publish.','Fix login bug. Do not push.','Write tests for a.js. Do not push.','Đừng push. Sửa lỗi đăng nhập.','Đừng push. Chạy test đi.','Do not publish. Change src/a.js to use b.','Do not push. Run `npm test`.','Update the docs. Do not push.','Do not push. Continue.','Đừng publish. Test lại giúp anh.'].filter((t) => keepsOwnerStop(t) !== false)).toEqual([]); });
  it('a ban on all work stays until work is resumed', () => { expect(["Đừng quên viết kế hoạch rồi chờ.", "Đừng quên sửa code phải được duyệt.", "Don't forget to run it by the owner.", "Don't forget to run it by me first.", "Don't forget to update me before you continue.", "Do not forget to include me before any change.", "Đừng quên cập nhật cho anh trước khi làm tiếp.", "Đừng quên viết kế hoạch cho anh duyệt trước.", "Đừng quên sửa gì cũng phải hỏi anh trước.", "Đừng quên chạy lệnh nào cũng phải hỏi anh.", "Đừng quên test chỉ chạy trên GitHub.", "Do not continue. Change requests from QA first.", "Do not run anything. Update from Khoa: customer called.", "Do not proceed. Fix coming from upstream.", "Do not proceed. Fix in review.", "Đừng làm nữa. Kiểm tra xong anh báo.", "Đừng làm gì. Thay đổi này để anh quyết.", "Do not continue. Complete mess.", "Do not touch anything. Test 3 fails.", "Do not go on. Write access revoked by IT.", "Do not continue. Review the plan is my job.", "Do not continue. Push it back to next week.", "Đừng làm. Viết lại sau.", "Do not continue. Update the owner decides.", "Do not publish. Fix in review.", "Do not publish. Test 3 fails.", "Do not push. Update from Khoa: customer called.", "Đừng push. Kiểm tra xong anh báo.", "Đừng publish. Thay đổi này để anh quyết.", "Do not do anything. Fix the header is what Lan does.", "Đừng đụng vào gì cả. Sửa file a.js là việc của Lan.", "Khoan làm. Xóa file cũ để sau.", "Do not start yet. Add a page was my idea.", "Đừng sửa code nữa. Sửa file này là việc của anh.", "Đừng làm nữa. Giờ kiểm tra để anh.", "Do not make any more changes. Review the plan with me first.", "Không làm gì nữa. Kiểm tra xong anh báo.", "Không sửa gì nữa nhé. Test 3 đang lỗi.", "Đừng quên anh đã bảo dừng.", "Don't forget I told you to stop.", "Đừng quên hỏi anh trước khi sửa.", "Đừng quên báo anh trước khi làm.", "Don't forget to ask me first.", "Don't forget to wait for me.", "Do not forget: no changes until I say so.", "Don't forget not to push."].filter((t) => keepsOwnerStop(t) !== true)).toEqual([]); });
  it('a resume, a lead word or a narrower ban lifts it', () => { expect(["Fix the login page, don't forget to change the title.", "Đừng quên thêm test.", "Don't forget to add tests for src/a.js.", "Do not continue with the page. Fix src/a.js.", "Do not change anything else. Fix src/a.js.", "Fix src/a.js. Do not change anything else.", "Đừng làm gì. Giờ sửa lỗi login đi.", "Do not touch anything, just run the tests.", "Do not run anything on prod. Fix src/a.js.", "Đừng chạy test nữa. Sửa lỗi login đi.", "Continue. Do not publish.", "Tiếp tục đi, đừng publish", "Login bị lỗi, không chạy. Sửa đi.", "Bấm lưu nhưng không chạy. Sửa lỗi này giúp anh.", "Test vẫn đỏ, chưa sửa. Sửa đi.", "Trang login:\n- không chạy\n- báo lỗi 500\nSửa lỗi này giúp anh.", "Không làm vội. Sửa từng lỗi trong src/a.js.", "Nút lưu không làm gì. Sửa đi.", "Không chạy nữa rồi. Sửa đi.", "Đừng push. Sửa file này để anh xem.", "Chưa làm gì cả. Làm đi.", "Chưa sửa gì cả. Sửa lỗi login trong src/login.js.", "Bấm vào nút. Không làm gì cả. Sửa đi.", "Nút lưu:\n- không làm gì cả\nSửa giúp anh.", "Bấm Lưu:\n- không thay đổi gì\nSửa lỗi này trong src/save.js.", "Đừng quên thêm nút logout.", "Don't forget to add a test."].filter((t) => keepsOwnerStop(t) !== false)).toEqual([]); });
});

describe('only a real registry publish uses up a version', () => {
  it.each([['npm publish --dry-run', true], ['npm publish --dry-run && npm publish', false], ['publish package', false], ['publish 5.2.91', false], ['Publish to npmjs', false], ['publish GitHub release', true], ['npm publish', false], ['yarn npm publish --tag next', false], ['publish x@1.2.3 to npm', false]])('%s: the publish after it may go on: %s', async (action, free) => {
    const c = await setup(); const at = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...at, goal: 'g', milestones: [{ id: 'M1', title: 'm' }] });
    expect(await intendMutation({ ...at, id: 'a', action, target: 'v1.2.3' })).toMatchObject({ ok: true });
    expect(await confirmMutation({ ...at, id: 'a', outcome: 'success', ref: 'r' })).toMatchObject({ ok: true });
    expect((publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.2.3' }).decision) !== 'published-unverified').toBe(free);
    expect((await intendMutation({ ...at, id: 'b', action: 'npm publish', target: 'v1.2.3' })).ok).toBe(free);
  });
});

describe('run --changed and a test that passes only on retry', () => {
  const project = (need) => {
    const p = makeProject({ 'package.json': '{"name":"fx","type":"module"}\n', 'vitest.config.js': 'export default { test: { retry: 2 } };\n', '.gitignore': 'node_modules\n.cache\n.ukit\n', 'src/v.js': 'export const v = 1;\n',
      'tests/shaky.test.js': `import { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nlet tries = 0;\nit('f', () => { tries += v; expect(tries).toBeGreaterThan(${need}); });\n` });
    undo.push(p.cleanup);
    fs.symlinkSync(path.resolve('node_modules'), path.join(p.root, 'node_modules'), 'dir');
    for (const a of [['init', '-q'], ['add', '-A'], ['-c', 'user.email=a@b.c', '-c', 'user.name=x', 'commit', '-qm', 'base']]) expect(spawnSync('git', a, { cwd: p.root }).status).toBe(0);
    const node = (args) => spawnSync(process.execPath, args, { cwd: p.root, encoding: 'utf8', timeout: 120000, maxBuffer: 64 << 20 }).stdout;
    node([path.join(RT, 'index/refresh-index.mjs'), '--root', p.root]);
    return (...args) => node([path.join(RT, 'index/test-batches.mjs'), 'run', ...args, '--framework', 'vitest', '--root', p.root]);
  };
  const lines = (out) => out.split('\n').filter((l) => /flaky/i.test(l) && /attempts|FLAKY/.test(l));

  it('it is reported exactly as the plain run reports it, in the JSON and in print', () => {
    const run = project(1);
    const strip = (r) => r.flaky?.map(({ batch, ...x }) => x);
    const plain = strip(JSON.parse(run('--json')));
    expect(plain).toEqual([expect.objectContaining({ file: 'tests/shaky.test.js', attempts: 2, initial: 'failed' })]);
    expect(strip(JSON.parse(run('--changed', '--json')))).toEqual(plain);
    const printed = lines(run());
    expect(printed).toHaveLength(2);
    expect(lines(run('--changed'))).toEqual(printed);
  });

  it('a test that passes at once is not called flaky', () => {
    const run = project(0);
    expect(JSON.parse(run('--changed', '--json'))).toMatchObject({ verdict: 'PASS', flaky: [] });
    expect(lines(run('--changed'))).toEqual([]);
  });
});

describe('owner report: a routine command handed back', () => {
  const handed = (reply) => checkOwnerReport({ reply, delivery: 'en' }).findings.filter((f) => f.code === 'routine-handed-back').map((f) => f.detail.split(': ').pop());

  it('names the command the owner was asked to run', () => {
    expect(handed('The parser is fixed, please run `yarn test`.')).toEqual(['yarn test']);
    expect(handed('Đã sửa xong, bạn chạy giúp `ukit install` nhé.')).toEqual(['ukit install']);
    expect(handed('Vui lòng chạy:\n```sh\nyarn build\n```')).toEqual(['yarn build']);
    const others = ['You need to run npm install first.', 'Run `git log -3` and paste the result here.', 'Cần làm thêm\n- Chạy `yarn lint`', 'WAITING ON YOU: run `npm ci`', 'Bạn cần chạy `npx vitest run` để kiểm tra.', 'Please run `cd app && npm run build`.'];
    expect(others.filter((t) => !handed(t).length)).toEqual([]);
  });

  it('leaves owner-only steps, reports of what ran, refusals and optional usage alone', () => {
    const fine = ['I ran `yarn test`: 12 passed.', 'Đã chạy `yarn test`: 12 đạt.', 'WAITING ON YOU: run `npm login`', 'WAITING ON YOU: đăng nhập bằng `gh auth login`', 'Please approve the pull request.', 'Bạn cần khởi động lại ứng dụng.',
      'You do not need to run `yarn test`.', 'Bạn không cần chạy lại `yarn test`.', 'Nếu muốn, bạn hãy chạy `yarn test`.', 'Cách dùng: `ukit status`', 'Please run `ukit install` on your other laptop.', 'The hook will run `yarn lint` on commit.', 'Vui lòng duyệt PR, em đã chạy `yarn test`.'];
    expect(fine.filter((t) => handed(t).length)).toEqual([]);
  });
  it.each(['Bạn cần chạy `ukit update` để nhận bản 5.2.91.', 'The README says "please run `npm install`".'])('news of a version and a quotation ask for nothing: %s', (reply) => {
    expect(checkOwnerReport({ reply }).findings.map((x) => x.code)).not.toContain('routine-handed-back');
  });
  it.each(['Bạn hãy chạy `ukit install` để hoàn tất.', 'The build is "green". Please run `npm test`.'])('still asked: %s', (reply) => {
    expect(checkOwnerReport({ reply }).findings.map((x) => x.code)).toContain('routine-handed-back');
  });
});
