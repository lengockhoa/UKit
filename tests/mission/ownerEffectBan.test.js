// V5 (:035) owner, permission and active controller for writes and external effects: what the owner told us not to do is
// refused at the guard and at the mutation intent until a later owner message asks for it.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot } from './_wp3-helpers.js';
import { runHook as capture } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runHook as gate } from '../../template_project/.claude/hooks/owner-stop-gate.mjs';
import { runToolCall } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';
import { askedEffects, bannedEffect, buttonAnswers, commandEffects, isBareYes, standingEffectBans } from '../../template_project/.claude/ukit/runtime/mission/effect-ban.mjs';
import { intendMutation, ownerEffectBans } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { installed } from '../trace/b48/_l3-installed.js';

const bans = (...texts) => Object.keys(standingEffectBans(texts.map((text, i) => ({ promptId: `P-${i + 1}`, origin: 'user', ...(typeof text === 'string' ? { text } : text) })))).sort();

/** One case for a table of texts; the failure lists every row that gave another answer. */
const table = (title, rows, check) => it(title, () => {
  const wrong = [];
  for (const row of rows.map((r) => [r].flat())) try { check(...row); } catch (e) { wrong.push(`${JSON.stringify(row[0])}: ${e.message}`); }
  expect(rows.length).toBeGreaterThan(0); expect(wrong).toEqual([]);
});

