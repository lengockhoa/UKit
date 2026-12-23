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
import { installed } from '../trace/b48/_l3-installed.js';

const bans = (...texts) => Object.keys(standingEffectBans(texts.map((text, i) => ({ promptId: `P-${i + 1}`, origin: 'user', ...(typeof text === 'string' ? { text } : text) })))).sort();

describe('standingEffectBans', () => {
  it.each([
    ['Fix src/a.js. Do not publish.', ['publish']],
    ['Fix it, do not commit or push.', ['commit', 'push']],
    ['Commit but do not push', ['push']],
    ['Sửa lỗi này nhưng đừng commit nhé', ['commit']],
    ['không phát hành', ['publish']],
    ['đừng push, đừng tag', ['push', 'tag']],
  ])('%s', (text, want) => expect(bans(text)).toEqual(want));

  it.each(['không cần publish', "Don't push to main", 'Do not publish until the tests pass', 'dùng npm publish', 'đúng, commit đi', 'Never force-push',
    'Do not push without asking', 'do not commit secrets', 'Explain why "do not publish" fails'])('no prohibition: %s', (text) => expect(bans(text)).toEqual([]));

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
  const table = (title, rows, check) => it.each(rows.map((r) => [r].flat()))(title, check);
  table('the words of an owner: %s', [
    ['Fix src/a.js. Do not publish.', 'publish'], ['Fix it, do not commit or push.', 'commit,push'], ['Commit but do not push', 'push'],
    ['Sửa lỗi này nhưng đừng commit nhé', 'commit'], ['không phát hành', 'publish'], ['đừng push, đừng tag', 'push,tag'],
    ['do not push yet, I want to review first', 'push'], ['Đừng push nhé, để anh xem đã', 'push'], ['Do not commit, push or tag', 'commit,push,tag'],
    ["Don't publish until I say so", 'publish'], ['Please do not make a release yet.', 'publish'], ['đừng release vội', 'publish'],
    ['Đừng commit cho tới khi anh duyệt', 'commit'], ['Đừng đẩy lên nhé', 'push'], ['không push code lên git', 'push'],
    ['Do not push yet because CI is red', 'push'], ['Do not publish, until I approve', 'publish'], ['khoan hãy commit', 'commit'],
    ["I don't want you to publish yet", 'publish'], ["Do not commit and do not push", 'commit,push'],
    ['Do not publish. Update the release notes.', 'publish'], ['Fix a.js and b.js, but please do not commit yet.', 'commit'],
  ], (text, want) => expect(bans(text).join()).toBe(want));
  table('not a restriction: %s', [
    'không cần publish', "Don't push to main", 'Do not publish until the tests pass', 'dùng npm publish', 'đúng, commit đi', 'Never force-push',
    'Do not push without asking', 'do not commit secrets', 'Explain why "do not publish" fails', 'Do not publish, until the tests pass',
    'do not release the lock', 'không push được, xem giúp anh', 'do not commit the .env file', 'anh push rồi mà', 'không commit được',
    'Do not tag users in comments',
  ], (text) => expect(bans(text)).toEqual([]));
  table('mentioning an effect is not asking for it: %s', [
    'ok', 'ừ', 'review the last commit and explain it', 'the git push hook is slow, profile it', 'Update the release notes.', 'did you publish?',
    'commit chưa', 'push được chưa?', 'publish when I say so', 'the commit is wrong', 'fix the push notification', 'anh push rồi mà',
    'the release is broken', 'why does commit fail?', 'sửa lỗi commit đi', 'kiểm tra commit trước', 'Commit messages must be in English',
    'publish thế nào?', 'add a tag filter', 'do not run tests, commit or push', 'I will push it myself', 'should we publish?', 'để anh commit',
    'commit này bị sai', 'release notes thiếu phần này', 'xem lại commit đi', 'Then review the commit', 'create a commit button',
    'describe the release process', 'fix lỗi publish nhé',
  ], (text) => expect(bans(ALL, text)).toEqual(EVERY));
  table('asking for the release lifts all: %s', [
    'publish it', 'ship it', 'phát hành luôn', 'Now publish it to npm.', 'ok release đi', 'Go ahead and publish', 'làm release đi',
    'can you publish it now?', 'You can publish now', 'publish is fine now', 'Bump the version and publish', 'deploy it',
    'sửa xong thì phát hành luôn nhé', 'cho phép phát hành', 'anh muốn release bản này', 'publish được rồi em', 'create the release', 'please ship',
  ], (text) => expect(bans(ALL, text)).toEqual([]));
  table('asking for the commit lifts only that: %s', [
    'commit đi', 'commit it', 'ok, commit', 'Fix it and commit', 'sửa xong commit luôn', 'Commit when tests pass', 'em commit giúp anh nhé',
    'Do not touch b.js, commit a.js', 'commit được rồi', 'please commit your work', 'nhớ commit nhé', 'Giờ commit code đi', 'commit the fix',
    'you may commit', 'commits are fine now',
  ], (text) => expect(bans(ALL, text)).toEqual(['publish', 'push', 'tag']));
  table('what a question of the agent asks for: %s', [
    ['Shall I publish it now?', 'commit,publish,push,tag'], ['Also update the docs? I did not publish.', ''], ['Anh có muốn em commit luôn không?', 'commit'],
    ['Xong. Commit và push nhé?', 'commit,push'], ['Reply ok and I will push.', 'push'], ['Docs are done.', ''],
  ], (text, want) => expect(askedEffects(text).sort().join()).toBe(want));
  it('a yes is a yes only when it is nothing else', () => {
    expect(['ok', 'Có (Đề xuất)', 'yes'].every(isBareYes)).toBe(true);
    expect(['ok but fix b.js first', 'commit chưa', 'no'].some(isBareYes)).toBe(false);
  });

  it.each([
    ['git log --grep "git commit"', []], ['git tag -l "v*"', []], ['npm publish --dry-run', []], ['git tag v1', ['tag']],
    ['npm publish --dry-run && npm publish', ['publish']], ['git add . && git commit -m "x; git push"', ['commit']], ['bash -c "git push"', ['push']],
    ['gh release create v1', ['tag', 'publish']], ['npm version patch', ['commit', 'tag']], ['npm version --no-git-tag-version patch', []], ['npm version', []],
  ])('commandEffects: %s', (command, want) => expect(commandEffects(command)).toEqual(want));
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