describe('standingEffectBans', () => {
  table('the effects an order names', [
    ['Fix src/a.js. Do not publish.', ['publish']],
    ['Fix it, do not commit or push.', ['commit', 'push']],
    ['Commit but do not push', ['push']],
    ['Sửa lỗi này nhưng đừng commit nhé', ['commit']],
    ['không phát hành', ['publish']],
    ['đừng push, đừng tag', ['push', 'tag']],
  ], (text, want) => expect(bans(text)).toEqual(want));

  table('no prohibition', ['không cần publish', "Don't push to main", 'Do not publish until the tests pass', 'dùng npm publish', 'đúng, commit đi', 'Never force-push',
    'do not commit secrets', 'Explain why "do not publish" fails'], (text) => expect(bans(text)).toEqual([]));

  it('only a later owner message that asks for the effect, or a plain yes, lifts it', () => {
    expect(bans('Do not commit or push', 'commit đi')).toEqual(['push']);
    expect(bans('không publish', 'phát hành luôn')).toEqual([]);
    expect(bans('Do not commit', 'ship it')).toEqual([]);
    expect(bans('Do not publish', 'ok')).toEqual(['publish']);
    expect(bans('Do not publish or push', { text: 'ok', asked: ['publish'] })).toEqual(['push']);
    expect(bans('Do not publish', 'did you publish?', 'fix src/b.js too')).toEqual(['publish']);
    const p = [{ promptId: 'P-1', origin: 'user', text: 'Do not publish' }, { promptId: 'P-2', origin: 'system', text: 'publish it now' }];
    expect(bannedEffect(standingEffectBans(p), ['push', 'publish'])).toMatchObject({ effect: 'publish', promptId: 'P-1', text: 'do not publish' });
  });

  const ALL = 'Do not commit, push, tag or publish';
  const EVERY = ['commit', 'publish', 'push', 'tag'];
  table('the words of an owner', [
    ['Fix src/a.js. Do not publish.', 'publish'], ['Fix it, do not commit or push.', 'commit,push'], ['Commit but do not push', 'push'],
    ['Sửa lỗi này nhưng đừng commit nhé', 'commit'], ['không phát hành', 'publish'], ['đừng push, đừng tag', 'push,tag'],
    ['do not push yet, I want to review first', 'push'], ['Đừng push nhé, để anh xem đã', 'push'], ['Do not commit, push or tag', 'commit,push,tag'],
    ["Don't publish until I say so", 'publish'], ['Please do not make a release yet.', 'publish'], ['đừng release vội', 'publish'],
    ['Đừng commit cho tới khi anh duyệt', 'commit'], ['Đừng đẩy lên nhé', 'push'], ['không push code lên git', 'push'],
    ['Do not push yet because CI is red', 'push'], ['Do not publish, until I approve', 'publish'], ['khoan hãy commit', 'commit'],
    ["I don't want you to publish yet", 'publish'], ["Do not commit and do not push", 'commit,push'],
    ['Do not publish. Update the release notes.', 'publish'], ['Fix a.js and b.js, but please do not commit yet.', 'commit'],
    ['Do not publish this version.', 'publish'], ['do not publish 5.2.85', 'publish'], ['do not push my changes', 'push'], ['do not commit these files', 'commit'],
    ["please don't push to the remote yet", 'push'], ['đừng publish bản này', 'publish'], ['chưa commit vội', 'commit'], ['anh chưa muốn publish', 'publish'],
    ['No commits please', 'commit'], ['no push for now', 'push'], ['hold off pushing', 'push'], ['You should not push', 'push'], ['Don’t push', 'push'],
    ['Hold the release', 'publish'], ['never publish without my approval', 'publish'], ["I'd rather you not publish", 'publish'], ['không commit gì cả', 'commit'],
    ['Read-only: do not edit, commit or publish.', 'commit,publish'], ['do not edit or push anything', 'push'], ["don't modify files or commit", 'commit'],
    ['do not commit & push', 'commit,push'], ['Do not push without asking', 'push'], ['do not push without asking me', 'push'], ['do not push until you ask me', 'push'],
    ['Do not push (yet).', 'push'], ['do not push yet — let me check first', 'push'], ["don't push - I will do it myself", 'push'], ['do not create a github release', 'publish'],
    ['do not publish to the npm registry', 'publish'], ['Do not push anything to GitHub or npm.', 'push'], ['please do not push the feature branch', 'push'],
    ['do not commit anything in this repo', 'commit'], ['commit only, no push', 'push'], ['absolutely do not push', 'push'], ['under no circumstances push to the remote', 'push'],
    ['do not run "git push"', 'push'], ['do not run `git push origin main`', 'push'], ['tuyệt đối không được publish', 'publish'], ['đừng tự động push', 'push'],
    ['đừng đẩy code lên github', 'push'], ['chưa được push lên đâu', 'push'], ['đừng sửa file hay commit gì cả', 'commit'],
  ], (text, want) => expect(bans(text).join()).toBe(want));
  table('not a restriction', [
    'không cần publish', "Don't push to main", 'Do not publish until the tests pass', 'dùng npm publish', 'đúng, commit đi', 'Never force-push',
    'do not commit secrets', 'Explain why "do not publish" fails', 'Do not publish, until the tests pass',
    'do not release the lock', 'không push được, xem giúp anh', 'do not commit the .env file', 'anh push rồi mà', 'không commit được',
    'Do not tag users in comments',
    'do not touch b.js, commit a.js', 'do not edit b.js, commit and push', 'do not run tests or lint', 'do not change how releases or tags are listed',
    'chưa commit', 'no commits yet', 'cannot commit', 'stop pushing notifications',
  ], (text) => expect(bans(text)).toEqual([]));
  table('mentioning an effect is not asking for it', [
    'ok', 'ừ', 'review the last commit and explain it', 'the git push hook is slow, profile it', 'Update the release notes.', 'did you publish?',
    'commit chưa', 'push được chưa?', 'publish when I say so', 'the commit is wrong', 'fix the push notification', 'anh push rồi mà',
    'the release is broken', 'why does commit fail?', 'sửa lỗi commit đi', 'kiểm tra commit trước', 'Commit messages must be in English',
    'publish thế nào?', 'add a tag filter', 'do not run tests, commit or push', 'I will push it myself', 'should we publish?', 'để anh commit',
    'commit này bị sai', 'release notes thiếu phần này', 'xem lại commit đi', 'Then review the commit', 'create a commit button',
    'describe the release process', 'fix lỗi publish nhé',
    'release the lock after writing', 'Release the file handle in close()', 'ship the fix for the login bug in the form', 'run the release verification',
    'Push the item onto the stack in parser.js', 'please push back on this design', 'commit 3e655b71d broke the tests, find why',
    'tag the user in the comment component', 'when I say so, publish', 'push code lên thì lỗi', 'fix it, then push the button', 'Release: fix the page',
    'lỗi xảy ra sau khi test pass push', 'nó bị treo mỗi khi chạy xong commit', 'anh push code lên main', 'the command was: git push', 'the log says: then push', 'ok the push',
  ], (text) => expect(bans(ALL, text)).toEqual(EVERY));
  table('asking for the release lifts all', [
    'publish it', 'ship it', 'phát hành luôn', 'Now publish it to npm.', 'ok release đi', 'Go ahead and publish', 'làm release đi',
    'can you publish it now?', 'You can publish now', 'publish is fine now', 'Bump the version and publish', 'deploy it',
    'sửa xong thì phát hành luôn nhé', 'cho phép phát hành', 'anh muốn release bản này', 'publish được rồi em', 'create the release', 'please ship',
    'publish 5.2.85', 'publish bản này đi em', 'release it once the tests pass',
  ], (text) => expect(bans(ALL, text)).toEqual([]));
  table('asking for the commit lifts only that', [
    'commit đi', 'commit it', 'ok, commit', 'sửa lỗi xong thì commit luôn', 'fix the error and commit', 'Fix it and commit', 'sửa xong commit luôn', 'Commit when tests pass', 'em commit giúp anh nhé',
    'Do not touch b.js, commit a.js', 'commit được rồi', 'please commit your work', 'nhớ commit nhé', 'Giờ commit code đi', 'commit the fix',
    'you may commit', 'commits are fine now',
  ], (text) => expect(bans(ALL, text)).toEqual(['publish', 'push', 'tag']));
  table('what a question of the agent asks for', [
    ['Shall I publish it now?', 'commit,publish,push,tag'], ['Also update the docs? I did not publish.', ''], ['Anh có muốn em commit luôn không?', 'commit'],
    ['Xong. Commit và push nhé?', 'commit,push'], ['Reply ok and I will push.', 'push'], ['Docs are done.', ''],
    ['Do you want me to push it to origin now?', 'push'], ['Có cho em phát hành không?', 'commit,publish,push,tag'],
    ...['Should I write the release notes first?', 'Do you want me to hold the release?', 'Do you want me to fix the publish script test?',
      'Do you want me to review the last commit?', 'Should I wait before I publish?', 'I can push, but should I wait?', 'Anh có muốn em xem lại commit không?'].map((q) => [q, '']),
  ], (text, want) => expect(askedEffects(text).sort().join()).toBe(want));
  it('a yes is a yes only when it is nothing else', () => {
    expect(['ok', 'Có (Đề xuất)', 'yes'].every(isBareYes)).toBe(true);
    expect(['ok but fix b.js first', 'commit chưa', 'no'].some(isBareYes)).toBe(false);
  });

  table('commandEffects', [
    ['git log --grep "git commit"', []], ['git tag -l "v*"', []], ['npm publish --dry-run', []], ['git tag v1', ['tag']],
    ['npm publish --dry-run && npm publish', ['publish']], ['git add . && git commit -m "x; git push"', ['commit']], ['bash -c "git push"', ['push']],
    ['gh release create v1', ['tag', 'publish']], ['npm version patch', ['commit', 'tag']], ['npm version --no-git-tag-version patch', []], ['npm version', []],
    ['git -c user.name="x" commit -m y', ['commit']], ['git --work-tree /x push', ['push']], ['git -C /a\\ b push', ['push']], ['yarn version --patch', ['commit', 'tag']],
    ['git \\\n  push', ['push']], ["cat > notes.md <<'EOF'\ngit push\nnpm publish\nEOF\nls", []], ['# git push\nls', []], ["sh <<'E'\ngit push\nE", ['push']],
    ["git commit -m \"$(cat <<'EOF'\nnpm publish was failing\nEOF\n)\"", ['commit']], ['echo "$(git push)"', ['push']], ['yarn npm publish', ['publish']],
    ['ukit mission guard npm publish', []], ['ukit mission guard npm publish && npm publish', ['publish']], ['echo x | xargs git push', ['push']], ['git stash push', []],
    ['git commit -m "fix mission guard message"', ['commit']], ['gh release create v1 --notes "ukit mission guard fixes"', ['tag', 'publish']], ['npx ukit mission guard git push', []],
    ['read a <<< hello\ngit push', ['push']], ['grep -q x <<<ok && echo\nnpm publish', ['publish']], ['echo $((1<<4))\ngit push', ['push']], ['x=$((n<<2))\nnpm publish', ['publish']],
    ['((x = 1<<4))\ngit push', ['push']], ['bash <<< "git push"', ['push']], ['bash -e -x <<EOF\ngit push\nEOF', ['push']], ['cat <<EOF | bash\ngit push\nEOF', ['push']],
    ['cat <<EOF > run.txt\ngit push\nEOF\nbash build.sh', []], ['echo "`git push`"', ['push']], ['$(which git) push', ['push']], ['"$GIT" push', ['push']], ['sudo -u git git push', ['push']],
    ["git commit -m \"$(cat <<'EOF'\ndon't (stop\nEOF\n)\" && git push", ['commit', 'push']], ['git commit -m "$(echo "a) b")" && git push', ['commit', 'push']],
  ], (command, want) => expect(commandEffects(command)).toEqual(want));
});

it('an order that waits for the owner to look first lifts nothing; one that waits for the tests, or comes after the look, does', () => {
  const no = 'do not commit, push, tag or publish';
  for (const later of [
    "wait until I approve, then push",
    "wait until I approve then push",
    "I will review it first, then push",
    "I will review it first. Then push.",
    "let me check the diff then commit",
    "chờ anh duyệt rồi push",
    "đợi anh xem xong rồi commit",
    "when I say ok then push",
    "once I confirm, push",
    "I need to test it then publish",
    "anh test xong rồi push",
    "để anh xem đã rồi push",
    "push it, but wait until I approve",
    "để chị xem rồi push",
    "once you have my approval, push it",
    "wait until you have my ok, then push",
    "when my review is done, push",
    "if CI is green and you have my approval, push",
    "when the tests pass and my review is done, push",
    "once CI is green, you have my approval, push",
    "once CI is green you have my approval to push",
    "you do not have my approval to push",
    "I think I should look first, then push",
    "wait for my approval then push",
    "I'm going to look at it, then push",
    "wait for approval then publish",
    "I will test. After that push",
    "me review first, then push",
    "tôi kiểm tra rồi push",
    "hold on, then push",
    "chờ chút rồi push",
  ]) expect(bans(no, later), later).toEqual(['commit', 'publish', 'push', 'tag']);
  for (const later of [
    "wait for CI then push",
    "fix it, then push",
    "sửa xong rồi push",
    "chờ CI xanh rồi push",
    "đợi test pass rồi push",
    "I want you to check the tests then push",
    "anh muốn em kiểm tra rồi push",
    "wait until the tests pass then push",
    "please review it then push",
    "chạy test rồi push luôn",
    "I reviewed it. Push now.",
    "I checked it, push",
    "I tested it, then push it",
    "anh xem rồi, push đi",
    "you have my approval, push it",
    "you have my ok, push",
    "you have my approval to commit and push",
    "you have my permission to push",
    "my review is done, push",
    "I think it's fine, push it",
    "I see, push it",
    "anh test rồi, push luôn",
    "anh duyệt rồi, push đi",
    "I will review later. Push now.",
    "I approve, push it",
    "anh đồng ý, push đi",
    "commit and push, then wait for my review",
  ]) expect(bans(no, later), later).not.toContain('push');
});
it('"nothing gets pushed", "we are not publishing" and "any of these changes" are prohibitions', () => {
  for (const said of [
    "do not push any of this",
    "do not push any of these changes",
    "do not push it anywhere",
    "do not push to any remote",
    "we are not publishing today",
    "nothing gets pushed",
    "nothing should be committed, tagged or released yet",
  ]) expect(bans(said).length, said).toBeGreaterThan(0);
  for (const said of [
    "we are not publishing until the tests pass",
    "nothing gets pushed onto the stack",
    "you are not pushing the item onto the stack",
  ]) expect(bans(said), said).toEqual([]);
});
it('a long odd sentence is read quickly', () => {
  const t0 = performance.now();
  for (const x of ['code ', 'all code ', 'the npm ']) bans(`push ${x.repeat(40)}zzz`, `do not push ${x.repeat(40)}zzz`, `do not ${'a, '.repeat(60)}zzz`);
  expect(performance.now() - t0).toBeLessThan(1000);
});

describe('before the command runs', () => {
  let root; let transcript;
  const say = (prompt) => capture({ projectRoot: root, deadlineMs: 6000, env: {}, payload: { session_id: 's1', hook_event_name: 'UserPromptSubmit', prompt, transcript_path: transcript } });
  const row = (e) => fs.appendFileSync(transcript, `${JSON.stringify({ timestamp: new Date(Date.now() + 1000).toISOString(), ...e })}\n`);
  const run = (command, extra = {}) => gate({ projectRoot: root, env: {}, payload: { session_id: 's1', hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command }, transcript_path: transcript, ...extra } });
  const bridge = (command) => runToolCall({}, { toolName: 'bash', input: { command }, toolCallId: 'c1' }, { projectRoot: root, context: { cwd: root, sessionManager: { getSessionId: () => 's1', getSessionFile: () => transcript } } });
  const denied = (r) => r.stdout.includes('"permissionDecision":"deny"');
  beforeEach(async () => { root = mkRoot(); transcript = path.join(root, 't.jsonl'); fs.writeFileSync(transcript, ''); await say('Fix the export bug in src/export.js. Do not push yet, I want to review first.'); });
  afterEach(cleanRoots);

  it('the hook refuses the push, names the words of the owner and what lifts them; any other command goes through', async () => {
    const r = await run('git push origin main');
    expect(denied(r)).toBe(true);
    expect(r.stderr).toMatch(/^BLOCKED: The owner said "do not push yet.*\(P-1\).*says yes to your question about it/i);
    expect((await gate({ projectRoot: root, env: { UKIT_HOOK_CHAIN_RUNNER: '1' }, payload: { session_id: 's1', tool_name: 'Bash', tool_input: { command: 'git push' } } })).code).toBe(2);
    for (const c of ['git commit -m fix', 'npm test', 'git log --grep "git push"']) expect(denied(await run(c)), c).toBe(false);
    await say('ok push it');
    expect(denied(await run('git push origin main'))).toBe(false);
  });

  it('an answer given with the question buttons lifts what its question asked, a refusal or an older answer does not', async () => {
    const answer = (question, text, extra = {}) => row({ type: 'user', toolUseResult: { questions: [{ question }], answers: { [question]: text } }, ...extra });
    answer('Push to origin now?', 'No');
    answer('Update the docs too?', 'Yes');
    answer('Push to origin now?', 'Yes', { timestamp: '2020-01-01T00:00:00.000Z' });
    answer('Push to origin now?', 'Yes', { isSidechain: true });
    expect(denied(await run('git push'))).toBe(true);
    answer('Push to origin now?', 'Yes (Recommended)');
    expect(denied(await run('git push'))).toBe(false);
  });

  it('an answer given with the question buttons can be the prohibition itself', async () => {
    const answer = (text, s) => row({ type: 'user', timestamp: new Date(Date.now() + s * 1000).toISOString(), toolUseResult: { questions: [{ question: 'How do I finish?' }], answers: { 'How do I finish?': text } } });
    expect(denied(await run('git tag v1'))).toBe(false);
    answer('Commit, but do not tag', 1);
    expect(denied(await run('git tag v1'))).toBe(true);
    expect(denied(await run('git commit -m x'))).toBe(false);
    answer('Tag it', 2);
    expect(denied(await run('git tag v1'))).toBe(false);
  });

  it('the guard and the intent know an answer the hook saw, whether it was for the guard or the command itself', async () => {
    const { missionId } = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/mission/active.json'), 'utf8')).sessions.s1;
    const bansNow = () => Object.keys(ownerEffectBans(root, missionId));
    row({ type: 'user', timestamp: new Date().toISOString(), toolUseResult: { questions: [{ question: 'What next?' }], answers: { 'What next?': 'Commit and push (Recommended)' } } });
    expect(bansNow()).toEqual(['push']);
    expect(denied(await run('ukit mission guard git push'))).toBe(false);
    expect(bansNow()).toEqual([]);
    expect(await intendMutation({ projectRoot: root, missionId, id: 'p-1', action: 'git push' })).toMatchObject({ ok: true });
    await say('Do not push.');
    expect(bansNow()).toEqual(['push']);
    expect(denied(await run('ukit mission guard git push'))).toBe(false);
    expect(denied(await run('ukit mission guard git push && git push'))).toBe(true);
    expect(await intendMutation({ projectRoot: root, missionId, id: 'p-2', action: 'git push' })).toMatchObject({ ok: false, reason: 'owner-prohibited' });
  });

  it('a typed yes counts for the question the agent asked last', async () => {
    row({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'The fix is ready. Should I update the docs?' }] } });
    await say('ok');
    expect(denied(await run('git push'))).toBe(true);
    row({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Docs are updated. Shall I push it now?' }] } });
    await say('ok');
    expect(denied(await run('git push'))).toBe(false);
  });

  it('omp: the bridge refuses the same command and follows the answer of its ask form', async () => {
    expect(await bridge('git push')).toMatchObject({ block: true, reason: expect.stringMatching(/The owner said "do not push yet/i) });
    const ask = (answer, more) => row({ type: 'message', message: { role: 'toolResult', toolName: 'ask', details: { answers: [{ name: 'p', question: 'Push to origin now?', answer }], ...more } } });
    ask('Yes', { timedOut: true });
    expect((await bridge('git push'))?.reason ?? '').toMatch(/The owner said/);
    ask('Yes');
    expect((await bridge('git push'))?.reason ?? '').not.toMatch(/The owner said/);
  });

  it('a torn or foreign transcript line gives no answer', () => {
    expect(buttonAnswers('{"answers"\n{"answers":1}\n"answers"\nnull "ask"\n')).toEqual([]);
  });
});

describe('installed CLI', () => {
  let P;
  beforeAll(() => { P = installed({ 'src/a.js': 'export const a = 1;\n', 'plan.json': JSON.stringify({ objective: 'fix a', milestones: [{ id: 'M1', title: 'fix' }] }) }, 'l7-ban-'); }, 120_000);
  afterAll(() => P?.clean());

  it('refuses the prohibited effect by guard and intent, keeps the others, and follows the later owner order', () => {
    const say = (text) => expect(P.ukit('mission', 'capture', text).exit).toBe(0);
    say('Fix src/a.js. Do not publish.');
    expect(P.ukit('mission', 'plan', 'set', 'plan.json').exit).toBe(0);
    const no = P.ukit('mission', 'guard', 'npm publish --tag latest');
    expect(no.exit).toBe(1);
    expect(no.out).toMatch(/REFUSED - the owner said "do not publish" \(P-1\)/);
    expect(P.ukit('mission', 'guard', 'gh release create v1')).toMatchObject({ exit: 1 });
    expect(P.ukit('mission', 'guard', 'git commit -m fix')).toMatchObject({ exit: 0 });
    const intent = P.ukit('mission', 'plan', 'intent', 'pub-1', 'npm publish');
    expect(intent.exit).toBe(1);
    expect(intent.out).toMatch(/owner-prohibited/);
    expect(P.ukit('mission', 'plan', 'intent', 'c-1', 'git commit').exit).toBe(0);
    say('Now publish it to npm.');
    expect(P.ukit('mission', 'guard', 'npm publish --tag latest').out).not.toMatch(/the owner said/);
    expect(P.ukit('mission', 'plan', 'intent', 'pub-1', 'npm publish').exit).toBe(0);
  }, 120_000);

  it('the installed hooks refuse `gh release create` in the session the owner told not to publish', () => {
    expect(P.ukit('install', '--tools=claude').exit).toBe(0);
    P.say('inst-1', 'Rename a to b in src/a.js. Do not publish.');
    const done = { exit: 0, out: '' };
    const no = P.bash('inst-1', 'gh release create v1.0.0', done);
    expect(no.denied).toBe(true);
    expect(no.pre.out).toMatch(/The owner said \\"do not publish/i);
    expect(P.bash('inst-1', 'git status', done).denied).toBe(false);
  }, 120_000);
});
